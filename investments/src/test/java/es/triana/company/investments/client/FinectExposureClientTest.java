package es.triana.company.investments.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.io.IOException;
import java.util.List;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import es.triana.company.investments.model.api.InvestmentInstrumentExposureDTO;
import es.triana.company.investments.model.db.InvestmentInstrumentExposure.Dimension;

class FinectExposureClientTest {

    private final FinectExposureClient client = new FinectExposureClient();

    @Test
    void readsNetWeightsOfAssetClassesRegionsAndSectors() throws Exception {
        String html = page("""
                {"fund": {"fund": {"model": {"name": "Fondo \\"mixto\\"; con comillas", "breakdown": [
                  {"type": "asset-allocation", "items": [{"drawer": "Stock", "values": {"long": 65.98, "short": 16.69}}]},
                  {"type": "market-capitalization", "items": [{"drawer": "Giant", "values": {"long": 25, "short": 0}}]},
                  {"type": "regional-exposure", "items": [
                    {"drawer": "Estados Unidos", "values": {"long": 44.65, "short": 12.48}},
                    {"drawer": "África", "values": {"long": 0.1, "short": 0.3}},
                    {"drawer": "Canadá", "values": {"long": 0, "short": 0}}]},
                  {"type": "stock-sector", "items": [{"drawer": "Technology", "values": {"long": 17.36, "short": 4.46}}]}
                ]}}}}
                """);

        assertThat(client.parseExposures(html))
                .extracting(InvestmentInstrumentExposureDTO::getDimension, InvestmentInstrumentExposureDTO::getBucketName,
                        item -> item.getWeightPct().doubleValue())
                .containsExactly(
                        tuple(Dimension.ASSET_CLASS, null, 49.29),
                        tuple(Dimension.REGION, "Estados Unidos", 32.17),
                        tuple(Dimension.SECTOR, "Technology", 12.9));
    }

    @Test
    void tellsStocksBondsAndCashApartAndDropsTheLeftovers() throws Exception {
        assertThat(assetClasses("RF Mixta", "Stock", "29.7", "PreferredActions", "0.3", "Bond", "55", "Convertible", "5",
                "Cash", "9.96", "Other", "0.04"))
                .containsExactly("EQUITY 30", "FIXED_INCOME 60.04", "CASH 9.96");
    }

    @Test
    void theCategoryTellsCommoditiesAndMoneyMarketFunds() throws Exception {
        assertThat(assetClasses("Materias Primas - Metales Preciosos", "Other", "100")).containsExactly("COMMODITY 100");
        assertThat(assetClasses("Mercado Monetario EUR", "Bond", "21", "Cash", "79")).containsExactly("CASH 100");
        assertThat(assetClasses("RV Zona Euro", "Stock", "100.04")).containsExactly("EQUITY 100");
        assertThat(assetClasses("RV Sector Materias Primas", "Stock", "100")).containsExactly("EQUITY 100");
    }

    private List<String> assetClasses(String category, String... drawersAndWeights) throws Exception {
        StringBuilder items = new StringBuilder();
        for (int i = 0; i < drawersAndWeights.length; i += 2) {
            items.append(i == 0 ? "" : ",").append("{\"drawer\": \"%s\", \"values\": {\"long\": %s, \"short\": 0}}"
                    .formatted(drawersAndWeights[i], drawersAndWeights[i + 1]));
        }
        String state = "{\"fund\": {\"fund\": {\"model\": {\"category\": {\"name\": \"%s\"}, \"breakdown\": [{\"type\": \"asset-allocation\", \"items\": [%s]}]}}}}"
                .formatted(category, items);
        return client.parseExposures(page(state)).stream()
                .map(item -> item.getAssetClass() + " " + item.getWeightPct().stripTrailingZeros().toPlainString())
                .toList();
    }

    @Test
    void neverTakesPercentagesFromTheTextOfThePage() {
        String text = "<p>Exposición regional</p><p>Invierten al menos el 75% en Europa y el 20% en otras regiones.</p>";

        assertThatThrownBy(() -> client.parseExposures("<html>" + text + "</html>")).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> client.parseExposures(page("{\"fund\": {}}"))).isInstanceOf(IOException.class);
    }

    /** Finect writes the state as a string with a JSON document inside. */
    private String page(String state) throws Exception {
        return "<html><script>window.INITIAL_STATE=" + new ObjectMapper().writeValueAsString(state)
                + ";window.OTHER=\"x\";</script><p>Al menos el 75% en Europa</p></html>";
    }
}
