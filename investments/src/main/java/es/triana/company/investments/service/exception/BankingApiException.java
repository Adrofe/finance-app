package es.triana.company.investments.service.exception;

/** The banking service rejected a request or could not be reached. */
public class BankingApiException extends RuntimeException {
    public BankingApiException(String message, Throwable cause) {
        super(message, cause);
    }
}
