package es.triana.company.investments.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.sun.net.httpserver.HttpServer;

import es.triana.company.investments.service.exception.BankingApiException;

class BankingApiClientTest {

    private final AtomicReference<String> authorization = new AtomicReference<>();
    private HttpServer server;
    private BankingApiClient client;

    @BeforeEach
    void setUp() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.start();
        client = new BankingApiClient("http://127.0.0.1:" + server.getAddress().getPort());
    }

    @AfterEach
    void tearDown() {
        server.stop(0);
    }

    @Test
    void sendsTheTokenAndReadsTheResponse() {
        respond("/v1/api/transactions/5/tax", 200, """
                {"code":200,"message":"ok","data":{"grossAmount":100.00,"taxAmount":19.00,"taxType":{"id":1,"code":"DIVIDEND_WITHHOLDING"},"notes":null}}""");
        var tax = client.findTax("abc", 5L).orElseThrow();
        assertThat(tax.taxAmount()).isEqualByComparingTo("19");
        assertThat(tax.taxTypeId()).isEqualTo(1L);
        assertThat(authorization.get()).isEqualTo("Bearer abc");
    }

    @Test
    void treatsAMissingTransactionAsAbsent() {
        respond("/v1/api/transactions/5", 404, "{\"code\":404,\"message\":\"Transaction not found\",\"data\":null}");
        assertThat(client.findTransaction("abc", 5L)).isEmpty();
        client.deleteTransaction("abc", 5L);
    }

    @Test
    void reportsWhyBankingRefusedOrThatItIsDown() {
        respond("/v1/api/transactions", 400, "{\"code\":400,\"message\":\"Amount must be non-zero\",\"data\":null}");
        assertThatThrownBy(() -> client.createTransaction("abc", Map.of()))
                .isInstanceOf(BankingApiException.class).hasMessageContaining("Amount must be non-zero");
        server.stop(0);
        assertThatThrownBy(() -> client.createTransaction("abc", Map.of()))
                .isInstanceOf(BankingApiException.class).hasMessageContaining("not available");
    }

    private void respond(String path, int status, String body) {
        server.createContext(path, exchange -> {
            authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
    }
}
