package es.triana.company.investments.model.api;

import java.math.BigDecimal;
import java.time.LocalDate;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * @param amount            net amount when {@code taxPaid}, gross otherwise; in the currency of the account
 * @param taxPaid           whether the tax has already been taken off {@code amount}
 * @param withholdingAmount tax withheld; when missing, the default rate is applied; 0 means there was none
 */
public record DividendRequest(
        @NotNull(message = "instrumentId is required") Long instrumentId,
        @NotNull(message = "accountId is required") Long accountId,
        @NotNull(message = "paymentDate is required") LocalDate paymentDate,
        @NotNull(message = "amount is required")
        @DecimalMin(value = "0.01", message = "amount must be greater than 0")
        @Digits(integer = 16, fraction = 2, message = "amount must have at most 2 decimals") BigDecimal amount,
        boolean taxPaid,
        @DecimalMin(value = "0", message = "withholdingAmount must not be negative")
        @Digits(integer = 16, fraction = 2, message = "withholdingAmount must have at most 2 decimals") BigDecimal withholdingAmount,
        @Size(max = 500) String notes) {
}
