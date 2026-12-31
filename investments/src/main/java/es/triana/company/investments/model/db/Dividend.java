package es.triana.company.investments.model.db;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/** Dividend received, tied to its income transaction in the banking service. */
@Entity
@Table(name = "dividends", schema = "investments",
        uniqueConstraints = @UniqueConstraint(columnNames = { "tenant_id", "transaction_id" }))
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class Dividend {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "tenant_id", nullable = false)
    private Long tenantId;

    @Column(name = "instrument_id", nullable = false)
    private Long instrumentId;

    /** Banking account that receives the money. */
    @Column(name = "account_id", nullable = false)
    private Long accountId;

    /** Income transaction in banking. */
    @Column(name = "transaction_id", nullable = false)
    private Long transactionId;

    @Column(name = "payment_date", nullable = false)
    private LocalDate paymentDate;

    /** net + withholding, in the currency of the account like the other amounts. */
    @Column(name = "gross_amount", nullable = false, precision = 18, scale = 2)
    private BigDecimal grossAmount;

    @Column(name = "withholding_amount", nullable = false, precision = 18, scale = 2)
    private BigDecimal withholdingAmount;

    /** What reaches the account, so the amount of the banking transaction. */
    @Column(name = "net_amount", nullable = false, precision = 18, scale = 2)
    private BigDecimal netAmount;

    @Column(name = "currency", nullable = false, length = 3)
    private String currency;

    @Column(name = "net_amount_eur", nullable = false, precision = 18, scale = 2)
    private BigDecimal netAmountEur;

    /** True when the amount was entered with the tax already taken off. */
    @Column(name = "tax_paid", nullable = false)
    private boolean taxPaid;

    @Column(name = "notes", length = 500)
    private String notes;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;
}
