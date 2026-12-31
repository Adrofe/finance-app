package es.triana.company.banking.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockMultipartFile;

import es.triana.company.banking.model.api.CsvImportRequest;
import es.triana.company.banking.model.api.CsvImportResult;
import es.triana.company.banking.model.api.TransactionDTO;
import es.triana.company.banking.model.db.Account;
import es.triana.company.banking.model.db.Category;
import es.triana.company.banking.model.db.TaxType;
import es.triana.company.banking.model.db.Transaction;
import es.triana.company.banking.model.db.TransactionTax;
import es.triana.company.banking.repository.AccountsRepository;
import es.triana.company.banking.repository.CategoryRepository;
import es.triana.company.banking.repository.MerchantRepository;
import es.triana.company.banking.repository.TaxTypeRepository;
import es.triana.company.banking.repository.TransactionRepository;
import es.triana.company.banking.repository.TransactionTaxRepository;
import es.triana.company.banking.repository.TransactionTypeRepository;
import es.triana.company.banking.service.bankcsv.InternalCsvMapper;

class InterestTaxTest {

    private static final Long TENANT_ID = 1L;
    private static final Long ACCOUNT_ID = 10L;
    private static final Long INTEREST_ID = 100L;

    private final TransactionRepository transactions = mock(TransactionRepository.class);
    private final TransactionService transactionService = mock(TransactionService.class);

    @Test
    void importRecordsTheTaxOfInterestOnly() {
        AccountsRepository accounts = mock(AccountsRepository.class);
        CategoryRepository categories = mock(CategoryRepository.class);
        TransactionTaxService taxes = mock(TransactionTaxService.class);
        when(accounts.findById(ACCOUNT_ID)).thenReturn(Optional.of(Account.builder().id(ACCOUNT_ID).tenantId(TENANT_ID).build()));
        when(categories.findByCode("INC.INT")).thenReturn(Optional.of(Category.builder().id(INTEREST_ID).build()));
        when(transactionService.createTransaction(any(), eq(TENANT_ID))).thenReturn(TransactionDTO.builder().id(55L).build());
        CSVImporterService importer = new CSVImporterService(accounts, mock(MerchantRepository.class), transactions,
                transactionService, mock(MerchantMatcherService.class), mock(TransactionTypeRepository.class),
                categories, taxes, List.of(new InternalCsvMapper()));

        CsvImportResult result = importer.importFile(CsvImportRequest.builder()
                .accountId(ACCOUNT_ID)
                .file(new MockMultipartFile("file", "transactions.csv", "text/csv", String.join("\n",
                        "booking_date,value_date,amount,currency,merchant,merchant_id,description,external_id,destination_account_id,category_id,tag_ids,status_id,type_id",
                        "2026-01-10,2026-01-10,8.10,EUR,,,Interest,,,100,,,",
                        "2026-01-11,2026-01-11,-3.00,EUR,,,Correction,,,100,,,",
                        "2026-01-12,2026-01-12,50.00,EUR,,,Salary,,,7,,,",
                        "2026-01-13,2026-01-13,50.00,EUR,,,Transfer,,11,100,,,", "").getBytes()))
                .build(), TENANT_ID);

        assertEquals(4, result.getSuccessCount());
        assertEquals(List.of(), result.getErrors());
        verify(taxes).saveDefaultInterestTax(55L, BigDecimal.valueOf(8.1), TENANT_ID);
        verifyNoMoreInteractions(taxes);
    }

    @Test
    void defaultTaxIsWorkedOutFromTheNetAmount() {
        TransactionTaxRepository taxes = mock(TransactionTaxRepository.class);
        TaxTypeRepository taxTypes = mock(TaxTypeRepository.class);
        TaxType interestTax = TaxType.builder().id(7L).code("INTEREST_TAX").build();
        when(transactions.findByIdAndTenantId(55L, TENANT_ID)).thenReturn(Optional.of(Transaction.builder().id(55L).build()));
        when(taxTypes.findByCode("INTEREST_TAX")).thenReturn(Optional.of(interestTax));
        when(taxTypes.findById(7L)).thenReturn(Optional.of(interestTax));
        when(taxes.save(any())).thenAnswer(call -> call.getArgument(0));
        TransactionTaxService service = new TransactionTaxService(taxes, transactions, taxTypes, transactionService);

        service.saveDefaultInterestTax(55L, new BigDecimal("0.02"), TENANT_ID);
        verify(taxes, never()).save(any());

        service.saveDefaultInterestTax(55L, new BigDecimal("8.10"), TENANT_ID);
        ArgumentCaptor<TransactionTax> saved = ArgumentCaptor.forClass(TransactionTax.class);
        verify(taxes).save(saved.capture());
        assertEquals(new BigDecimal("1.90"), saved.getValue().getTaxAmount());
        assertEquals(new BigDecimal("10.00"), saved.getValue().getGrossAmount());
        assertEquals("INTEREST_TAX", saved.getValue().getTaxType().getCode());
        verify(transactionService).updateTransactionAmount(55L, new BigDecimal("8.10"), TENANT_ID);
    }
}
