package es.triana.company.investments.client;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.time.Duration;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import es.triana.company.investments.model.api.InvestmentInstrumentExposureDTO;
import es.triana.company.investments.model.db.AssetClass;
import es.triana.company.investments.model.db.InvestmentInstrument;
import es.triana.company.investments.model.db.InvestmentInstrumentExposure.Dimension;

/**
 * Reads how a fund or ETF is split from the data that Finect embeds in its product page.
 *
 * <p>Only that data is used. The visible text of the page also has percentages, but most of them
 * belong to the description of the fund and to other funds.
 */
@Component
public class FinectExposureClient {

    private static final Logger LOG = LoggerFactory.getLogger(FinectExposureClient.class);
    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    private static final String STATE_MARK = "window.INITIAL_STATE=";
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);
    private static final BigDecimal NEGLIGIBLE = new BigDecimal("0.5");

    /** Finect publishes neither countries nor industries. */
    private static final Map<String, Dimension> DIMENSION_BY_BLOCK = Map.of(
            "regional-exposure", Dimension.REGION,
            "stock-sector", Dimension.SECTOR);

    private final HttpClient httpClient;

    @Value("${investments.exposures.finect.base-url:https://www.finect.com/etfs/}")
    private String finectBaseUrl;

    @Value("${investments.exposures.finect.user-agent:Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36}")
    private String userAgent;

    public FinectExposureClient() {
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    /**
     * The weights are percentages of the whole fund, so they add up to less than 100 when it also
     * holds bonds or cash. Market regimes come as two more rows of the regions.
     */
    public List<InvestmentInstrumentExposureDTO> fetchExposures(InvestmentInstrument instrument) {
        if (instrument == null || instrument.getCode() == null || instrument.getCode().isBlank()) {
            return List.of();
        }

        String url = buildFinectUrl(instrument);
        try {
            List<InvestmentInstrumentExposureDTO> exposures = parseExposures(doGetText(url));
            LOG.info("Finect returned {} exposures for instrumentId={} symbol={} url={}",
                    exposures.size(), instrument.getId(), instrument.getSymbol(), url);
            return exposures;
        } catch (Exception ex) {
            LOG.warn("Finect scraper failed for instrumentId={} symbol={} url={}: {}",
                    instrument.getId(), instrument.getSymbol(), url, ex.getMessage());
            return List.of();
        }
    }

    private String buildFinectUrl(InvestmentInstrument instrument) {
        if (instrument.getFinectUrl() != null && !instrument.getFinectUrl().isBlank()) {
            return instrument.getFinectUrl().trim();
        }
        String code = instrument.getCode().trim();
        String slug = slugify(instrument.getName());
        String base = finectBaseUrl.endsWith("/") ? finectBaseUrl : finectBaseUrl + "/";
        return base + URLEncoder.encode(code + "-" + slug, StandardCharsets.UTF_8);
    }

    List<InvestmentInstrumentExposureDTO> parseExposures(String html) throws IOException {
        int mark = html.indexOf(STATE_MARK);
        if (mark < 0) {
            throw new IOException("the page has no " + STATE_MARK + " block, its format may have changed");
        }
        // The state is a JSON document written as a string. Reading stops at the end of the string.
        JsonNode text = OBJECT_MAPPER.readTree(html.substring(mark + STATE_MARK.length()));
        JsonNode model = OBJECT_MAPPER.readTree(text.asText()).path("fund").path("fund").path("model");
        if (!model.isObject()) {
            throw new IOException("the page has no fund, check its address");
        }

        List<InvestmentInstrumentExposureDTO> exposures = new ArrayList<>();
        for (JsonNode block : model.path("breakdown")) {
            if ("asset-allocation".equals(block.path("type").asText())) {
                exposures.addAll(assetClasses(model.path("category").path("name").asText(""), block.path("items")));
                continue;
            }
            Dimension dimension = DIMENSION_BY_BLOCK.get(block.path("type").asText());
            if (dimension == null) {
                continue;
            }
            for (JsonNode item : block.path("items")) {
                String bucket = item.path("drawer").asText("").trim();
                BigDecimal weight = netWeight(item.path("values"));
                if (!bucket.isEmpty() && weight.signum() > 0) {
                    exposures.add(InvestmentInstrumentExposureDTO.builder()
                            .dimension(dimension)
                            .bucketName(bucket)
                            .weightPct(weight)
                            .build());
                }
            }
        }
        return exposures;
    }

    /**
     * Finect only tells stocks, bonds, cash and "other" apart. The category says what "other" is in a
     * commodity product, and that a money market fund is cash even if it holds short term bonds.
     */
    private List<InvestmentInstrumentExposureDTO> assetClasses(String category, JsonNode items) {
        Map<AssetClass, BigDecimal> weights = new EnumMap<>(AssetClass.class);
        if (category.startsWith("Materias Primas")) {
            weights.put(AssetClass.COMMODITY, HUNDRED);
        } else if (category.startsWith("Mercado Monetario")) {
            weights.put(AssetClass.CASH, HUNDRED);
        } else {
            for (JsonNode item : items) {
                AssetClass assetClass = switch (item.path("drawer").asText()) {
                    case "Stock", "PreferredActions" -> AssetClass.EQUITY;
                    case "Bond", "Convertible" -> AssetClass.FIXED_INCOME;
                    case "Cash" -> AssetClass.CASH;
                    default -> AssetClass.OTHER;
                };
                weights.merge(assetClass, netWeight(item.path("values")), BigDecimal::add);
            }
        }
        weights.values().removeIf(weight -> weight.signum() <= 0);
        foldLeftovers(weights);
        capAtHundred(weights);

        return weights.entrySet().stream()
                .map(entry -> InvestmentInstrumentExposureDTO.builder()
                        .dimension(Dimension.ASSET_CLASS)
                        .assetClass(entry.getKey())
                        .weightPct(entry.getValue())
                        .build())
                .toList();
    }

    /** A fund of stocks always has a few hundredths of something else: they are not worth a slice. */
    private void foldLeftovers(Map<AssetClass, BigDecimal> weights) {
        BigDecimal leftovers = weights.values().stream()
                .filter(weight -> weight.compareTo(NEGLIGIBLE) < 0)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        weights.entrySet().stream()
                .filter(entry -> entry.getValue().compareTo(NEGLIGIBLE) >= 0)
                .max(Map.Entry.comparingByValue())
                .ifPresent(largest -> {
                    largest.setValue(largest.getValue().add(leftovers));
                    weights.values().removeIf(weight -> weight.compareTo(NEGLIGIBLE) < 0);
                });
    }

    /** Short positions in cash leave the rest a few hundredths above the whole fund. */
    private void capAtHundred(Map<AssetClass, BigDecimal> weights) {
        BigDecimal total = weights.values().stream().reduce(BigDecimal.ZERO, BigDecimal::add);
        if (total.compareTo(HUNDRED) > 0) {
            weights.replaceAll((assetClass, weight) -> weight.multiply(HUNDRED).divide(total, 4, RoundingMode.HALF_UP));
        }
    }

    private BigDecimal netWeight(JsonNode values) {
        return values.path("long").decimalValue().subtract(values.path("short").decimalValue());
    }

    private String slugify(String text) {
        String normalized = Normalizer.normalize(text == null ? "" : text, Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "");
        return normalized.toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "_")
                .replaceAll("^_+|_+$", "");
    }

    private String doGetText(String url) throws IOException, InterruptedException {
        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(12))
                .header("User-Agent", userAgent)
                .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
                .GET()
                .build();

        HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw new IOException("Finect provider returned HTTP " + response.statusCode());
        }

        return response.body();
    }
}
