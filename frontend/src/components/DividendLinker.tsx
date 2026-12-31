import { useMemo, useState } from 'react';
import type { Transaction } from '../types/banking';
import type { DividendLinkDraft, InvestmentInstrument } from '../types/investments';
import { defaultWithholding, suggestInstrument } from '../utils/dividends';
import { errorMessage } from '../utils/errors';

export type InterestDraft = { transaction: Transaction; withholding: number };

type Props = {
  /** Income without a dividend. */
  income: Transaction[];
  isDividend: (transaction: Transaction) => boolean;
  instruments: InvestmentInstrument[];
  accountNames: Map<number, string>;
  /** Tax recorded in banking for each transaction. */
  recordedTaxes: Map<number, number>;
  onLink: (draft: DividendLinkDraft) => Promise<void>;
  /** Missing while banking has no category for interest. */
  onInterest?: OnInterest;
};

/** Resolves to the income that could not be marked, with its error. */
type OnInterest = (drafts: InterestDraft[], onProgress?: (done: number) => void) => Promise<Map<number, unknown>>;

const MAX_ROWS = 50;

/** Lists income already recorded in banking so that it can be turned into dividends. */
export function DividendLinker({ income, isDividend, instruments, accountNames, recordedTaxes, onLink, onInterest }: Props) {
  const [showAll, setShowAll] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [typedTaxes, setTypedTaxes] = useState<Record<number, string>>({});
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return income.filter(item => (showAll || isDividend(item)) && (item.description ?? '').toLowerCase().includes(query));
  }, [income, isDividend, showAll, search]);
  const shown = rows.slice(0, MAX_ROWS);
  // What the search hides keeps its mark, but is left out until it is shown again
  const chosen = shown.filter(item => selected.has(item.id!));

  const automaticTax = (item: Transaction) => recordedTaxes.get(item.id!) || defaultWithholding(item.amount ?? 0, true);
  const typedTax = (item: Transaction) => typedTaxes[item.id!] ?? String(automaticTax(item));
  const taxOf = (item: Transaction) => (typedTax(item) === '' ? automaticTax(item) : Number(typedTax(item)));

  const select = (items: Transaction[], checked: boolean) => setSelected(current => {
    const next = new Set(current);
    items.forEach(item => (checked ? next.add(item.id!) : next.delete(item.id!)));
    return next;
  });

  const markChosen = async () => {
    if (!onInterest) return;
    setProgress(0);
    setError('');
    try {
      const failures = await onInterest(chosen.map(item => ({ transaction: item, withholding: taxOf(item) })), setProgress);
      select(chosen.filter(item => !failures.has(item.id!)), false);
      if (failures.size > 0) {
        setError(`No se pudieron marcar ${failures.size} de ${chosen.length}. Siguen seleccionados para que lo intentes otra vez.`);
      }
    } catch (err) {
      setError(errorMessage(err, 'No se pudieron marcar como interés.'));
    } finally {
      setProgress(null);
    }
  };

  return (
    <section className="idb-card div-linker" aria-label="Vincular ingresos de Banking">
      <div className="div-linker-header">
        <div className="sheet-header">
          <h3>Ingresos de Banking sin vincular</h3>
          <span>Vincula cada uno a su instrumento o márcalo como interés; puedes seleccionar varios y marcarlos a la vez. El importe no cambia y la retención se anota en Banking (pon 0 si no hubo).</span>
        </div>
        <div className="div-linker-tools">
          <input className="iot-input" type="search" placeholder="Buscar por descripción" aria-label="Buscar ingresos" value={search} onChange={event => setSearch(event.target.value)} />
          <label className="div-check">
            <input type="checkbox" checked={showAll} onChange={event => setShowAll(event.target.checked)} />
            <span>Ver todos los ingresos</span>
          </label>
          {onInterest && (
            <button className="btn primary" type="button" disabled={chosen.length === 0 || progress != null} onClick={() => void markChosen()}>
              {progress != null ? `Marcando ${progress} de ${chosen.length}…` : chosen.length > 0 ? `Marcar ${chosen.length} como interés` : 'Marcar como interés'}
            </button>
          )}
        </div>
      </div>

      {error && <p className="modal-error" role="alert">{error}</p>}

      {rows.length === 0 ? (
        <p className="idb-empty">{showAll || search ? 'Ningún ingreso coincide.' : 'No quedan ingresos que parezcan dividendos. Activa «Ver todos los ingresos» si falta alguno.'}</p>
      ) : (
        <div className="iot-container">
          <table className="iot-table">
            <thead>
              <tr>
                {onInterest && (
                  <th className="iot-th div-link-check">
                    <input
                      type="checkbox"
                      aria-label="Seleccionar todos los ingresos mostrados"
                      ref={input => { if (input) input.indeterminate = chosen.length > 0 && chosen.length < shown.length; }}
                      checked={chosen.length === shown.length}
                      disabled={progress != null}
                      onChange={event => select(shown, event.target.checked)}
                    />
                  </th>
                )}
                <th className="iot-th">Fecha</th>
                <th className="iot-th">Descripción</th>
                <th className="iot-th">Cuenta</th>
                <th className="iot-th iot-th--right">Recibido</th>
                <th className="iot-th">Instrumento</th>
                <th className="iot-th">Retención</th>
                <th className="iot-th" aria-label="Acciones" />
              </tr>
            </thead>
            <tbody>
              {shown.map(item => (
                <LinkRow
                  key={item.id}
                  transaction={item}
                  instruments={instruments}
                  accountName={accountNames.get(item.sourceAccountId ?? -1) ?? '—'}
                  typedTax={typedTax(item)}
                  tax={taxOf(item)}
                  onTypeTax={value => setTypedTaxes(current => ({ ...current, [item.id!]: value }))}
                  selected={selected.has(item.id!)}
                  onSelect={checked => select([item], checked)}
                  busy={progress != null}
                  onLink={onLink}
                  onInterest={onInterest}
                />
              ))}
            </tbody>
          </table>
          {rows.length > MAX_ROWS && <p className="idb-empty">Se muestran {MAX_ROWS} de {rows.length}. Usa el buscador para encontrar el resto.</p>}
        </div>
      )}
    </section>
  );
}

type RowProps = {
  transaction: Transaction;
  instruments: InvestmentInstrument[];
  accountName: string;
  /** What the tax field shows, and the tax it stands for. */
  typedTax: string;
  tax: number;
  onTypeTax: (value: string) => void;
  selected: boolean;
  onSelect: (checked: boolean) => void;
  busy: boolean;
  onLink: Props['onLink'];
  onInterest: Props['onInterest'];
};

function LinkRow({ transaction, instruments, accountName, typedTax, tax, onTypeTax, selected, onSelect, busy, onLink, onInterest }: RowProps) {
  const suggested = useMemo(() => suggestInstrument(transaction.description, instruments), [transaction.description, instruments]);
  const [chosen, setChosen] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const instrumentId = chosen ?? (suggested ? String(suggested.id) : '');

  const markAsInterest = async () => {
    const failures = await onInterest!([{ transaction, withholding: tax }]);
    if (failures.size > 0) throw failures.get(transaction.id!);
  };

  const save = async (action: () => Promise<void>, failure: string) => {
    setSaving(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err, failure));
      setSaving(false);
    }
  };

  return (
    <tr className="iot-row">
      {onInterest && (
        <td className="iot-td div-link-check">
          <input type="checkbox" aria-label={`Seleccionar ${transaction.description}`} checked={selected} disabled={busy || saving} onChange={event => onSelect(event.target.checked)} />
        </td>
      )}
      <td className="iot-td">{new Date(transaction.bookingDate ?? '').toLocaleDateString('es-ES')}</td>
      <td className="iot-td">
        {transaction.description || '—'}
        {error && <p className="modal-error" role="alert">{error}</p>}
      </td>
      <td className="iot-td">{accountName}</td>
      <td className="iot-td iot-td--right">{(transaction.amount ?? 0).toLocaleString('es-ES', { style: 'currency', currency: transaction.currency || 'EUR' })}</td>
      <td className="iot-td">
        <select className="iot-input div-link-select" aria-label={`Instrumento de ${transaction.description}`} value={instrumentId} onChange={event => setChosen(event.target.value)}>
          <option value="">Elige un instrumento</option>
          {instruments.map(item => <option key={item.id} value={item.id}>{item.symbol} · {item.name}</option>)}
        </select>
      </td>
      <td className="iot-td">
        <input className="iot-input div-link-tax" type="number" min="0" step="0.01" placeholder="19 %" aria-label={`Retención de ${transaction.description}`} value={typedTax} disabled={busy} onChange={event => onTypeTax(event.target.value)} />
      </td>
      <td className="iot-td">
        <div className="div-link-actions">
          <button
            className="btn secondary"
            type="button"
            disabled={!instrumentId || saving || busy}
            onClick={() => void save(() => onLink({ transactionId: transaction.id!, instrumentId: Number(instrumentId), withholdingAmount: tax }), 'No se pudo vincular.')}
          >
            Vincular
          </button>
          {onInterest && (
            <button className="btn secondary" type="button" disabled={saving || busy} onClick={() => void save(markAsInterest, 'No se pudo marcar como interés.')}>Es un interés</button>
          )}
        </div>
      </td>
    </tr>
  );
}
