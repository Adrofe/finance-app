package es.triana.company.banking.model.db;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.LinkedHashSet;
import java.util.Set;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import es.triana.company.banking.model.api.TransactionTemplateMode;

@Entity
@Table(name = "transaction_templates", schema = "banking")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TransactionTemplate {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "tenant_id", nullable = false)
    private Long tenantId;
    @Column(nullable = false, length = 120)
    private String name;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private TransactionTemplateMode mode;
    @Column(precision = 18, scale = 2)
    private BigDecimal amount;
    @Column(name = "source_account_id")
    private Long sourceAccountId;
    @Column(name = "destination_account_id")
    private Long destinationAccountId;
    @Column(name = "category_id")
    private Long categoryId;
    @Column(name = "merchant_id")
    private Long merchantId;
    @Column(columnDefinition = "TEXT")
    private String description;
    @ElementCollection
    @CollectionTable(name = "transaction_template_tags", schema = "banking", joinColumns = @JoinColumn(name = "template_id"))
    @Column(name = "tag_id", nullable = false)
    @Builder.Default
    private Set<Long> tagIds = new LinkedHashSet<>();
    @Column(name = "created_at", nullable = false)
    private OffsetDateTime createdAt;
    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;
}