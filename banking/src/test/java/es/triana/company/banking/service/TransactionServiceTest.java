package es.triana.company.banking.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;
import org.mockito.Spy;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;

import es.triana.company.banking.model.api.PagedResponse;
import es.triana.company.banking.model.api.TransactionDTO;
import es.triana.company.banking.model.api.TransactionFilterRequest;
import es.triana.company.banking.model.db.Account;
import es.triana.company.banking.model.db.Category;
import es.triana.company.banking.model.db.Merchant;
import es.triana.company.banking.model.db.Tag;
import es.triana.company.banking.model.db.Transaction;
import es.triana.company.banking.model.db.TransactionStatus;
import es.triana.company.banking.model.db.TransactionType;
import es.triana.company.banking.repository.AccountsRepository;
import es.triana.company.banking.repository.CategoryRepository;
import es.triana.company.banking.repository.MerchantRepository;
import es.triana.company.banking.repository.TagRepository;
import es.triana.company.banking.repository.TransactionRepository;
import es.triana.company.banking.repository.TransactionSpecification;
import es.triana.company.banking.repository.TransactionStatusRepository;
import es.triana.company.banking.repository.TransactionTypeRepository;
import es.triana.company.banking.service.exception.TransactionConflictException;
import es.triana.company.banking.service.exception.TransactionNotFoundException;
import es.triana.company.banking.service.exception.TransactionValidationException;
import es.triana.company.banking.service.mapper.TransactionMapper;

class TransactionServiceTest {

    @Mock
    private TransactionRepository transactionRepository;

    @Mock
    private AccountsRepository accountsRepository;

    @Mock
    private CategoryRepository categoryRepository;

    @Mock
    private MerchantRepository merchantRepository;

    @Mock
    private TagRepository tagRepository;

    @Mock
    private TransactionStatusRepository transactionStatusRepository;

    @Mock
    private TransactionTypeRepository transactionTypeRepository;

    @Spy
    private TransactionMapper transactionMapper = new TransactionMapper();

    @Mock
    private AccountsService accountsService;

    @InjectMocks
    private TransactionService transactionService;

    private static final Long TENANT_ID = 1L;
    private static final Long OTHER_TENANT_ID = 2L;
    private static final Long SOURCE_ACCOUNT_ID = 10L;
    private static final Long DESTINATION_ACCOUNT_ID = 20L;
    private static final Long TRANSACTION_ID = 100L;
    private static final Long CATEGORY_ID = 5L;
    private static final Long MERCHANT_ID = 3L;
    private static final Long TAG_ID = 7L;
    private static final Long STATUS_ID = 1L;
    private static final Long TYPE_ID = 1L;

    @BeforeEach
    void setUp() {
        MockitoAnnotations.openMocks(this);
        when(transactionTypeRepository.findById(anyLong()))
                .thenAnswer(invocation -> Optional.of(buildTransactionType(invocation.getArgument(0))));
    }

    // =========================================================================
    // Helper builders
    // =========================================================================

    private TransactionDTO buildValidDto() {
        return TransactionDTO.builder()
                .sourceAccountId(SOURCE_ACCOUNT_ID)
                .destinationAccountId(DESTINATION_ACCOUNT_ID)
                .bookingDate(LocalDateTime.of(2026, 1, 15, 0, 0))
                .valueDate(LocalDateTime.of(2026, 1, 15, 0, 0))
                .amount(250.0)
                .currency("EUR")
                .description("Test transaction")
                .externalId("EXT-001")
                .statusId(STATUS_ID)
                .typeId(1L)
                .categoryId(CATEGORY_ID)
                .merchantId(MERCHANT_ID)
                .build();
    }

    private Category buildCategory(Long id) {
        return Category.builder()
                .id(id)
                .name("Test Category")
                .code("TEST")
                .isFixed(Boolean.TRUE)
                .build();
    }

    private Account buildAccount(Long id, Long tenantId) {
        return Account.builder()
                .id(id)
                .tenantId(tenantId)
                .name("Test Account")
                .lastBalanceReal(BigDecimal.valueOf(1000.0))
                .lastBalanceAvailable(BigDecimal.valueOf(950.0))
                .build();
    }

    private Merchant buildMerchant(Long id) {
        return Merchant.builder()
                .id(id)
                .name("Test Merchant")
                .build();
    }

    private Tag buildTag(Long id, Long tenantId) {
        return Tag.builder()
                .id(id)
                .tenantId(tenantId)
                .name("Test Tag")
                .build();
    }

    private TransactionStatus buildStatus(Long id) {
        return TransactionStatus.builder()
                .id(id)
                .code("BOOKED")
                .description("Booked")
                .build();
    }

    private TransactionType buildTransactionType(Long id) {
        return TransactionType.builder()
                .id(id)
                .name("EXPENSE")
                .description("Expense transaction")
                .build();
    }

    private Transaction buildTransaction(Long id, Long tenantId) {
        return Transaction.builder()
                .id(id)
                .tenantId(tenantId)
                .sourceAccount(buildAccount(SOURCE_ACCOUNT_ID, tenantId))
                .destinationAccount(buildAccount(DESTINATION_ACCOUNT_ID, tenantId))
                .bookingDate(LocalDate.of(2026, 1, 15))
                .valueDate(LocalDate.of(2026, 1, 15))
                .amount(BigDecimal.valueOf(250.0))
                .currency("EUR")
                .descriptionRaw("Test transaction")
                .externalTxId("EXT-001")
                .status(buildStatus(STATUS_ID))
                .transactionType(buildTransactionType(TYPE_ID))
                .category(buildCategory(CATEGORY_ID))
                .merchant(buildMerchant(MERCHANT_ID))
                .tags(new java.util.LinkedHashSet<>(List.of(buildTag(TAG_ID, tenantId))))
                .createdAt(LocalDateTime.now())
                .updatedAt(LocalDateTime.now())
                .build();
    }

    private void stubAccountLookup(Long accountId, Account account) {
        when(accountsRepository.findById(accountId)).thenReturn(Optional.of(account));
    }

    private void stubBothAccounts() {
        stubAccountLookup(SOURCE_ACCOUNT_ID, buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID));
        stubAccountLookup(DESTINATION_ACCOUNT_ID, buildAccount(DESTINATION_ACCOUNT_ID, TENANT_ID));
    }

    private void stubCategoryLookup(Long categoryId) {
        when(categoryRepository.findById(categoryId)).thenReturn(Optional.of(buildCategory(categoryId)));
    }

    private void stubMerchantLookup(Long merchantId) {
        when(merchantRepository.findById(merchantId)).thenReturn(Optional.of(buildMerchant(merchantId)));
    }

    private void stubTagLookup(Long tagId) {
        when(tagRepository.findByIdAndTenantId(tagId, TENANT_ID)).thenReturn(Optional.of(buildTag(tagId, TENANT_ID)));
    }

    private void stubStatusLookup(Long statusId) {
        when(transactionStatusRepository.findById(statusId)).thenReturn(Optional.of(buildStatus(statusId)));
    }

    private void stubTransactionSaves() {
        AtomicLong nextId = new AtomicLong(TRANSACTION_ID);
        when(transactionRepository.save(any(Transaction.class))).thenAnswer(invocation -> {
            Transaction transaction = invocation.getArgument(0);
            if (transaction.getId() == null) {
                transaction.setId(nextId.getAndIncrement());
            }
            return transaction;
        });
    }

    // =========================================================================
    // createTransaction
    // =========================================================================
    @Nested
    @DisplayName("createTransaction")
    class CreateTransaction {

        @Test
        @DisplayName("should create transaction with valid data")
        void createValidTransaction() {
            TransactionDTO dto = buildValidDto();
            dto.setAmount(-250.0);
            stubBothAccounts();
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(TENANT_ID, "EXT-001")).thenReturn(false);
            stubTransactionSaves();

            TransactionDTO result = transactionService.createTransaction(dto, TENANT_ID);

            assertNotNull(result);
            assertEquals(-250.0, result.getAmount());
            assertEquals("EUR", result.getCurrency());
            ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
            verify(transactionRepository, times(3)).save(captor.capture());
            Transaction source = captor.getAllValues().get(0);
            Transaction mirror = captor.getAllValues().get(1);
            assertSame(source, captor.getAllValues().get(2));
            assertEquals(SOURCE_ACCOUNT_ID, source.getSourceAccount().getId());
            assertEquals(DESTINATION_ACCOUNT_ID, mirror.getSourceAccount().getId());
            assertEquals(source.getAmount().negate(), mirror.getAmount());
            assertEquals(source.getId(), mirror.getLinkedTransactionId());
            assertEquals(mirror.getId(), source.getLinkedTransactionId());
        }

        @Test
        @DisplayName("should create transaction without destination account (single-account tx)")
        void createWithoutDestination() {
            TransactionDTO dto = buildValidDto();
            dto.setDestinationAccountId(null);
            Transaction saved = buildTransaction(TRANSACTION_ID, TENANT_ID);
            saved.setDestinationAccount(null);

            stubAccountLookup(SOURCE_ACCOUNT_ID, buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID));
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(TENANT_ID, "EXT-001")).thenReturn(false);
            when(transactionRepository.save(any(Transaction.class))).thenReturn(saved);

            TransactionDTO result = transactionService.createTransaction(dto, TENANT_ID);

            assertNotNull(result);
            assertNull(result.getDestinationAccountId());
        }

        @Test
        @DisplayName("should normalize currency to uppercase 3-letter ISO code")
        void normalizeCurrencyToUppercase() {
            TransactionDTO dto = buildValidDto();
            dto.setCurrency("eur");

            stubBothAccounts();
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(TENANT_ID, "EXT-001")).thenReturn(false);
            stubTransactionSaves();

            transactionService.createTransaction(dto, TENANT_ID);

            ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
            verify(transactionRepository, times(3)).save(captor.capture());
            assertTrue(captor.getAllValues().stream().allMatch(transaction -> "EUR".equals(transaction.getCurrency())));
        }

        @Test
        @DisplayName("should resolve and persist tags when tagIds are provided")
        void createTransactionWithTags() {
            TransactionDTO dto = buildValidDto();
            dto.setTagIds(List.of(TAG_ID));

            stubBothAccounts();
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubTagLookup(TAG_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(TENANT_ID, "EXT-001")).thenReturn(false);
            stubTransactionSaves();

            transactionService.createTransaction(dto, TENANT_ID);

            ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
            verify(transactionRepository, times(3)).save(captor.capture());
            assertTrue(captor.getAllValues().stream().allMatch(transaction ->
                    transaction.getTags().stream().map(Tag::getId).toList().equals(List.of(TAG_ID))));
        }

        // --- Validation: null payload ---
        @Test
        @DisplayName("should reject null payload")
        void rejectNullPayload() {
                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.createTransaction(null, TENANT_ID));
            assertEquals("Transaction payload is required", ex.getMessage());
        }

        // --- Validation: null tenant (BR-004, FR-009) ---
        @Test
        @DisplayName("should reject null tenantId [BR-004, FR-009]")
        void rejectNullTenantId() {
                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.createTransaction(buildValidDto(), null));
            assertEquals("Tenant id is required", ex.getMessage());
        }

        // --- Validation: missing source account ---
        @Test
        @DisplayName("should reject null source account id")
        void rejectNullSourceAccount() {
            TransactionDTO dto = buildValidDto();
            dto.setSourceAccountId(null);

                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertEquals("Source account id is required", ex.getMessage());
        }

        // --- Validation: missing booking date ---
        @Test
        @DisplayName("should reject null booking date")
        void rejectNullBookingDate() {
            TransactionDTO dto = buildValidDto();
            dto.setBookingDate(null);

                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertEquals("Booking date is required", ex.getMessage());
        }

        // --- Validation: zero amount ---
        @Test
        @DisplayName("should reject zero amount")
        void rejectZeroAmount() {
            TransactionDTO dto = buildValidDto();
            dto.setAmount(0.0);

                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertEquals("Amount must be non-zero", ex.getMessage());
        }

        // --- Validation: negative amount is allowed (expenses are negative) ---
        @Test
        @DisplayName("should accept negative amount for expenses")
        void acceptNegativeAmount() {
            TransactionDTO dto = buildValidDto();
            dto.setAmount(-50.0);
            Transaction saved = buildTransaction(TRANSACTION_ID, TENANT_ID);
            saved.setAmount(BigDecimal.valueOf(-50.0));

            stubBothAccounts();
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(TENANT_ID, "EXT-001")).thenReturn(false);
            when(transactionRepository.save(any(Transaction.class))).thenReturn(saved);

            TransactionDTO result = transactionService.createTransaction(dto, TENANT_ID);
            assertNotNull(result);
            assertEquals(-50.0, result.getAmount());
        }

        // --- Validation: null amount ---
        @Test
        @DisplayName("should reject null amount")
        void rejectNullAmount() {
            TransactionDTO dto = buildValidDto();
            dto.setAmount(null);

                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertEquals("Amount must be provided", ex.getMessage());
        }

        // --- Validation: invalid currency format ---
        @Test
        @DisplayName("should reject invalid currency format (not 3-letter ISO)")
        void rejectInvalidCurrency() {
            TransactionDTO dto = buildValidDto();
            dto.setCurrency("EURO");

                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertEquals("Currency must be a 3-letter uppercase ISO code", ex.getMessage());
        }

        @Test
        @DisplayName("should reject null currency")
        void rejectNullCurrency() {
            TransactionDTO dto = buildValidDto();
            dto.setCurrency(null);

                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertEquals("Currency must be a 3-letter uppercase ISO code", ex.getMessage());
        }

        @Test
        @DisplayName("should reject numeric currency")
        void rejectNumericCurrency() {
            TransactionDTO dto = buildValidDto();
            dto.setCurrency("123");

                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertEquals("Currency must be a 3-letter uppercase ISO code", ex.getMessage());
        }

        // --- Validation: source account not found ---
        @Test
        @DisplayName("should reject when source account does not exist")
        void rejectNonExistentSourceAccount() {
            TransactionDTO dto = buildValidDto();
            when(accountsRepository.findById(SOURCE_ACCOUNT_ID)).thenReturn(Optional.empty());

                TransactionNotFoundException ex = assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertTrue(ex.getMessage().contains("Source account not found"));
        }

        // --- Validation: source account belongs to different tenant (BR-004) ---
        @Test
        @DisplayName("should reject source account from different tenant [BR-004]")
        void rejectSourceAccountOtherTenant() {
            TransactionDTO dto = buildValidDto();
            stubAccountLookup(SOURCE_ACCOUNT_ID, buildAccount(SOURCE_ACCOUNT_ID, OTHER_TENANT_ID));

                TransactionNotFoundException ex = assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertTrue(ex.getMessage().contains("Source account not found"));
        }

        // --- Validation: destination account not found ---
        @Test
        @DisplayName("should reject when destination account does not exist")
        void rejectNonExistentDestinationAccount() {
            TransactionDTO dto = buildValidDto();
            stubAccountLookup(SOURCE_ACCOUNT_ID, buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID));
            when(accountsRepository.findById(DESTINATION_ACCOUNT_ID)).thenReturn(Optional.empty());

                TransactionNotFoundException ex = assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertTrue(ex.getMessage().contains("Destination account not found"));
        }

        // --- Validation: destination account belongs to different tenant (BR-004) ---
        @Test
        @DisplayName("should reject destination account from different tenant [BR-004]")
        void rejectDestinationAccountOtherTenant() {
            TransactionDTO dto = buildValidDto();
            stubAccountLookup(SOURCE_ACCOUNT_ID, buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID));
            stubAccountLookup(DESTINATION_ACCOUNT_ID, buildAccount(DESTINATION_ACCOUNT_ID, OTHER_TENANT_ID));

                TransactionNotFoundException ex = assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertTrue(ex.getMessage().contains("Destination account not found"));
        }

        // --- Idempotency: duplicate external_tx_id (DDT §6) ---
        @Test
        @DisplayName("should reject duplicate external_tx_id within same tenant [idempotency]")
        void rejectDuplicateExternalId() {
            TransactionDTO dto = buildValidDto();
            stubBothAccounts();
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(TENANT_ID, "EXT-001")).thenReturn(true);

                TransactionConflictException ex = assertThrows(TransactionConflictException.class,
                    () -> transactionService.createTransaction(dto, TENANT_ID));
            assertTrue(ex.getMessage().contains("already exists"));
        }

        // --- Idempotency: same external_tx_id for different tenants is allowed ---
        @Test
        @DisplayName("should allow same external_tx_id for different tenants [FR-009]")
        void allowSameExternalIdDifferentTenant() {
            TransactionDTO dto = buildValidDto();
            Transaction saved = buildTransaction(TRANSACTION_ID, OTHER_TENANT_ID);

            stubAccountLookup(SOURCE_ACCOUNT_ID, buildAccount(SOURCE_ACCOUNT_ID, OTHER_TENANT_ID));
            stubAccountLookup(DESTINATION_ACCOUNT_ID, buildAccount(DESTINATION_ACCOUNT_ID, OTHER_TENANT_ID));
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(OTHER_TENANT_ID, "EXT-001")).thenReturn(false);
            when(transactionRepository.save(any(Transaction.class))).thenReturn(saved);

            TransactionDTO result = transactionService.createTransaction(dto, OTHER_TENANT_ID);
            assertNotNull(result);
        }

        // --- Null external id should be accepted (no idempotency check) ---
        @Test
        @DisplayName("should accept null externalId without idempotency check")
        void acceptNullExternalId() {
            TransactionDTO dto = buildValidDto();
            dto.setExternalId(null);
            Transaction saved = buildTransaction(TRANSACTION_ID, TENANT_ID);
            saved.setExternalTxId(null);

            stubBothAccounts();
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.save(any(Transaction.class))).thenReturn(saved);

            TransactionDTO result = transactionService.createTransaction(dto, TENANT_ID);
            assertNotNull(result);
            verify(transactionRepository, never()).existsByTenantIdAndExternalTxId(anyLong(), anyString());
        }

        // --- Default statusId when not provided ---
        @Test
        @DisplayName("should default statusId to 1 when not provided [BR-005]")
        void defaultStatusId() {
            TransactionDTO dto = buildValidDto();
            dto.setStatusId(null);

            stubBothAccounts();
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(TENANT_ID, "EXT-001")).thenReturn(false);
            stubTransactionSaves();

            transactionService.createTransaction(dto, TENANT_ID);

            ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
            verify(transactionRepository, times(3)).save(captor.capture());
            assertTrue(captor.getAllValues().stream().allMatch(transaction -> STATUS_ID.equals(transaction.getStatus().getId())));
        }

        @Test
        @DisplayName("should update balance for simple transaction (no destination)")
        void updateBalanceForSimpleTransaction() {
            TransactionDTO dto = buildValidDto();
            dto.setDestinationAccountId(null);
            dto.setAmount(100.0);
            Transaction saved = buildTransaction(TRANSACTION_ID, TENANT_ID);
            saved.setDestinationAccount(null);
            saved.setAmount(BigDecimal.valueOf(100.0));

            stubAccountLookup(SOURCE_ACCOUNT_ID, buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID));
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(TENANT_ID, "EXT-001")).thenReturn(false);
            when(transactionRepository.save(any(Transaction.class))).thenReturn(saved);

            transactionService.createTransaction(dto, TENANT_ID);

            // Should call updateAccountBalances once for source account with the amount directly
            verify(accountsService).updateAccountBalances(
                eq(SOURCE_ACCOUNT_ID), 
                eq(TENANT_ID), 
                eq(BigDecimal.valueOf(100.0)),
                eq(true)
            );
            verify(accountsService, times(1)).updateAccountBalances(anyLong(), anyLong(), any(BigDecimal.class), eq(true));
        }

        @Test
        @DisplayName("should update balance for simple transaction with negative amount (expense)")
        void updateBalanceForExpense() {
            TransactionDTO dto = buildValidDto();
            dto.setDestinationAccountId(null);
            dto.setAmount(-50.0);
            Transaction saved = buildTransaction(TRANSACTION_ID, TENANT_ID);
            saved.setDestinationAccount(null);
            saved.setAmount(BigDecimal.valueOf(-50.0));

            stubAccountLookup(SOURCE_ACCOUNT_ID, buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID));
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(TENANT_ID, "EXT-001")).thenReturn(false);
            when(transactionRepository.save(any(Transaction.class))).thenReturn(saved);

            transactionService.createTransaction(dto, TENANT_ID);

            // Should subtract from balance (negative amount)
            verify(accountsService).updateAccountBalances(
                eq(SOURCE_ACCOUNT_ID), 
                eq(TENANT_ID), 
                eq(BigDecimal.valueOf(-50.0)),
                eq(true)
            );
        }

        @Test
        @DisplayName("should update balance for both accounts in transfer")
        void updateBalanceForTransfer() {
            TransactionDTO dto = buildValidDto();
            dto.setAmount(-200.0);

            stubBothAccounts();
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(TENANT_ID, "EXT-001")).thenReturn(false);
            stubTransactionSaves();

            transactionService.createTransaction(dto, TENANT_ID);

            // Should subtract from source account
            verify(accountsService).updateAccountBalances(
                eq(SOURCE_ACCOUNT_ID), 
                eq(TENANT_ID), 
                eq(BigDecimal.valueOf(-200.0)),
                eq(true)
            );
            // Should add to destination account
            verify(accountsService).updateAccountBalances(
                eq(DESTINATION_ACCOUNT_ID), 
                eq(TENANT_ID), 
                eq(BigDecimal.valueOf(200.0)),
                eq(true)
            );
            // Should be called exactly twice
            verify(accountsService, times(2)).updateAccountBalances(anyLong(), anyLong(), any(BigDecimal.class), eq(true));
        }
    }

    // =========================================================================
    // getTransactionById
    // =========================================================================
    @Nested
    @DisplayName("getTransactionById")
    class GetTransactionById {

        @Test
        @DisplayName("should return transaction scoped to tenant [BR-004]")
        void getByIdSuccess() {
            Transaction tx = buildTransaction(TRANSACTION_ID, TENANT_ID);
            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.of(tx));

            TransactionDTO result = transactionService.getTransactionById(TRANSACTION_ID, TENANT_ID);

            assertNotNull(result);
            assertEquals(250.0, result.getAmount());
            verify(transactionRepository).findByIdAndTenantId(TRANSACTION_ID, TENANT_ID);
        }

        @Test
        @DisplayName("should throw when transaction not found")
        void getByIdNotFound() {
            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.empty());

                TransactionNotFoundException ex = assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.getTransactionById(TRANSACTION_ID, TENANT_ID));
            assertTrue(ex.getMessage().contains("Transaction not found"));
        }

        @Test
        @DisplayName("should reject null transactionId")
        void rejectNullTransactionId() {
                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.getTransactionById(null, TENANT_ID));
            assertEquals("Transaction id is required", ex.getMessage());
        }

        @Test
        @DisplayName("should reject null tenantId [BR-004]")
        void rejectNullTenantId() {
                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.getTransactionById(TRANSACTION_ID, null));
            assertEquals("Tenant id is required", ex.getMessage());
        }

        @Test
        @DisplayName("should not return transaction from different tenant [BR-004, BR-007]")
        void isolateBetweenTenants() {
            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.empty());

                assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.getTransactionById(TRANSACTION_ID, TENANT_ID));
        }
    }

    // =========================================================================
    // getTransactionsByAccount
    // =========================================================================
    @Nested
    @DisplayName("getTransactionsByAccount")
    class GetTransactionsByAccount {

        @Test
        @DisplayName("should return transactions for account (source or destination) [FR-005]")
        void getByAccountSuccess() {
            Account account = buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID);
            Transaction tx = buildTransaction(TRANSACTION_ID, TENANT_ID);

            stubAccountLookup(SOURCE_ACCOUNT_ID, account);
            when(transactionRepository.findAllByTenantIdAndAccountId(TENANT_ID, SOURCE_ACCOUNT_ID))
                    .thenReturn(List.of(tx));

            List<TransactionDTO> result = transactionService.getTransactionsByAccount(SOURCE_ACCOUNT_ID, TENANT_ID);

            assertEquals(1, result.size());
            assertEquals(250.0, result.get(0).getAmount());
        }

        @Test
        @DisplayName("should reject account from different tenant [BR-004]")
        void rejectAccountOtherTenant() {
            Account account = buildAccount(SOURCE_ACCOUNT_ID, OTHER_TENANT_ID);
            stubAccountLookup(SOURCE_ACCOUNT_ID, account);

                assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.getTransactionsByAccount(SOURCE_ACCOUNT_ID, TENANT_ID));
        }

        @Test
        @DisplayName("should reject non-existent account")
        void rejectNonExistentAccount() {
            when(accountsRepository.findById(SOURCE_ACCOUNT_ID)).thenReturn(Optional.empty());

                assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.getTransactionsByAccount(SOURCE_ACCOUNT_ID, TENANT_ID));
        }

        @Test
        @DisplayName("should return empty list when no transactions exist for account")
        void returnEmptyForNoTransactions() {
            Account account = buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID);
            stubAccountLookup(SOURCE_ACCOUNT_ID, account);
            when(transactionRepository.findAllByTenantIdAndAccountId(TENANT_ID, SOURCE_ACCOUNT_ID))
                    .thenReturn(Collections.emptyList());

            List<TransactionDTO> result = transactionService.getTransactionsByAccount(SOURCE_ACCOUNT_ID, TENANT_ID);
            assertTrue(result.isEmpty());
        }

        @Test
        @DisplayName("should reject null accountId")
        void rejectNullAccountId() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.getTransactionsByAccount(null, TENANT_ID));
        }
    }

    // =========================================================================
    // getTransactionsByTenant
    // =========================================================================
    @Nested
    @DisplayName("getTransactionsByTenant")
    class GetTransactionsByTenant {

        @Test
        @DisplayName("should return all transactions for tenant [FR-009]")
        void getByTenantSuccess() {
            Transaction tx1 = buildTransaction(100L, TENANT_ID);
            Transaction tx2 = buildTransaction(101L, TENANT_ID);

            when(transactionRepository.findAllByTenantIdOrderByBookingDateDescIdDesc(TENANT_ID))
                    .thenReturn(List.of(tx1, tx2));

            List<TransactionDTO> result = transactionService.getTransactionsByTenant(TENANT_ID);

            assertEquals(2, result.size());
        }

        @Test
        @DisplayName("reconstructs real balances across accounts, linked transfers and pending transactions")
        void reconstructsBalancesIndependentlyOfSearchFilters() {
            Account source = buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID);
            source.setLastBalanceReal(new BigDecimal("1020.00"));
            Account destination = buildAccount(DESTINATION_ACCOUNT_ID, TENANT_ID);
            destination.setLastBalanceReal(new BigDecimal("540.00"));

            Transaction newest = buildTransaction(105L, TENANT_ID);
            newest.setSourceAccount(source);
            newest.setDestinationAccount(null);
            newest.setAmount(new BigDecimal("-20.00"));

            Transaction mirror = buildTransaction(104L, TENANT_ID);
            mirror.setSourceAccount(destination);
            mirror.setDestinationAccount(null);
            mirror.setAmount(new BigDecimal("40.00"));
            mirror.setLinkedTransactionId(103L);

            Transaction transfer = buildTransaction(103L, TENANT_ID);
            transfer.setSourceAccount(source);
            transfer.setDestinationAccount(destination);
            transfer.setAmount(new BigDecimal("-40.00"));
            transfer.setLinkedTransactionId(104L);

            Transaction pending = buildTransaction(102L, TENANT_ID);
            pending.setSourceAccount(source);
            pending.setDestinationAccount(null);
            pending.setAmount(new BigDecimal("-5.00"));
            pending.setStatus(TransactionStatus.builder().id(2L).code("PENDING").build());

            Transaction older = buildTransaction(101L, TENANT_ID);
            older.setSourceAccount(source);
            older.setDestinationAccount(null);
            older.setAmount(new BigDecimal("80.00"));

            List<Transaction> history = List.of(newest, mirror, transfer, pending, older);
            when(accountsRepository.findByTenantId(TENANT_ID)).thenReturn(List.of(source, destination));
            when(transactionRepository.findAllByTenantIdOrderByBookingDateDescIdDesc(TENANT_ID)).thenReturn(history);
            when(transactionRepository.findAll(any(TransactionSpecification.class), any(Pageable.class)))
                    .thenReturn(new PageImpl<>(List.of(mirror, older), PageRequest.of(0, 2), 2));

            PagedResponse<TransactionDTO> result = transactionService.searchTransactions(new TransactionFilterRequest(), TENANT_ID);
            assertEquals(0, new BigDecimal("540.00").compareTo(result.getContent().get(0).getBalanceAfter()));
            assertEquals(0, new BigDecimal("1080.00").compareTo(result.getContent().get(1).getBalanceAfter()));

            List<TransactionDTO> all = transactionService.getTransactionsByTenant(TENANT_ID);
            assertEquals(0, new BigDecimal("1020.00").compareTo(all.get(0).getBalanceAfter()));
            assertEquals(0, new BigDecimal("1040.00").compareTo(all.get(2).getBalanceAfter()));
            assertEquals(0, new BigDecimal("1080.00").compareTo(all.get(3).getBalanceAfter()));
        }

        @Test
        @DisplayName("reverses legacy transfers when reconstructing destination account history")
        void reconstructsLegacyTransferDestinationBalance() {
            Account source = buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID);
            Account destination = buildAccount(DESTINATION_ACCOUNT_ID, TENANT_ID);
            source.setLastBalanceReal(new BigDecimal("900.00"));
            destination.setLastBalanceReal(new BigDecimal("600.00"));
            Transaction transfer = buildTransaction(102L, TENANT_ID);
            transfer.setSourceAccount(source);
            transfer.setDestinationAccount(destination);
            transfer.setAmount(new BigDecimal("-100.00"));
            Transaction olderDestination = buildTransaction(101L, TENANT_ID);
            olderDestination.setSourceAccount(destination);
            olderDestination.setDestinationAccount(null);
            olderDestination.setAmount(new BigDecimal("10.00"));
            when(accountsRepository.findByTenantId(TENANT_ID)).thenReturn(List.of(source, destination));
            when(transactionRepository.findAllByTenantIdOrderByBookingDateDescIdDesc(TENANT_ID))
                    .thenReturn(List.of(transfer, olderDestination));

            List<TransactionDTO> result = transactionService.getTransactionsByTenant(TENANT_ID);
            assertEquals(0, new BigDecimal("500.00").compareTo(result.get(1).getBalanceAfter()));
        }

        @Test
        @DisplayName("should return empty list when tenant has no transactions")
        void returnEmptyForTenantNoTransactions() {
            when(transactionRepository.findAllByTenantIdOrderByBookingDateDescIdDesc(TENANT_ID))
                    .thenReturn(Collections.emptyList());

            List<TransactionDTO> result = transactionService.getTransactionsByTenant(TENANT_ID);
            assertTrue(result.isEmpty());
        }

        @Test
        @DisplayName("should reject null tenantId [BR-004]")
        void rejectNullTenantId() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.getTransactionsByTenant(null));
        }
    }

    // =========================================================================
    // getTransactionsByDateRange
    // =========================================================================
    @Nested
    @DisplayName("getTransactionsByDateRange [FR-005]")
    class GetTransactionsByDateRange {

        private final LocalDate START = LocalDate.of(2026, 1, 1);
        private final LocalDate END = LocalDate.of(2026, 1, 31);

        @Test
        @DisplayName("should return transactions within date range")
        void getByDateRangeSuccess() {
            Transaction tx = buildTransaction(TRANSACTION_ID, TENANT_ID);
            when(transactionRepository
                    .findAllByTenantIdAndBookingDateBetweenOrderByBookingDateDescIdDesc(TENANT_ID, START, END))
                    .thenReturn(List.of(tx));

            List<TransactionDTO> result = transactionService.getTransactionsByDateRange(START, END, TENANT_ID);

            assertEquals(1, result.size());
        }

        @Test
        @DisplayName("should accept same start and end date")
        void acceptSameStartEnd() {
            when(transactionRepository
                    .findAllByTenantIdAndBookingDateBetweenOrderByBookingDateDescIdDesc(TENANT_ID, START, START))
                    .thenReturn(Collections.emptyList());

            List<TransactionDTO> result = transactionService.getTransactionsByDateRange(START, START, TENANT_ID);
            assertNotNull(result);
        }

        @Test
        @DisplayName("should reject end date before start date")
        void rejectEndBeforeStart() {
                TransactionValidationException ex = assertThrows(TransactionValidationException.class,
                    () -> transactionService.getTransactionsByDateRange(END, START, TENANT_ID));
            assertTrue(ex.getMessage().contains("End date must be greater than or equal to start date"));
        }

        @Test
        @DisplayName("should reject null start date")
        void rejectNullStartDate() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.getTransactionsByDateRange(null, END, TENANT_ID));
        }

        @Test
        @DisplayName("should reject null end date")
        void rejectNullEndDate() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.getTransactionsByDateRange(START, null, TENANT_ID));
        }

        @Test
        @DisplayName("should reject null tenantId")
        void rejectNullTenant() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.getTransactionsByDateRange(START, END, null));
        }
    }

    // =========================================================================
    // updateTransaction
    // =========================================================================
    @Nested
    @DisplayName("updateTransaction")
    class UpdateTransaction {

        @Test
        @DisplayName("should update transaction with valid data")
        void updateSuccess() {
            TransactionDTO dto = buildValidDto();
            dto.setAmount(500.0);
            Transaction existing = buildTransaction(TRANSACTION_ID, TENANT_ID);
            Transaction saved = buildTransaction(TRANSACTION_ID, TENANT_ID);
            saved.setAmount(BigDecimal.valueOf(500.0));

            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.of(existing));
            stubBothAccounts();
                stubCategoryLookup(CATEGORY_ID);
                stubMerchantLookup(MERCHANT_ID);
                stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxIdAndIdNot(TENANT_ID, "EXT-001", TRANSACTION_ID))
                    .thenReturn(false);
            when(transactionRepository.save(existing)).thenReturn(saved);

            TransactionDTO result = transactionService.updateTransaction(TRANSACTION_ID, dto, TENANT_ID);

            assertNotNull(result);
            assertEquals(500.0, result.getAmount());
            verify(transactionRepository).save(existing);
        }


        @Test
        @DisplayName("should revert old balance and apply new balance on update")
        void updateBalanceOnTransactionUpdate() {
            TransactionDTO dto = buildValidDto();
            dto.setAmount(300.0);
            dto.setDestinationAccountId(null);
            
            Transaction existing = buildTransaction(TRANSACTION_ID, TENANT_ID);
            existing.setAmount(BigDecimal.valueOf(100.0));
            existing.setDestinationAccount(null);
            
            Transaction saved = buildTransaction(TRANSACTION_ID, TENANT_ID);
            saved.setAmount(BigDecimal.valueOf(300.0));
            saved.setDestinationAccount(null);

            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.of(existing));
            stubAccountLookup(SOURCE_ACCOUNT_ID, buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID));
                stubCategoryLookup(CATEGORY_ID);
                stubMerchantLookup(MERCHANT_ID);
                stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxIdAndIdNot(TENANT_ID, "EXT-001", TRANSACTION_ID))
                    .thenReturn(false);
            when(transactionRepository.save(existing)).thenReturn(saved);

            transactionService.updateTransaction(TRANSACTION_ID, dto, TENANT_ID);

            // Should revert old balance: -100
            verify(accountsService).updateAccountBalances(
                eq(SOURCE_ACCOUNT_ID), 
                eq(TENANT_ID), 
                eq(BigDecimal.valueOf(-100.0)),
                eq(true)
            );
            // Should apply new balance: +300
            verify(accountsService).updateAccountBalances(
                eq(SOURCE_ACCOUNT_ID), 
                eq(TENANT_ID), 
                eq(BigDecimal.valueOf(300.0)),
                eq(true)
            );
            verify(accountsService, times(2)).updateAccountBalances(anyLong(), anyLong(), any(BigDecimal.class), eq(true));
        }

        @Test
        @DisplayName("should update balances when converting simple tx to transfer")
        void updateBalanceWhenConvertingToTransfer() {
            TransactionDTO dto = buildValidDto();
            dto.setDestinationAccountId(DESTINATION_ACCOUNT_ID);
            dto.setAmount(-150.0);
            
            Transaction existing = buildTransaction(TRANSACTION_ID, TENANT_ID);
            existing.setAmount(BigDecimal.valueOf(150.0));
            existing.setDestinationAccount(null); // Was simple transaction
            
            Transaction saved = buildTransaction(TRANSACTION_ID, TENANT_ID);
            saved.setAmount(BigDecimal.valueOf(-150.0));
            saved.setDestinationAccount(buildAccount(DESTINATION_ACCOUNT_ID, TENANT_ID)); // Now transfer

            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.of(existing));
            stubBothAccounts();
                stubCategoryLookup(CATEGORY_ID);
                stubMerchantLookup(MERCHANT_ID);
                stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxIdAndIdNot(TENANT_ID, "EXT-001", TRANSACTION_ID))
                    .thenReturn(false);
            when(transactionRepository.save(existing)).thenReturn(saved);

            transactionService.updateTransaction(TRANSACTION_ID, dto, TENANT_ID);

            verify(accountsService, times(2)).updateAccountBalances(
                eq(SOURCE_ACCOUNT_ID), 
                eq(TENANT_ID), 
                eq(BigDecimal.valueOf(-150.0)),
                eq(true)
            );
            verify(accountsService).updateAccountBalances(
                eq(DESTINATION_ACCOUNT_ID), 
                eq(TENANT_ID), 
                eq(BigDecimal.valueOf(150.0)),
                eq(true)
            );
            verify(accountsService, times(3)).updateAccountBalances(anyLong(), anyLong(), any(BigDecimal.class), eq(true));
        }

        @Test
        @DisplayName("should reject update when transaction not found [BR-004]")
        void rejectNotFound() {
            TransactionDTO dto = buildValidDto();
            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.empty());

                assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.updateTransaction(TRANSACTION_ID, dto, TENANT_ID));
        }

        @Test
        @DisplayName("should reject update with duplicate externalId from another transaction [idempotency]")
        void rejectDuplicateExternalIdOnUpdate() {
            TransactionDTO dto = buildValidDto();
            Transaction existing = buildTransaction(TRANSACTION_ID, TENANT_ID);

            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.of(existing));
            stubBothAccounts();
                stubCategoryLookup(CATEGORY_ID);
                stubMerchantLookup(MERCHANT_ID);
                stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxIdAndIdNot(TENANT_ID, "EXT-001", TRANSACTION_ID))
                    .thenReturn(true);

                TransactionConflictException ex = assertThrows(TransactionConflictException.class,
                    () -> transactionService.updateTransaction(TRANSACTION_ID, dto, TENANT_ID));
            assertTrue(ex.getMessage().contains("already exists"));
        }

        @Test
        @DisplayName("should allow update keeping same externalId [idempotency]")
        void allowSameExternalId() {
            TransactionDTO dto = buildValidDto();
            Transaction existing = buildTransaction(TRANSACTION_ID, TENANT_ID);

            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.of(existing));
            stubBothAccounts();
                stubCategoryLookup(CATEGORY_ID);
                stubMerchantLookup(MERCHANT_ID);
                stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxIdAndIdNot(TENANT_ID, "EXT-001", TRANSACTION_ID))
                    .thenReturn(false);
            when(transactionRepository.save(existing)).thenReturn(existing);

            TransactionDTO result = transactionService.updateTransaction(TRANSACTION_ID, dto, TENANT_ID);
            assertNotNull(result);
        }

        @Test
        @DisplayName("should revert balance when deleting simple transaction")
        void revertBalanceOnDeleteSimpleTransaction() {
            Transaction tx = buildTransaction(TRANSACTION_ID, TENANT_ID);
            tx.setAmount(BigDecimal.valueOf(75.0));
            tx.setDestinationAccount(null);
            
            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.of(tx));

            transactionService.deleteTransaction(TRANSACTION_ID, TENANT_ID);

            // Should revert: subtract the amount
            verify(accountsService).updateAccountBalances(
                eq(SOURCE_ACCOUNT_ID), 
                eq(TENANT_ID), 
                eq(BigDecimal.valueOf(-75.0)),
                eq(true)
            );
            verify(transactionRepository).delete(tx);
        }

        @Test
        @DisplayName("should revert balance for both accounts when deleting transfer")
        void revertBalanceOnDeleteTransfer() {
            Transaction tx = buildTransaction(TRANSACTION_ID, TENANT_ID);
            tx.setAmount(BigDecimal.valueOf(-500.0));
            
            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.of(tx));

            transactionService.deleteTransaction(TRANSACTION_ID, TENANT_ID);

            // Should revert: add back to source (was subtracted)
            verify(accountsService).updateAccountBalances(
                eq(SOURCE_ACCOUNT_ID), 
                eq(TENANT_ID), 
                eq(BigDecimal.valueOf(500.0)),
                eq(true)
            );
            // Should revert: subtract from destination (was added)
            verify(accountsService).updateAccountBalances(
                eq(DESTINATION_ACCOUNT_ID), 
                eq(TENANT_ID), 
                eq(BigDecimal.valueOf(-500.0)),
                eq(true)
            );
            verify(accountsService, times(2)).updateAccountBalances(anyLong(), anyLong(), any(BigDecimal.class), eq(true));
            verify(transactionRepository).delete(tx);
        }

        @Test
        @DisplayName("should re-validate source account on update")
        void revalidateSourceOnUpdate() {
            TransactionDTO dto = buildValidDto();
            Transaction existing = buildTransaction(TRANSACTION_ID, TENANT_ID);

            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.of(existing));
            when(accountsRepository.findById(SOURCE_ACCOUNT_ID)).thenReturn(Optional.empty());

                assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.updateTransaction(TRANSACTION_ID, dto, TENANT_ID));
        }

        @Test
        @DisplayName("should reject null transactionId")
        void rejectNullTransactionId() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.updateTransaction(null, buildValidDto(), TENANT_ID));
        }

        @Test
        @DisplayName("should reject null tenantId")
        void rejectNullTenantId() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.updateTransaction(TRANSACTION_ID, buildValidDto(), null));
        }
    }

    // =========================================================================
    // deleteTransaction
    // =========================================================================
    @Nested
    @DisplayName("deleteTransaction")
    class DeleteTransaction {

        @Test
        @DisplayName("should delete transaction belonging to tenant")
        void deleteSuccess() {
            Transaction tx = buildTransaction(TRANSACTION_ID, TENANT_ID);
            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.of(tx));

            transactionService.deleteTransaction(TRANSACTION_ID, TENANT_ID);

            verify(transactionRepository).delete(tx);
        }

        @Test
        @DisplayName("should reject delete when transaction not found")
        void rejectNotFound() {
            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.empty());

                assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.deleteTransaction(TRANSACTION_ID, TENANT_ID));
        }

        @Test
        @DisplayName("should not delete transaction from different tenant [BR-004]")
        void isolateDelete() {
            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.empty());

                assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.deleteTransaction(TRANSACTION_ID, TENANT_ID));
            verify(transactionRepository, never()).delete(any(Transaction.class));
        }

        @Test
        @DisplayName("should reject null transactionId")
        void rejectNullTransactionId() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.deleteTransaction(null, TENANT_ID));
        }

        @Test
        @DisplayName("should reject null tenantId")
        void rejectNullTenantId() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.deleteTransaction(TRANSACTION_ID, null));
        }
    }

    // =========================================================================
    // getAccountBalance
    // =========================================================================
    @Nested
    @DisplayName("getAccountBalance")
    class GetAccountBalance {

        @Test
        @DisplayName("should return lastBalanceReal when available")
        void returnBalanceReal() {
            Account account = buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID);
            account.setLastBalanceReal(BigDecimal.valueOf(1500.0));
            account.setLastBalanceAvailable(BigDecimal.valueOf(1200.0));
            stubAccountLookup(SOURCE_ACCOUNT_ID, account);

            Double balance = transactionService.getAccountBalance(SOURCE_ACCOUNT_ID, TENANT_ID);

            assertEquals(1500.0, balance);
        }

        @Test
        @DisplayName("should fall back to lastBalanceAvailable when real is null")
        void fallbackToBalanceAvailable() {
            Account account = buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID);
            account.setLastBalanceReal(null);
            account.setLastBalanceAvailable(BigDecimal.valueOf(800.0));
            stubAccountLookup(SOURCE_ACCOUNT_ID, account);

            Double balance = transactionService.getAccountBalance(SOURCE_ACCOUNT_ID, TENANT_ID);

            assertEquals(800.0, balance);
        }

        @Test
        @DisplayName("should return 0.0 when both balances are null")
        void returnZeroWhenBothNull() {
            Account account = buildAccount(SOURCE_ACCOUNT_ID, TENANT_ID);
            account.setLastBalanceReal(null);
            account.setLastBalanceAvailable(null);
            stubAccountLookup(SOURCE_ACCOUNT_ID, account);

            Double balance = transactionService.getAccountBalance(SOURCE_ACCOUNT_ID, TENANT_ID);

            assertEquals(0.0, balance);
        }

        @Test
        @DisplayName("should throw when account not found")
        void throwWhenAccountNotFound() {
            when(accountsRepository.findById(SOURCE_ACCOUNT_ID)).thenReturn(Optional.empty());

                assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.getAccountBalance(SOURCE_ACCOUNT_ID, TENANT_ID));
        }

        @Test
        @DisplayName("should throw when account belongs to different tenant [BR-004]")
        void throwWhenAccountOtherTenant() {
            Account account = buildAccount(SOURCE_ACCOUNT_ID, OTHER_TENANT_ID);
            stubAccountLookup(SOURCE_ACCOUNT_ID, account);

                assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.getAccountBalance(SOURCE_ACCOUNT_ID, TENANT_ID));
        }

        @Test
        @DisplayName("should reject null accountId")
        void rejectNullAccountId() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.getAccountBalance(null, TENANT_ID));
        }

        @Test
        @DisplayName("should reject null tenantId")
        void rejectNullTenantId() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.getAccountBalance(SOURCE_ACCOUNT_ID, null));
        }
    }

    // =========================================================================
    // getTenantBalance
    // =========================================================================
    @Nested
    @DisplayName("getTenantBalance")
    class GetTenantBalance {

        @Test
        @DisplayName("should aggregate balances of all tenant accounts")
        void aggregateBalance() {
            Account acc1 = buildAccount(10L, TENANT_ID);
            acc1.setLastBalanceReal(BigDecimal.valueOf(1000.0));
            Account acc2 = buildAccount(11L, TENANT_ID);
            acc2.setLastBalanceReal(BigDecimal.valueOf(2000.0));

            when(accountsRepository.findByTenantId(TENANT_ID)).thenReturn(List.of(acc1, acc2));

            Double balance = transactionService.getTenantBalance(TENANT_ID);

            assertEquals(3000.0, balance);
        }

        @Test
        @DisplayName("should use lastBalanceAvailable when real is null")
        void mixedBalances() {
            Account acc1 = buildAccount(10L, TENANT_ID);
            acc1.setLastBalanceReal(null);
            acc1.setLastBalanceAvailable(BigDecimal.valueOf(500.0));
            Account acc2 = buildAccount(11L, TENANT_ID);
            acc2.setLastBalanceReal(BigDecimal.valueOf(1500.0));

            when(accountsRepository.findByTenantId(TENANT_ID)).thenReturn(List.of(acc1, acc2));

            Double balance = transactionService.getTenantBalance(TENANT_ID);

            assertEquals(2000.0, balance);
        }

        @Test
        @DisplayName("should return 0.0 for accounts with no balances")
        void zeroBalancesAccounts() {
            Account acc = buildAccount(10L, TENANT_ID);
            acc.setLastBalanceReal(null);
            acc.setLastBalanceAvailable(null);

            when(accountsRepository.findByTenantId(TENANT_ID)).thenReturn(List.of(acc));

            Double balance = transactionService.getTenantBalance(TENANT_ID);

            assertEquals(0.0, balance);
        }

        @Test
        @DisplayName("should throw when no accounts found for tenant")
        void throwWhenNoAccounts() {
            when(accountsRepository.findByTenantId(TENANT_ID)).thenReturn(Collections.emptyList());

                assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.getTenantBalance(TENANT_ID));
        }

        @Test
        @DisplayName("should throw when tenantId is null")
        void throwWhenNullTenantId() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.getTenantBalance(null));
        }
    }

    // =========================================================================
    // getTransactionsByCategory (FR-005, BR-008)
    // =========================================================================
    @Nested
    @DisplayName("getTransactionsByCategory [FR-005, BR-008]")
    class GetTransactionsByCategory {

        private final Long CATEGORY_ID = 5L;

        @Test
        @DisplayName("should return transactions for tenant and category")
        void getByCategorySuccess() {
            Transaction tx = buildTransaction(TRANSACTION_ID, TENANT_ID);
            tx.setCategory(buildCategory(CATEGORY_ID));

            when(transactionRepository.findAllByTenantIdAndCategory_IdOrderByBookingDateDescIdDesc(TENANT_ID, CATEGORY_ID))
                    .thenReturn(List.of(tx));

            List<TransactionDTO> result = transactionService.getTransactionsByCategory(CATEGORY_ID, TENANT_ID);

            assertEquals(1, result.size());
            assertEquals(CATEGORY_ID, result.get(0).getCategoryId());
        }

        @Test
        @DisplayName("should return empty list when no transactions for category")
        void returnEmptyForNoTransactions() {
            when(transactionRepository.findAllByTenantIdAndCategory_IdOrderByBookingDateDescIdDesc(TENANT_ID, CATEGORY_ID))
                    .thenReturn(Collections.emptyList());

            List<TransactionDTO> result = transactionService.getTransactionsByCategory(CATEGORY_ID, TENANT_ID);
            assertTrue(result.isEmpty());
        }

        @Test
        @DisplayName("should reject null categoryId")
        void rejectNullCategoryId() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.getTransactionsByCategory(null, TENANT_ID));
        }

        @Test
        @DisplayName("should reject null tenantId [BR-004]")
        void rejectNullTenantId() {
                assertThrows(TransactionValidationException.class,
                    () -> transactionService.getTransactionsByCategory(CATEGORY_ID, null));
        }
    }

    // =========================================================================
    // Cross-cutting: Multi-tenant isolation (BR-004, BR-007, FR-009)
    // =========================================================================
    @Nested
    @DisplayName("Multi-tenant isolation [BR-004, BR-007, FR-009]")
    class MultiTenantIsolation {

        @Test
        @DisplayName("all read operations use tenant-scoped queries")
        void readOperationsAreTenantScoped() {
            // getTransactionById uses findByIdAndTenantId
            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.of(buildTransaction(TRANSACTION_ID, TENANT_ID)));
            transactionService.getTransactionById(TRANSACTION_ID, TENANT_ID);
            verify(transactionRepository).findByIdAndTenantId(TRANSACTION_ID, TENANT_ID);

            // getTransactionsByTenant uses findAllByTenantIdOrderByBookingDateDescIdDesc
            when(transactionRepository.findAllByTenantIdOrderByBookingDateDescIdDesc(TENANT_ID))
                    .thenReturn(Collections.emptyList());
            transactionService.getTransactionsByTenant(TENANT_ID);
            verify(transactionRepository).findAllByTenantIdOrderByBookingDateDescIdDesc(TENANT_ID);
        }

        @Test
        @DisplayName("create enforces tenantId on the persisted entity")
        void createEnforcesTenant() {
            TransactionDTO dto = buildValidDto();

            stubBothAccounts();
            stubCategoryLookup(CATEGORY_ID);
            stubMerchantLookup(MERCHANT_ID);
            stubStatusLookup(STATUS_ID);
            when(transactionRepository.existsByTenantIdAndExternalTxId(TENANT_ID, "EXT-001")).thenReturn(false);
            stubTransactionSaves();

            transactionService.createTransaction(dto, TENANT_ID);

            ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
            verify(transactionRepository, times(3)).save(captor.capture());
            assertTrue(captor.getAllValues().stream().allMatch(transaction -> TENANT_ID.equals(transaction.getTenantId())));
        }

        @Test
        @DisplayName("delete uses tenant-scoped lookup before deleting")
        void deleteTenantScoped() {
            when(transactionRepository.findByIdAndTenantId(TRANSACTION_ID, TENANT_ID))
                    .thenReturn(Optional.empty());

                assertThrows(TransactionNotFoundException.class,
                    () -> transactionService.deleteTransaction(TRANSACTION_ID, TENANT_ID));
            verify(transactionRepository, never()).deleteById(anyLong());
        }
    }
}
