package es.triana.company.investments.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Captor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;

import es.triana.company.investments.client.BankingApiClient;
import es.triana.company.investments.client.BankingApiClient.Tax;
import es.triana.company.investments.model.api.DividendDTO;
import es.triana.company.investments.model.api.DividendLinkRequest;
import es.triana.company.investments.model.api.DividendRequest;
import es.triana.company.investments.model.db.Dividend;
import es.triana.company.investments.model.db.InvestmentInstrument;
import es.triana.company.investments.repository.DividendRepository;
import es.triana.company.investments.repository.InvestmentInstrumentRepository;
import es.triana.company.investments.service.exception.BankingApiException;
import es.triana.company.investments.service.exception.InvestmentValidationException;

@ExtendWith(MockitoExtension.class)
class DividendServiceTest {

    private static final Long TENANT = 1L;
    private static final String TOKEN = "token";
    private static final Long TRANSACTION = 500L;
    private static final LocalDate DATE = LocalDate.of(2026, 3, 10);

    @Mock private DividendRepository dividends;
    @Mock private InvestmentInstrumentRepository instruments;
    @Mock private EurConversionService eurConversion;
    @Mock private BankingApiClient banking;
    @Captor private ArgumentCaptor<Map<String, Object>> transaction;
    @InjectMocks private DividendService service;

    @BeforeEach
    void setUp() {
        lenient().when(instruments.findById(7L)).thenReturn(Optional.of(instrument(7L, "ITX")));
        lenient().when(instruments.findById(8L)).thenReturn(Optional.of(instrument(8L, "SAN")));
        lenient().when(eurConversion.toEur(any(), anyString(), any())).thenAnswer(call -> call.getArgument(0));
        lenient().when(dividends.saveAndFlush(any())).thenAnswer(call -> call.getArgument(0));
        lenient().when(banking.findAccountCurrency(TOKEN, 3L)).thenReturn(Optional.of("EUR"));
        lenient().when(banking.findCategoryId(TOKEN, "INC.DIV")).thenReturn(Optional.of(40L));
        lenient().when(banking.findTransactionTypeId(TOKEN, "INCOME")).thenReturn(Optional.of(2L));
        lenient().when(banking.findTaxTypeId(TOKEN, "DIVIDEND_WITHHOLDING")).thenReturn(Optional.of(1L));
        lenient().when(banking.createTransaction(eq(TOKEN), any())).thenReturn(TRANSACTION);
    }

    @Test
    void takesOffTheDefaultTaxRoundedToCentsWhenItIsNotPaid() {
        DividendDTO created = service.create(request("12.35", false, null), TENANT, TOKEN);

        assertAmounts(created, "12.35", "2.35", "10.00");
        verify(banking).createTransaction(eq(TOKEN), transaction.capture());
        assertThat(transaction.getValue())
                .containsEntry("sourceAccountId", 3L)
                .containsEntry("amount", new BigDecimal("10.00"))
                .containsEntry("bookingDate", "2026-03-10T00:00")
                .containsEntry("description", "Dividendo ITX")
                .containsEntry("categoryId", 40L)
                .containsEntry("typeId", 2L);
        verify(banking).saveTax(TOKEN, TRANSACTION, new Tax(new BigDecimal("12.35"), new BigDecimal("2.35"), 1L, null));
        assertThat(created.transactionId()).isEqualTo(TRANSACTION);
    }

    @Test
    void keepsTheAmountAsReceivedWhenTheTaxIsPaid() {
        assertAmounts(service.create(request("81", true, "0"), TENANT, TOKEN), "81.00", "0.00", "81.00");
        verify(banking, never()).saveTax(any(), any(), any());

        assertAmounts(service.create(request("10", true, null), TENANT, TOKEN), "12.35", "2.35", "10.00");
        verify(banking).saveTax(TOKEN, TRANSACTION, new Tax(new BigDecimal("12.35"), new BigDecimal("2.35"), 1L, null));
    }

    @Test
    void acceptsAnotherWithholdingButNotOneThatLeavesNothing() {
        assertAmounts(service.create(request("100", false, "15"), TENANT, TOKEN), "100.00", "15.00", "85.00");
        assertThatThrownBy(() -> service.create(request("100", false, "100"), TENANT, TOKEN))
                .isInstanceOf(InvestmentValidationException.class);
    }

    @Test
    void removesTheTransactionWhenTheDividendCannotBeCompleted() {
        when(dividends.saveAndFlush(any())).thenThrow(new DataIntegrityViolationException("failed"));
        assertThatThrownBy(() -> service.create(request("100", true, null), TENANT, TOKEN))
                .isInstanceOf(DataIntegrityViolationException.class);
        verify(banking).deleteTransaction(TOKEN, TRANSACTION);
    }

    @Test
    void linksAnExistingIncomeWithItsRecordedTaxAndWithoutChangingIt() {
        when(banking.findTransaction(TOKEN, TRANSACTION)).thenReturn(Optional.of(bankTransaction("Abono Inditex")));
        when(banking.findTax(TOKEN, TRANSACTION)).thenReturn(Optional.of(tax("100", "19")));

        DividendDTO linked = service.link(new DividendLinkRequest(TRANSACTION, 7L, null), TENANT, TOKEN);

        assertAmounts(linked, "100.00", "19.00", "81.00");
        assertThat(linked.paymentDate()).isEqualTo(DATE);
        assertThat(linked.accountId()).isEqualTo(3L);
        assertThat(linked.taxPaid()).isTrue();
        verify(banking, never()).updateTransaction(any(), any(), any());
        verify(banking, never()).saveTax(any(), any(), any());
    }

    @Test
    void recordsTheDefaultTaxWhenLinkingAnIncomeWithoutIt() {
        when(banking.findTransaction(TOKEN, TRANSACTION)).thenReturn(Optional.of(bankTransaction("Abono Inditex")));
        when(banking.findTax(TOKEN, TRANSACTION)).thenReturn(Optional.empty());

        assertAmounts(service.link(new DividendLinkRequest(TRANSACTION, 7L, null), TENANT, TOKEN), "100.00", "19.00", "81.00");
        verify(banking).saveTax(TOKEN, TRANSACTION, new Tax(new BigDecimal("100.00"), new BigDecimal("19.00"), 1L, null));
    }

    @Test
    void refusesToLinkTwiceOrAnythingThatIsNotAnIncome() {
        DividendLinkRequest request = new DividendLinkRequest(TRANSACTION, 7L, null);
        Map<String, Object> expense = bankTransaction("Compra");
        expense.put("amount", -81.0);
        Map<String, Object> transfer = bankTransaction("Traspaso");
        transfer.put("linkedTransactionId", 501);
        when(banking.findTransaction(TOKEN, TRANSACTION)).thenReturn(Optional.of(expense), Optional.of(transfer));
        assertThatThrownBy(() -> service.link(request, TENANT, TOKEN)).isInstanceOf(InvestmentValidationException.class);
        assertThatThrownBy(() -> service.link(request, TENANT, TOKEN)).isInstanceOf(InvestmentValidationException.class);

        when(dividends.existsByTenantIdAndTransactionId(TENANT, TRANSACTION)).thenReturn(true);
        assertThatThrownBy(() -> service.link(request, TENANT, TOKEN)).hasMessageContaining("already linked");
        verify(dividends, never()).saveAndFlush(any());
    }

    @Test
    void copiesChangesToTheTransactionAndRespectsItsOtherFields() {
        when(dividends.findByIdAndTenantId(9L, TENANT)).thenReturn(Optional.of(stored()));
        when(banking.findTransaction(TOKEN, TRANSACTION)).thenReturn(Optional.of(bankTransaction("Dividendo ITX")));
        when(banking.findTax(TOKEN, TRANSACTION)).thenReturn(Optional.of(tax("100", "19")));

        DividendRequest changes = new DividendRequest(8L, 3L, DATE, new BigDecimal("200"), false, null, null);
        assertAmounts(service.update(9L, changes, TENANT, TOKEN), "200.00", "38.00", "162.00");

        verify(banking).updateTransaction(eq(TOKEN), eq(TRANSACTION), transaction.capture());
        assertThat(transaction.getValue())
                .containsEntry("amount", new BigDecimal("162.00"))
                .containsEntry("description", "Dividendo SAN")
                .containsEntry("valueDate", "2026-03-12T00:00:00")
                .containsEntry("tagIds", List.of(4))
                .containsEntry("externalId", "bank-1");
        verify(banking).saveTax(TOKEN, TRANSACTION, new Tax(new BigDecimal("200.00"), new BigDecimal("38.00"), 1L, "note"));
    }

    @Test
    void keepsADescriptionWrittenByTheUserAndRemovesTheTaxThatNoLongerApplies() {
        when(dividends.findByIdAndTenantId(9L, TENANT)).thenReturn(Optional.of(stored()));
        when(banking.findTransaction(TOKEN, TRANSACTION)).thenReturn(Optional.of(bankTransaction("Abono Inditex")));
        when(banking.findTax(TOKEN, TRANSACTION)).thenReturn(Optional.of(tax("100", "19")));

        service.update(9L, new DividendRequest(8L, 3L, DATE, new BigDecimal("81"), true, BigDecimal.ZERO, null), TENANT, TOKEN);

        verify(banking).updateTransaction(eq(TOKEN), eq(TRANSACTION), transaction.capture());
        assertThat(transaction.getValue()).containsEntry("description", "Abono Inditex");
        verify(banking).deleteTax(TOKEN, TRANSACTION);
    }

    @Test
    void restoresTheTransactionWhenItsTaxCannotBeSaved() {
        Map<String, Object> original = bankTransaction("Dividendo ITX");
        when(dividends.findByIdAndTenantId(9L, TENANT)).thenReturn(Optional.of(stored()));
        when(banking.findTransaction(TOKEN, TRANSACTION)).thenReturn(Optional.of(original));
        when(banking.findTax(TOKEN, TRANSACTION)).thenThrow(new BankingApiException("down", null));

        assertThatThrownBy(() -> service.update(9L, request("200", false, null), TENANT, TOKEN))
                .isInstanceOf(BankingApiException.class);
        verify(banking).updateTransaction(TOKEN, TRANSACTION, original);
    }

    @Test
    void createsTheTransactionAgainIfItWasDeletedInBanking() {
        when(dividends.findByIdAndTenantId(9L, TENANT)).thenReturn(Optional.of(stored()));
        when(banking.findTransaction(TOKEN, TRANSACTION)).thenReturn(Optional.empty());
        when(banking.createTransaction(eq(TOKEN), any())).thenReturn(600L);
        assertThat(service.update(9L, request("81", true, null), TENANT, TOKEN).transactionId()).isEqualTo(600L);
    }

    @Test
    void deletesTheTransactionUnlessAskedToKeepIt() {
        when(dividends.findByIdAndTenantId(9L, TENANT)).thenReturn(Optional.of(stored()));
        service.delete(9L, true, TENANT, TOKEN);
        verify(banking, never()).deleteTransaction(any(), any());
        service.delete(9L, false, TENANT, TOKEN);
        verify(banking).deleteTransaction(TOKEN, TRANSACTION);
    }

    private static DividendRequest request(String amount, boolean taxPaid, String withholding) {
        return new DividendRequest(7L, 3L, DATE, new BigDecimal(amount), taxPaid,
                withholding == null ? null : new BigDecimal(withholding), null);
    }

    private static Dividend stored() {
        return Dividend.builder().id(9L).tenantId(TENANT).instrumentId(7L).accountId(3L).transactionId(TRANSACTION)
                .paymentDate(DATE).currency("EUR").build();
    }

    private static Map<String, Object> bankTransaction(String description) {
        return new HashMap<>(Map.of("id", 500, "sourceAccountId", 3, "bookingDate", "2026-03-10T00:00:00",
                "valueDate", "2026-03-12T00:00:00", "amount", 81.0, "currency", "EUR", "description", description,
                "tagIds", List.of(4), "externalId", "bank-1"));
    }

    private static Tax tax(String gross, String amount) {
        return new Tax(new BigDecimal(gross), new BigDecimal(amount), 1L, "note");
    }

    private static InvestmentInstrument instrument(Long id, String symbol) {
        return InvestmentInstrument.builder().id(id).symbol(symbol).name(symbol).build();
    }

    private static void assertAmounts(DividendDTO dividend, String gross, String withholding, String net) {
        assertThat(dividend.grossAmount()).isEqualTo(new BigDecimal(gross));
        assertThat(dividend.withholdingAmount()).isEqualTo(new BigDecimal(withholding));
        assertThat(dividend.netAmount()).isEqualTo(new BigDecimal(net));
    }
}
