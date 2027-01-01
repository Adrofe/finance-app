package es.triana.company.investments.client;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.time.Duration;
import java.util.ArrayList;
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
