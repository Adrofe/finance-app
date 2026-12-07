package es.triana.company.banking.service;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Optional;
import java.util.Set;
import java.math.BigDecimal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import es.triana.company.banking.model.api.TransactionTemplateDTO;
import es.triana.company.banking.model.api.TransactionTemplateMode;
import es.triana.company.banking.model.db.Account;
import es.triana.company.banking.repository.AccountsRepository;
import es.triana.company.banking.repository.CategoryRepository;
import es.triana.company.banking.repository.MerchantRepository;
import es.triana.company.banking.repository.TagRepository;
import es.triana.company.banking.repository.TransactionTemplateRepository;
import es.triana.company.banking.service.exception.TransactionValidationException;

@ExtendWith(MockitoExtension.class)
class TransactionTemplateServiceTest {
    @Mock private TransactionTemplateRepository templates;
    @Mock private AccountsRepository accounts;
    @Mock private CategoryRepository categories;
    @Mock private MerchantRepository merchants;
    @Mock private TagRepository tags;
    @InjectMocks private TransactionTemplateService service;

    @Test
    void rejectsAccountsOwnedByAnotherTenant() {
        TransactionTemplateDTO request = new TransactionTemplateDTO();
        request.setName("Rent");
        request.setMode(TransactionTemplateMode.EXPENSE);
        request.setSourceAccountId(9L);
        when(accounts.findById(9L)).thenReturn(Optional.of(Account.builder().id(9L).tenantId(2L).build()));
        assertThrows(TransactionValidationException.class, () -> service.save(1L, null, request));
    }

    @Test
    void listsOnlyTheRequestedTenant() {
        service.list(3L);
        verify(templates).findAllByTenantIdOrderByNameAsc(3L);
    }

    @Test
    void rejectsAnotherTenantsTag() {
        TransactionTemplateDTO request = new TransactionTemplateDTO();
        request.setName("Rent");
        request.setMode(TransactionTemplateMode.EXPENSE);
        request.setTagIds(Set.of(5L));
        when(tags.findByIdAndTenantId(5L, 1L)).thenReturn(Optional.empty());
        assertThrows(TransactionValidationException.class, () -> service.save(1L, null, request));
    }

    @Test
    void rejectsAmountsWithTheWrongSign() {
        TransactionTemplateDTO request = new TransactionTemplateDTO();
        request.setName("Rent");
        request.setMode(TransactionTemplateMode.EXPENSE);
        request.setAmount(new BigDecimal("20.00"));
        assertThrows(TransactionValidationException.class, () -> service.save(1L, null, request));
    }

    @Test
    void savesAnIncompleteTransferWithoutInventingAnAmountOrAccounts() {
        TransactionTemplateDTO request = new TransactionTemplateDTO();
        request.setName("Savings");
        request.setMode(TransactionTemplateMode.TRANSFER);
        when(templates.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        TransactionTemplateDTO result = service.save(1L, null, request);
        assertEquals(TransactionTemplateMode.TRANSFER, result.getMode());
        assertEquals(null, result.getAmount());
        assertEquals(null, result.getSourceAccountId());
    }
}