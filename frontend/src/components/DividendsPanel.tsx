import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { dispatchFinanceEvent, dispatchNavigateToTransaction, FINANCE_EVENTS } from '../events/financeEvents';
import { fetchAccounts } from '../services/accountsService';
import { CatalogService } from '../services/catalogService';
import { createDividend, deleteDividend, fetchDividends, linkDividend, updateDividend } from '../services/dividendsService';
import { fetchInstruments } from '../services/investmentCatalogService';
import { fetchInvestmentPositions } from '../services/investmentOperationsService';
import { updateTransaction } from '../services/transactionsService';
import { isAccountActive, type Account } from '../types/account';
import type { Transaction } from '../types/banking';
import type { Dividend, InvestmentInstrument } from '../types/investments';
import { bankingMismatch, dividendAmounts, linkableIncome, looksLikeDividend } from '../utils/dividends';
import { errorMessage } from '../utils/errors';
import { INTEREST_CATEGORY, INTEREST_TAX_TYPE, interestByAccount } from '../utils/interest';
import { DividendLinker, type InterestDraft } from './DividendLinker';
import { DividendModal } from './DividendModal';
import { Icon } from './Icon';
import { InterestSummary } from './InterestSummary';
import './dividends.css';
import './investment-operations.css';

type Props = {
  token: string;
  transactions: Transaction[];
  transactionsLoading: boolean;
  transactionsError: string;
  onUnauthorized: (message: string) => void;
};

type Catalogs = {
  instruments: InvestmentInstrument[];
  heldInstrumentIds: Set<number>;
  accounts: Account[];
  dividendCategoryId?: number;
  interestCategoryId?: number;
};

/** Tax recorded in banking for each transaction. */
const fetchTaxes = async (token: string) =>
  new Map((await CatalogService.fetchTaxReport(token)).map(item => [item.transactionId, item.taxAmount]));

const fmtMoney = (value: number, currency = 'EUR') => value.toLocaleString('es-ES', { style: 'currency', currency });

const MISMATCH_TEXT = {
  deleted: 'El ingreso ya no existe en Banking. Al guardar el dividendo se vuelve a crear.',
  changed: 'El ingreso se ha modificado en Banking y ya no coincide. Al guardar el dividendo se vuelve a ajustar.',
};

export function DividendsPanel({ token, transactions, transactionsLoading, transactionsError, onUnauthorized }: Props) {
  const [dividends, setDividends] = useState<Dividend[]>([]);
  const [recordedTaxes, setRecordedTaxes] = useState<Map<number, number>>(new Map());
  const [catalogs, setCatalogs] = useState<Catalogs | null>(null);
  const [error, setError] = useState('');
  const [year, setYear] = useState('');
  const [instrumentId, setInstrumentId] = useState('');
  const [editing, setEditing] = useState<Dividend | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Dividend | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    Promise.all([
      fetchDividends(token), fetchInstruments(token), fetchInvestmentPositions(token), fetchAccounts(token),
      CatalogService.fetchCategories(token), fetchTaxes(token),
    ])
      .then(([loadedDividends, instruments, positions, accounts, categories, taxes]) => {
        if (!current) return;
        setDividends(loadedDividends);
        setRecordedTaxes(taxes);
        setCatalogs({
          instruments: [...instruments].sort((left, right) => left.name.localeCompare(right.name)),
          heldInstrumentIds: new Set(positions.filter(item => (item.quantity ?? 0) > 0).map(item => item.instrumentId)),
          accounts,
          dividendCategoryId: categories.find(item => item.code === 'INC.DIV')?.id,
          interestCategoryId: categories.find(item => item.code === INTEREST_CATEGORY)?.id,
        });
      })
      .catch((err: unknown) => {
        if (!current) return;
        if (axios.isAxiosError(err) && err.response?.status === 401) onUnauthorized('Sesión expirada');
        else setError(errorMessage(err, 'No se pudieron cargar los dividendos.'));
      });
    return () => { current = false; };
  }, [token, onUnauthorized]);

  /** Every change also moves money in banking, so both sides are refreshed. */
  const refresh = useCallback(async () => {
    dispatchFinanceEvent(FINANCE_EVENTS.TRANSACTIONS_UPDATED);
    dispatchFinanceEvent(FINANCE_EVENTS.INVESTMENTS_UPDATED);
    try {
      const [loadedDividends, taxes] = await Promise.all([fetchDividends(token), fetchTaxes(token)]);
      setDividends(loadedDividends);
      setRecordedTaxes(taxes);
    } catch (err) {
      setError(errorMessage(err, 'El cambio se ha guardado, pero no se pudo recargar la lista.'));
    }
  }, [token]);

  const transactionsReady = !transactionsLoading && !transactionsError;
  const transactionsById = useMemo(() => new Map(transactions.map(item => [item.id, item])), [transactions]);
  const interestCategoryId = catalogs?.interestCategoryId;
  const income = useMemo(() => linkableIncome(transactions, dividends, interestCategoryId), [transactions, dividends, interestCategoryId]);
  const interest = useMemo(() => interestByAccount(transactions, interestCategoryId, recordedTaxes), [transactions, interestCategoryId, recordedTaxes]);
  const accountNames = useMemo(() => new Map((catalogs?.accounts ?? []).map(item => [item.id, item.name])), [catalogs]);
  const dividendCategoryId = catalogs?.dividendCategoryId;
  const isDividend = useCallback((item: Transaction) => looksLikeDividend(item, dividendCategoryId), [dividendCategoryId]);

  const years = useMemo(() => [...new Set(dividends.map(item => item.paymentDate.slice(0, 4)))].sort().reverse(), [dividends]);
  const payers = useMemo(() => [...new Map(dividends.map(item => [item.instrumentId, item.instrumentSymbol]))]
    .sort((left, right) => left[1].localeCompare(right[1])), [dividends]);

  const visible = dividends.filter(item => (!year || item.paymentDate.startsWith(year)) && (!instrumentId || String(item.instrumentId) === instrumentId));
  const totals = visible.reduce((sum, item) => {
    // Gross and tax follow the exchange rate of the net amount
    const rate = item.netAmountEur / item.netAmount;
    return { net: sum.net + item.netAmountEur, tax: sum.tax + item.withholdingAmount * rate };
  }, { net: 0, tax: 0 });

  /** The category goes last: it takes the income off the list, so until then it can be tried again. */
  const markOneAsInterest = async ({ transaction, withholding }: InterestDraft, taxTypeId: number | undefined) => {
    const id = transaction.id!;
    const recorded = await CatalogService.getTransactionTax(token, id);
    if (withholding > 0) {
      if (taxTypeId == null) throw new Error(`Banking has no tax type ${INTEREST_TAX_TYPE}`);
      await CatalogService.saveTransactionTax(token, id, {
        grossAmount: dividendAmounts(transaction.amount ?? 0, true, withholding).gross,
        taxAmount: withholding,
        taxTypeId,
        notes: recorded?.notes,
      });
    } else if (recorded) {
      await CatalogService.deleteTransactionTax(token, id);
    }
    await updateTransaction(token, id, { ...transaction, categoryId: interestCategoryId });
  };

  /** One at a time, because each one updates the balance of its account. */
  const markAsInterest = async (drafts: InterestDraft[], onProgress?: (done: number) => void) => {
    const taxTypeId = (await CatalogService.fetchTaxTypes(token)).find(item => item.code === INTEREST_TAX_TYPE)?.id;
    const failures = new Map<number, unknown>();
    for (const [index, draft] of drafts.entries()) {
      try {
        await markOneAsInterest(draft, taxTypeId);
      } catch (err) {
        failures.set(draft.transaction.id!, err);
      }
      onProgress?.(index + 1);
    }
    if (failures.size < drafts.length) await refresh();
    return failures;
  };

  // Dividends saved as already taxed but without the tax, unless their income was edited in banking
  const withoutTax = visible.filter(item => item.taxPaid && item.withholdingAmount === 0
    && !bankingMismatch(item, transactionsById.get(item.transactionId)));

  const calculateTax = async (items: Dividend[]) => {
    setBusy(true);
    setError('');
    try {
      for (const item of items) {
        await updateDividend(token, item.id, {
          instrumentId: item.instrumentId,
          accountId: item.accountId,
          paymentDate: item.paymentDate,
          amount: item.netAmount,
          taxPaid: true,
          notes: item.notes ?? undefined,
        });
      }
    } catch (err) {
      setError(errorMessage(err, 'No se pudo calcular la retención.'));
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const remove = async (keepTransaction: boolean) => {
    if (!deleting) return;
    setBusy(true);
    setDeleteError('');
    try {
      await deleteDividend(token, deleting.id, keepTransaction);
      setDeleting(null);
      await refresh();
    } catch (err) {
      setDeleteError(errorMessage(err, 'No se pudo eliminar el dividendo.'));
    } finally {
      setBusy(false);
    }
  };

  if (!catalogs) return error ? <p className="state error" role="alert">{error}</p> : <p className="state">Cargando dividendos…</p>;

  return (
    <div className="iot-wrapper">
      <div className="iot-summary-bar">
        <div className="iot-summary-stats">
          <div className="iot-stat iot-stat--sell"><span className="iot-stat-label">Neto cobrado</span><span className="iot-stat-value">{fmtMoney(totals.net)}</span></div>
          <div className="iot-stat"><span className="iot-stat-label">Retenciones</span><span className="iot-stat-value">{fmtMoney(totals.tax)}</span></div>
          <div className="iot-stat"><span className="iot-stat-label">Bruto</span><span className="iot-stat-value">{fmtMoney(totals.net + totals.tax)}</span></div>
          <div className="iot-stat"><span className="iot-stat-label">Cobros</span><span className="iot-stat-value">{visible.length}</span></div>
        </div>
        <button className="iot-btn-add" type="button" onClick={() => setEditing('new')}>+ Nuevo dividendo</button>
      </div>

      {error && <p className="state error" role="alert">{error}</p>}

      {transactionsError && <p className="state error" role="alert">No se pudieron cargar los ingresos de Banking.</p>}
      {/* Stays mounted while the transactions are refreshed after each link */}
      {(transactionsReady || transactions.length > 0) && (
        <DividendLinker
          income={income}
          isDividend={isDividend}
          instruments={catalogs.instruments}
          accountNames={accountNames}
          recordedTaxes={recordedTaxes}
          onLink={async draft => { await linkDividend(token, draft); await refresh(); }}
          onInterest={interestCategoryId != null ? markAsInterest : undefined}
        />
      )}

      <div className="iot-filters">
        <div className="iot-filter-group">
          <label className="iot-filter-label" htmlFor="div-year">Año</label>
          <select id="div-year" className="iot-input" value={year} onChange={event => setYear(event.target.value)}>
            <option value="">Todos</option>
            {years.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <div className="iot-filter-group">
          <label className="iot-filter-label" htmlFor="div-payer">Instrumento</label>
          <select id="div-payer" className="iot-input" value={instrumentId} onChange={event => setInstrumentId(event.target.value)}>
            <option value="">Todos</option>
            {payers.map(([id, symbol]) => <option key={id} value={id}>{symbol}</option>)}
          </select>
        </div>
        {withoutTax.length > 1 && (
          <button className="btn secondary div-tax-all" type="button" disabled={busy} onClick={() => void calculateTax(withoutTax)}>
            {busy ? 'Calculando…' : `Calcular el 19 % en ${withoutTax.length} sin retención`}
          </button>
        )}
      </div>

      <div className="iot-container">
        <table className="iot-table" aria-label="Dividendos">
          <thead>
            <tr>
              <th className="iot-th">Fecha</th>
              <th className="iot-th">Instrumento</th>
              <th className="iot-th">Cuenta</th>
              <th className="iot-th iot-th--right">Bruto</th>
              <th className="iot-th iot-th--right">Retención</th>
              <th className="iot-th iot-th--right">Neto</th>
              <th className="iot-th">Notas</th>
              <th className="iot-th iot-th--actions">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr><td className="iot-empty-row" colSpan={8}>{dividends.length === 0 ? 'Todavía no hay dividendos registrados.' : 'Ningún dividendo coincide con los filtros.'}</td></tr>
            )}
            {visible.map(item => {
              const mismatch = transactionsReady ? bankingMismatch(item, transactionsById.get(item.transactionId)) : null;
              return (
                <tr key={item.id} className="iot-row">
                  <td className="iot-td">{new Date(`${item.paymentDate}T00:00`).toLocaleDateString('es-ES')}</td>
                  <td className="iot-td">
                    <div className="iot-investment-cell">
                      <span className="iot-investment-name">{item.instrumentSymbol}</span>
                      <span className="iot-investment-meta">{item.instrumentName}</span>
                    </div>
                  </td>
                  <td className="iot-td">{accountNames.get(item.accountId) ?? '—'}</td>
                  <td className="iot-td iot-td--right">{fmtMoney(item.grossAmount, item.currency)}</td>
                  <td className="iot-td iot-td--right">
                    {withoutTax.includes(item) ? (
                      <button className="iot-bank-link" type="button" disabled={busy} aria-label={`Calcular retención de ${item.instrumentSymbol}`} onClick={() => void calculateTax([item])}>Calcular 19 %</button>
                    ) : item.withholdingAmount > 0 ? fmtMoney(item.withholdingAmount, item.currency) : '—'}
                  </td>
                  <td className="iot-td iot-td--right">
                    <div className="iot-total-cell">
                      <strong>{fmtMoney(item.netAmount, item.currency)}</strong>
                      {item.currency !== 'EUR' && <span>{fmtMoney(item.netAmountEur)}</span>}
                    </div>
                  </td>
                  <td className="iot-td">
                    <div className="iot-notes">
                      {item.notes}
                      {mismatch !== 'deleted' && (
                        <button className="iot-bank-link" type="button" onClick={() => dispatchNavigateToTransaction(item.transactionId)}>
                          <Icon name="bank" /> Ver ingreso
                        </button>
                      )}
                      {mismatch && <span className="div-mismatch"><Icon name="alert" /> {MISMATCH_TEXT[mismatch]}</span>}
                    </div>
                  </td>
                  <td className="iot-td">
                    <div className="iot-actions">
                      <button className="iot-btn-icon" type="button" title="Editar dividendo" aria-label={`Editar dividendo de ${item.instrumentSymbol}`} onClick={() => setEditing(item)}><Icon name="edit" /></button>
                      <button className="iot-btn-icon danger" type="button" title="Eliminar dividendo" aria-label={`Eliminar dividendo de ${item.instrumentSymbol}`} onClick={() => { setDeleteError(''); setDeleting(item); }}><Icon name="trash" /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {interestCategoryId != null && <InterestSummary interest={interest} accountNames={accountNames} />}

      {editing && (
        <DividendModal
          dividend={editing === 'new' ? undefined : editing}
          instruments={catalogs.instruments}
          heldInstrumentIds={catalogs.heldInstrumentIds}
          accounts={catalogs.accounts.filter(item => isAccountActive(item) || (editing !== 'new' && item.id === editing.accountId))}
          onClose={() => setEditing(null)}
          onSave={async draft => {
            if (editing === 'new') await createDividend(token, draft);
            else await updateDividend(token, editing.id, draft);
            setEditing(null);
            await refresh();
          }}
        />
      )}

      {deleting && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Eliminar dividendo">
          <div className="modal iot-confirm-modal">
            <div className="modal-header"><h4>Eliminar dividendo</h4></div>
            <div className="modal-body iot-confirm-body">
              <p>
                Dividendo de <strong>{deleting.instrumentSymbol}</strong> por {fmtMoney(deleting.netAmount, deleting.currency)}.
                Puedes eliminar también su ingreso en Banking, o quitar solo el dividendo y conservar el ingreso.
              </p>
              {deleteError && <p className="modal-error" role="alert">{deleteError}</p>}
              <div className="modal-actions div-delete-actions">
                <button className="btn secondary" type="button" disabled={busy} onClick={() => setDeleting(null)}>Cancelar</button>
                <button className="btn secondary" type="button" disabled={busy} onClick={() => void remove(true)}>Conservar el ingreso</button>
                <button className="btn danger" type="button" disabled={busy} onClick={() => void remove(false)}>Eliminar ambos</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
