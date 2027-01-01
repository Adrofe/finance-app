package es.triana.company.investments.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.io.IOException;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import es.triana.company.investments.model.api.InvestmentInstrumentExposureDTO;
import es.triana.company.investments.model.db.InvestmentInstrumentExposure.Dimension;

class FinectExposureClientTest {

    private final FinectExposureClient client = new FinectExposureClient();

    @Test
    void readsNetWeightsOfRegionsAndSectorsAndNothingElse() throws Exception {
        String html = page("""
                {"fund": {"fund": {"model": {"name": "Fondo \\"mixto\\"; con comillas", "breakdown": [
                  {"type": "asset-allocation", "items": [{"drawer": "Stock", "values": {"long": 65.98, "short": 16.69}}]},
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
                        tuple(Dimension.REGION, "Estados Unidos", 32.17),
                        tuple(Dimension.SECTOR, "Technology", 12.9));
    }

    @Test
    void aBondFundHasNoExposure() throws Exception {
        assertThat(client.parseExposures(page("""
                {"fund": {"fund": {"model": {"breakdown": [
                  {"type": "asset-allocation", "items": [{"drawer": "Bond", "values": {"long": 100, "short": 0}}]}]}}}}
                """))).isEmpty();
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
