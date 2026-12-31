package es.triana.company.investments.client;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Supplier;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

import es.triana.company.investments.model.api.ApiResponse;
import es.triana.company.investments.service.exception.BankingApiException;

/**
 * Calls the banking service on behalf of the user, with their own token.
 * Transactions travel as maps because banking replaces the whole transaction on update:
 * fields unknown to this service have to be sent back untouched.
 */
@Component
public class BankingApiClient {

    private static final ParameterizedTypeReference<ApiResponse<Map<String, Object>>> OBJECT = new ParameterizedTypeReference<>() {};
    private static final ParameterizedTypeReference<ApiResponse<List<Map<String, Object>>>> LIST = new ParameterizedTypeReference<>() {};

    private final RestClient restClient;

    public BankingApiClient(@Value("${clients.banking.base-url}") String baseUrl) {
        this.restClient = RestClient.builder().baseUrl(baseUrl).build();
    }

    /** Tax recorded in banking for a transaction. */
    public record Tax(BigDecimal grossAmount, BigDecimal taxAmount, Long taxTypeId, String notes) {
    }

    public Optional<String> findAccountCurrency(String token, Long accountId) {
        return find(token, "/v1/api/accounts/" + accountId).map(account -> (String) account.get("currency"));
    }

    public Optional<Long> findCategoryId(String token, String code) {
        return findId(token, "/v1/api/categories", "code", code);
    }

    public Optional<Long> findTransactionTypeId(String token, String name) {
        return findId(token, "/v1/api/transaction-types", "name", name);
    }

    public Optional<Long> findTaxTypeId(String token, String code) {
        return findId(token, "/v1/api/tax-types", "code", code);
    }

    public Optional<Map<String, Object>> findTransaction(String token, Long id) {
        return find(token, transactionPath(id));
    }

    public Long createTransaction(String token, Map<String, Object> transaction) {
        Map<String, Object> created = send(token, HttpMethod.POST, "/v1/api/transactions", transaction);
        return toLong(created.get("id"));
    }

    public void updateTransaction(String token, Long id, Map<String, Object> transaction) {
        send(token, HttpMethod.PUT, transactionPath(id), transaction);
    }

    /** Deletes the transaction together with its tax; does nothing if it no longer exists. */
    public void deleteTransaction(String token, Long id) {
        deleteIfExists(token, transactionPath(id));
    }

    public Optional<Tax> findTax(String token, Long transactionId) {
        return find(token, transactionPath(transactionId) + "/tax").map(tax -> new Tax(
                toDecimal(tax.get("grossAmount")),
                toDecimal(tax.get("taxAmount")),
                toLong(((Map<?, ?>) tax.get("taxType")).get("id")),
                (String) tax.get("notes")));
    }

    /** Banking also sets the amount of the transaction to gross - tax. */
    public void saveTax(String token, Long transactionId, Tax tax) {
        send(token, HttpMethod.PUT, transactionPath(transactionId) + "/tax", tax);
    }

    public void deleteTax(String token, Long transactionId) {
        deleteIfExists(token, transactionPath(transactionId) + "/tax");
    }

    public static BigDecimal toDecimal(Object number) {
        return number == null ? null : new BigDecimal(number.toString());
    }

    public static Long toLong(Object number) {
        return number == null ? null : ((Number) number).longValue();
    }

    private String transactionPath(Long id) {
        return "/v1/api/transactions/" + id;
    }

    private Optional<Map<String, Object>> find(String token, String path) {
        return call(() -> {
            try {
                return Optional.ofNullable(request(token, HttpMethod.GET, path).retrieve().body(OBJECT).getData());
            } catch (HttpClientErrorException.NotFound notFound) {
                return Optional.empty();
            }
        });
    }

    private Optional<Long> findId(String token, String path, String field, String value) {
        List<Map<String, Object>> items = call(() -> request(token, HttpMethod.GET, path).retrieve().body(LIST).getData());
        return items.stream()
                .filter(item -> value.equalsIgnoreCase((String) item.get(field)))
                .map(item -> toLong(item.get("id")))
                .findFirst();
    }

    private Map<String, Object> send(String token, HttpMethod method, String path, Object body) {
        return call(() -> request(token, method, path).body(body).retrieve().body(OBJECT).getData());
    }

    private void deleteIfExists(String token, String path) {
        call(() -> {
            try {
                return request(token, HttpMethod.DELETE, path).retrieve().toBodilessEntity();
            } catch (HttpClientErrorException.NotFound notFound) {
                return null;
            }
        });
    }

    private RestClient.RequestBodySpec request(String token, HttpMethod method, String path) {
        return restClient.method(method).uri(path).header("Authorization", "Bearer " + token);
    }

    private <T> T call(Supplier<T> request) {
        try {
            return request.get();
        } catch (RestClientResponseException rejected) {
            throw new BankingApiException("Banking rejected the request: " + messageOf(rejected), rejected);
        } catch (RestClientException unreachable) {
            throw new BankingApiException("Banking is not available. Try again in a moment.", unreachable);
        }
    }

    private String messageOf(RestClientResponseException rejected) {
        try {
            return rejected.getResponseBodyAs(OBJECT).getMessage();
        } catch (RuntimeException unreadable) {
            return rejected.getStatusText();
        }
    }
}
