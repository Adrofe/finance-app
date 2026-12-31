package es.triana.company.investments.model.api;

import java.math.BigDecimal;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;

/**
 * Turns an income that already exists in banking into a dividend.
 *
 * @param withholdingAmount tax withheld; when missing, the one recorded in banking for the transaction or,
 *                          if there is none, the default rate; 0 means there was none
 */
public record DividendLinkRequest(
        @NotNull(message = "transactionId is required") Long transactionId,
        @NotNull(message = "instrumentId is required") Long instrumentId,
        @DecimalMin(value = "0", message = "withholdingAmount must not be negative")
        @Digits(integer = 16, fraction = 2, message = "withholdingAmount must have at most 2 decimals") BigDecimal withholdingAmount) {
}
