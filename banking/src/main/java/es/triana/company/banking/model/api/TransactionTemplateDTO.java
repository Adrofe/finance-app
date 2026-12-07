package es.triana.company.banking.model.api;

import java.math.BigDecimal;
import java.util.Set;

import lombok.Data;

@Data
public class TransactionTemplateDTO {
    private Long id;
    private String name;
    private TransactionTemplateMode mode;
    private BigDecimal amount;
    private Long sourceAccountId;
    private Long destinationAccountId;
    private Long categoryId;
    private Long merchantId;
    private String description;
    private Set<Long> tagIds;
}