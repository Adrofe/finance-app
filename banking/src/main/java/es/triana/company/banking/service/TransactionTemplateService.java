package es.triana.company.banking.service;

import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import es.triana.company.banking.model.api.TransactionTemplateDTO;
import es.triana.company.banking.model.api.TransactionTemplateMode;
import es.triana.company.banking.model.db.Account;
import es.triana.company.banking.model.db.TransactionTemplate;
import es.triana.company.banking.repository.AccountsRepository;
import es.triana.company.banking.repository.CategoryRepository;
import es.triana.company.banking.repository.MerchantRepository;
import es.triana.company.banking.repository.TagRepository;
import es.triana.company.banking.repository.TransactionTemplateRepository;
import es.triana.company.banking.service.exception.TransactionValidationException;
import es.triana.company.banking.service.exception.TransactionNotFoundException;

@Service
public class TransactionTemplateService {
    private final TransactionTemplateRepository templates;
    private final AccountsRepository accounts;
    private final CategoryRepository categories;
    private final MerchantRepository merchants;
    private final TagRepository tags;

    public TransactionTemplateService(TransactionTemplateRepository templates, AccountsRepository accounts,
            CategoryRepository categories, MerchantRepository merchants, TagRepository tags) {
        this.templates = templates;
        this.accounts = accounts;
        this.categories = categories;
        this.merchants = merchants;
        this.tags = tags;
    }

    @Transactional(readOnly = true)
    public List<TransactionTemplateDTO> list(Long tenantId) {
        validateTenant(tenantId);
        return templates.findAllByTenantIdOrderByNameAsc(tenantId).stream().map(this::toDto).toList();
    }

    @Transactional
    public TransactionTemplateDTO save(Long tenantId, Long id, TransactionTemplateDTO request) {
        validateTenant(tenantId);
        if (request == null || request.getName() == null || request.getName().isBlank() || request.getName().trim().length() > 120) {
            throw new TransactionValidationException("Template name is required and must be at most 120 characters");
        }
        if (request.getMode() == null) throw new TransactionValidationException("Template mode is required");
        if (request.getAmount() != null && (request.getAmount().signum() == 0 || request.getAmount().scale() > 2 || request.getAmount().precision() - request.getAmount().scale() > 16)) {
            throw new TransactionValidationException("Template amount must be nonzero with at most two decimal places");
        }
        Account source = validateAccount(request.getSourceAccountId(), tenantId);
        Account destination = validateAccount(request.getDestinationAccountId(), tenantId);
        if (destination != null && request.getMode() != TransactionTemplateMode.TRANSFER) throw new TransactionValidationException("Destination is only valid for a transfer");
        if (source != null && destination != null && (source.getId().equals(destination.getId())
                || !source.getCurrency().equalsIgnoreCase(destination.getCurrency()))) {
            throw new TransactionValidationException("Transfer accounts must be different and use the same currency");
        }
        if (request.getAmount() != null && ((request.getMode() == TransactionTemplateMode.INCOME && request.getAmount().signum() < 0)
                || (request.getMode() != TransactionTemplateMode.INCOME && request.getAmount().signum() > 0))) {
            throw new TransactionValidationException("Template amount does not match its mode");
        }
        if (request.getCategoryId() != null && !categories.existsById(request.getCategoryId())) throw new TransactionValidationException("Unknown category");
        if (request.getMerchantId() != null && !merchants.existsById(request.getMerchantId())) throw new TransactionValidationException("Unknown merchant");
        Set<Long> tagIds = request.getTagIds() == null ? Set.of() : request.getTagIds();
        for (Long tagId : tagIds) {
            if (tagId == null || tags.findByIdAndTenantId(tagId, tenantId).isEmpty()) throw new TransactionValidationException("Unknown tag");
        }
        OffsetDateTime now = OffsetDateTime.now();
        TransactionTemplate template = id == null ? TransactionTemplate.builder().tenantId(tenantId).createdAt(now).build()
                : templates.findByIdAndTenantId(id, tenantId).orElseThrow(() -> new TransactionNotFoundException("Template not found"));
        template.setName(request.getName().trim());
        template.setMode(request.getMode());
        template.setAmount(request.getAmount() == null ? null : request.getAmount().setScale(2, RoundingMode.UNNECESSARY));
        template.setSourceAccountId(request.getSourceAccountId());
        template.setDestinationAccountId(request.getDestinationAccountId());
        template.setCategoryId(request.getCategoryId());
        template.setMerchantId(request.getMerchantId());
        template.setDescription(request.getDescription() == null || request.getDescription().isBlank() ? null : request.getDescription().trim());
        template.setTagIds(new LinkedHashSet<>(tagIds));
        template.setUpdatedAt(now);
        return toDto(templates.save(template));
    }

    @Transactional
    public void delete(Long tenantId, Long id) {
        validateTenant(tenantId);
        TransactionTemplate template = templates.findByIdAndTenantId(id, tenantId)
                .orElseThrow(() -> new TransactionNotFoundException("Template not found"));
        templates.delete(template);
    }

    private Account validateAccount(Long id, Long tenantId) {
        if (id == null) return null;
        return accounts.findById(id).filter(account -> tenantId.equals(account.getTenantId()))
                .orElseThrow(() -> new TransactionValidationException("Unknown account"));
    }

    private void validateTenant(Long tenantId) {
        if (tenantId == null) throw new TransactionValidationException("Tenant id is required");
    }

    private TransactionTemplateDTO toDto(TransactionTemplate template) {
        TransactionTemplateDTO dto = new TransactionTemplateDTO();
        dto.setId(template.getId());
        dto.setName(template.getName());
        dto.setMode(template.getMode());
        dto.setAmount(template.getAmount());
        dto.setSourceAccountId(template.getSourceAccountId());
        dto.setDestinationAccountId(template.getDestinationAccountId());
        dto.setCategoryId(template.getCategoryId());
        dto.setMerchantId(template.getMerchantId());
        dto.setDescription(template.getDescription());
        dto.setTagIds(new LinkedHashSet<>(template.getTagIds()));
        return dto;
    }
}