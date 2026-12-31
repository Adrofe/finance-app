package es.triana.company.investments.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import es.triana.company.investments.client.BankingApiClient;
import es.triana.company.investments.client.BankingApiClient.Tax;
import es.triana.company.investments.model.api.DividendDTO;
import es.triana.company.investments.model.api.DividendLinkRequest;
import es.triana.company.investments.model.api.DividendRequest;
import es.triana.company.investments.model.db.Dividend;
import es.triana.company.investments.model.db.InvestmentInstrument;
import es.triana.company.investments.repository.DividendRepository;
import es.triana.company.investments.repository.InvestmentInstrumentRepository;
import es.triana.company.investments.service.exception.InvestmentValidationException;

/**
 * Dividends and their income transactions in banking. Every change to a dividend is copied to its
 * transaction, and if banking fails the dividend is left as it was.
 */
@Service
public class DividendService {

    /** Spanish withholding on dividends. */
    static final BigDecimal DEFAULT_WITHHOLDING_RATE = new BigDecimal("0.19");

    private static final Logger LOG = LoggerFactory.getLogger(DividendService.class);
    private static final String DIVIDEND_CATEGORY = "INC.DIV";
    private static final String INCOME_TYPE = "INCOME";
    private static final String DIVIDEND_TAX_TYPE = "DIVIDEND_WITHHOLDING";

    private final DividendRepository dividendRepository;
    private final InvestmentInstrumentRepository instrumentRepository;
    private final EurConversionService eurConversionService;
    private final BankingApiClient banking;

    public DividendService(
            DividendRepository dividendRepository,
            InvestmentInstrumentRepository instrumentRepository,
            EurConversionService eurConversionService,
            BankingApiClient banking) {
        this.dividendRepository = dividendRepository;
        this.instrumentRepository = instrumentRepository;
        this.eurConversionService = eurConversionService;
        this.banking = banking;
    }

    @Transactional(readOnly = true)
    public List<DividendDTO> getByTenant(Long tenantId) {
        List<Dividend> dividends = dividendRepository.findByTenantIdOrderByPaymentDateDescIdDesc(tenantId);
        Map<Long, InvestmentInstrument> instruments = instrumentRepository
                .findAllById(dividends.stream().map(Dividend::getInstrumentId).distinct().toList()).stream()
                .collect(Collectors.toMap(InvestmentInstrument::getId, Function.identity()));
        return dividends.stream()
                .map(dividend -> toDto(dividend, instruments.get(dividend.getInstrumentId())))
                .toList();
    }

    public DividendDTO create(DividendRequest request, Long tenantId, String token) {
        InvestmentInstrument instrument = findInstrument(request.instrumentId());
        Dividend dividend = Dividend.builder().tenantId(tenantId).createdAt(LocalDateTime.now()).build();
        apply(request, dividend, token);

        dividend.setTransactionId(createTransaction(dividend, instrument, token));
        try {
            return toDto(dividendRepository.saveAndFlush(dividend), instrument);
        } catch (RuntimeException failure) {
            undo(() -> banking.deleteTransaction(token, dividend.getTransactionId()), dividend.getTransactionId());
            throw failure;
        }
    }

    /** Records as a dividend an income that is already in banking, without changing its amount. */
    @Transactional
    public DividendDTO link(DividendLinkRequest request, Long tenantId, String token) {
        InvestmentInstrument instrument = findInstrument(request.instrumentId());
        if (dividendRepository.existsByTenantIdAndTransactionId(tenantId, request.transactionId())) {
            throw new InvestmentValidationException("The transaction is already linked to a dividend");
        }
        Map<String, Object> transaction = banking.findTransaction(token, request.transactionId())
                .orElseThrow(() -> new InvestmentValidationException("The transaction does not exist in banking"));
        BigDecimal net = money(BankingApiClient.toDecimal(transaction.get("amount")));
        if (net.signum() <= 0 || transaction.get("linkedTransactionId") != null || transaction.get("destinationAccountId") != null) {
            throw new InvestmentValidationException("Only an income can be linked to a dividend");
        }
        BigDecimal withholding = request.withholdingAmount() != null
                ? request.withholdingAmount()
                : banking.findTax(token, request.transactionId()).map(Tax::taxAmount)
                        .filter(tax -> tax.signum() > 0)
                        .orElseGet(() -> defaultWithholdingOfNet(net));

        LocalDateTime now = LocalDateTime.now();
        Dividend dividend = Dividend.builder()
                .tenantId(tenantId)
                .instrumentId(instrument.getId())
                .accountId(BankingApiClient.toLong(transaction.get("sourceAccountId")))
                .transactionId(request.transactionId())
                .paymentDate(dateOf(transaction))
                .currency((String) transaction.get("currency"))
                .taxPaid(true)
                .createdAt(now)
                .updatedAt(now)
                .build();
        setAmounts(dividend, net, withholding);
        dividend = dividendRepository.saveAndFlush(dividend);
        syncTax(dividend, token);
        return toDto(dividend, instrument);
    }

    @Transactional
    public DividendDTO update(Long id, DividendRequest request, Long tenantId, String token) {
        Dividend dividend = findDividend(id, tenantId);
        InvestmentInstrument previousInstrument = findInstrument(dividend.getInstrumentId());
        InvestmentInstrument instrument = findInstrument(request.instrumentId());
        apply(request, dividend, token);

        Optional<Map<String, Object>> transaction = banking.findTransaction(token, dividend.getTransactionId());
        if (transaction.isEmpty()) {
            // It was deleted from banking: saving the dividend brings it back
            Long transactionId = createTransaction(dividend, instrument, token);
            dividend.setTransactionId(transactionId);
            try {
                dividendRepository.saveAndFlush(dividend);
            } catch (RuntimeException failure) {
                undo(() -> banking.deleteTransaction(token, transactionId), transactionId);
                throw failure;
            }
            return toDto(dividend, instrument);
        }

        dividendRepository.saveAndFlush(dividend);
        updateTransaction(dividend, transaction.get(), previousInstrument, instrument, token);
        return toDto(dividend, instrument);
    }

    /** @param keepTransaction leaves the income in banking, only without its dividend */
    @Transactional
    public void delete(Long id, boolean keepTransaction, Long tenantId, String token) {
        Dividend dividend = findDividend(id, tenantId);
        dividendRepository.delete(dividend);
        dividendRepository.flush();
        if (!keepTransaction) banking.deleteTransaction(token, dividend.getTransactionId());
    }

    private void apply(DividendRequest request, Dividend dividend, String token) {
        String currency = banking.findAccountCurrency(token, request.accountId())
                .orElseThrow(() -> new InvestmentValidationException("The account does not exist in banking"));
        BigDecimal amount = request.amount();
        BigDecimal withholding = request.withholdingAmount();
        if (withholding == null) {
            withholding = request.taxPaid() ? defaultWithholdingOfNet(amount) : money(amount.multiply(DEFAULT_WITHHOLDING_RATE));
        }

        dividend.setInstrumentId(request.instrumentId());
        dividend.setAccountId(request.accountId());
        dividend.setPaymentDate(request.paymentDate());
        dividend.setCurrency(currency);
        dividend.setTaxPaid(request.taxPaid());
        dividend.setNotes(request.notes() == null || request.notes().isBlank() ? null : request.notes().trim());
        dividend.setUpdatedAt(LocalDateTime.now());
        setAmounts(dividend, request.taxPaid() ? amount : amount.subtract(withholding), withholding);
    }

    private void setAmounts(Dividend dividend, BigDecimal net, BigDecimal withholding) {
        if (net.signum() <= 0) {
            throw new InvestmentValidationException("The withholding must be lower than the dividend");
        }
        dividend.setNetAmount(money(net));
        dividend.setWithholdingAmount(money(withholding));
        dividend.setGrossAmount(money(net.add(withholding)));
        dividend.setNetAmountEur(money(eurConversionService.toEur(net, dividend.getCurrency(), dividend.getPaymentDate())));
    }

    private Long createTransaction(Dividend dividend, InvestmentInstrument instrument, String token) {
        Map<String, Object> transaction = new HashMap<>();
        copyToTransaction(dividend, transaction);
        transaction.put("description", defaultDescription(instrument));
        banking.findCategoryId(token, DIVIDEND_CATEGORY).ifPresent(id -> transaction.put("categoryId", id));
        banking.findTransactionTypeId(token, INCOME_TYPE).ifPresent(id -> transaction.put("typeId", id));

        Long transactionId = banking.createTransaction(token, transaction);
        try {
            if (dividend.getWithholdingAmount().signum() > 0) saveTax(dividend, transactionId, Optional.empty(), token);
        } catch (RuntimeException failure) {
            undo(() -> banking.deleteTransaction(token, transactionId), transactionId);
            throw failure;
        }
        return transactionId;
    }

    private void updateTransaction(Dividend dividend, Map<String, Object> current, InvestmentInstrument previousInstrument,
            InvestmentInstrument instrument, String token) {
        Map<String, Object> updated = new HashMap<>(current);
        boolean sameDate = dividend.getPaymentDate().equals(dateOf(current));
        copyToTransaction(dividend, updated);
        // The value date can be different on purpose, so it only moves together with the booking date
        if (sameDate) updated.put("valueDate", current.get("valueDate"));
        // A description written by the user or the bank is left alone
        if (defaultDescription(previousInstrument).equals(current.get("description"))) {
            updated.put("description", defaultDescription(instrument));
        }

        banking.updateTransaction(token, dividend.getTransactionId(), updated);
        try {
            syncTax(dividend, token);
        } catch (RuntimeException failure) {
            undo(() -> banking.updateTransaction(token, dividend.getTransactionId(), current), dividend.getTransactionId());
            throw failure;
        }
    }

    private void copyToTransaction(Dividend dividend, Map<String, Object> transaction) {
        String date = dividend.getPaymentDate().atStartOfDay().toString();
        transaction.put("sourceAccountId", dividend.getAccountId());
        transaction.put("bookingDate", date);
        transaction.put("valueDate", date);
        transaction.put("amount", dividend.getNetAmount());
        transaction.put("currency", dividend.getCurrency());
    }

    private void syncTax(Dividend dividend, String token) {
        Optional<Tax> current = banking.findTax(token, dividend.getTransactionId());
        if (dividend.getWithholdingAmount().signum() == 0) {
            if (current.isPresent()) banking.deleteTax(token, dividend.getTransactionId());
            return;
        }
        boolean upToDate = current.isPresent()
                && current.get().grossAmount().compareTo(dividend.getGrossAmount()) == 0
                && current.get().taxAmount().compareTo(dividend.getWithholdingAmount()) == 0;
        if (!upToDate) saveTax(dividend, dividend.getTransactionId(), current, token);
    }

    private void saveTax(Dividend dividend, Long transactionId, Optional<Tax> current, String token) {
        Long taxTypeId = current.map(Tax::taxTypeId)
                .or(() -> banking.findTaxTypeId(token, DIVIDEND_TAX_TYPE))
                .orElseThrow(() -> new InvestmentValidationException("Banking has no tax type " + DIVIDEND_TAX_TYPE));
        banking.saveTax(token, transactionId, new Tax(
                dividend.getGrossAmount(), dividend.getWithholdingAmount(), taxTypeId, current.map(Tax::notes).orElse(null)));
    }

    private void undo(Runnable action, Long transactionId) {
        try {
            action.run();
        } catch (RuntimeException failure) {
            LOG.error("Could not undo the change in banking transaction {}", transactionId, failure);
        }
    }

    private Dividend findDividend(Long id, Long tenantId) {
        return dividendRepository.findByIdAndTenantId(id, tenantId)
                .orElseThrow(() -> new InvestmentValidationException("Dividend " + id + " not found"));
    }

    private InvestmentInstrument findInstrument(Long id) {
        return instrumentRepository.findById(id)
                .orElseThrow(() -> new InvestmentValidationException("Unknown instrumentId: " + id));
    }

    private static LocalDate dateOf(Map<String, Object> transaction) {
        return LocalDate.parse(Objects.toString(transaction.get("bookingDate")).substring(0, 10));
    }

    /** Tax that was taken off to leave {@code net}. */
    private static BigDecimal defaultWithholdingOfNet(BigDecimal net) {
        return net.multiply(DEFAULT_WITHHOLDING_RATE)
                .divide(BigDecimal.ONE.subtract(DEFAULT_WITHHOLDING_RATE), 2, RoundingMode.HALF_UP);
    }

    private static BigDecimal money(BigDecimal amount) {
        return amount.setScale(2, RoundingMode.HALF_UP);
    }

    private static String defaultDescription(InvestmentInstrument instrument) {
        return "Dividendo " + instrument.getSymbol();
    }

    private static DividendDTO toDto(Dividend dividend, InvestmentInstrument instrument) {
        return new DividendDTO(
                dividend.getId(),
                dividend.getInstrumentId(),
                instrument.getSymbol(),
                instrument.getName(),
                dividend.getAccountId(),
                dividend.getTransactionId(),
                dividend.getPaymentDate(),
                dividend.getGrossAmount(),
                dividend.getWithholdingAmount(),
                dividend.getNetAmount(),
                dividend.getCurrency(),
                dividend.getNetAmountEur(),
                dividend.isTaxPaid(),
                dividend.getNotes());
    }
}
