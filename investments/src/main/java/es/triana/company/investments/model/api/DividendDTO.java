package es.triana.company.investments.model.api;

import java.math.BigDecimal;
import java.time.LocalDate;

public record DividendDTO(
        Long id,
        Long instrumentId,
        String instrumentSymbol,
        String instrumentName,
        Long accountId,
        Long transactionId,
        LocalDate paymentDate,
        BigDecimal grossAmount,
        BigDecimal withholdingAmount,
        BigDecimal netAmount,
        String currency,
        BigDecimal netAmountEur,
        boolean taxPaid,
        String notes) {
}
