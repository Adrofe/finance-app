import { useMemo, useState } from 'react';
import type { Transaction } from '../types/banking';
import type { DividendLinkDraft, InvestmentInstrument } from '../types/investments';
import { suggestInstrument } from '../utils/dividends';
import { errorMessage } from '../utils/errors';

type Props = {
  /** Income without a dividend. */
  income: Transaction[];
  isDividend: (transaction: Transaction) => boolean;
  instruments: InvestmentInstrument[];
  accountNames: Map<number, string>;
  /** Tax recorded in banking for each transaction. */
  recordedTaxes: Map<number, number>;
  onLink: (draft: DividendLinkDraft) => Promise<void>;
};

const MAX_ROWS = 50;

/** Lists income already recorded in banking so that it can be turned into dividends. */
export function DividendLinker({ income, isDividend, instruments, accountNames, recordedTaxes, onLink }: Props) {
  const [showAll, setShowAll] = useState(false);
  const [search, setSearch] = useState('');

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return income.filter(item => (showAll || isDividend(item)) && (item.description ?? '').toLowerCase().includes(query));
  }, [income, isDividend, showAll, search]);

  return (
    <section className="idb-card div-linker" aria-label="Vincular ingresos de Banking">
      <div className="div-linker-header">
        <div className="sheet-header">
          <h3>Ingresos de Banking sin vincular</h3>
          <span>Elige a qué instrumento pertenece cada uno. El importe del ingreso no cambia.</span>
        </div>
        <div className="div-linker-tools">
          <input className="iot-input" type="search" placeholder="Buscar por descripción" aria-label="Buscar ingresos" value={search} onChange={event => setSearch(event.target.value)} />
          <label className="div-check">
            <input type="checkbox" checked={showAll} onChange={event => setShowAll(event.target.checked)} />
            <span>Ver todos los ingresos</span>
          </label>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="idb-empty">{showAll || search ? 'Ningún ingreso coincide.' : 'No quedan ingresos que parezcan dividendos. Activa «Ver todos los ingresos» si falta alguno.'}</p>
      ) : (
        <div className="iot-container">
          <table className="iot-table">
            <thead>
              <tr>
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
              {rows.slice(0, MAX_ROWS).map(item => (
                <LinkRow
                  key={item.id}
                  transaction={item}
                  instruments={instruments}
                  accountName={accountNames.get(item.sourceAccountId ?? -1) ?? '—'}
                  recordedTax={recordedTaxes.get(item.id!)}
                  onLink={onLink}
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
  recordedTax?: number;
  onLink: Props['onLink'];
};

function LinkRow({ transaction, instruments, accountName, recordedTax, onLink }: RowProps) {
  const suggested = useMemo(() => suggestInstrument(transaction.description, instruments), [transaction.description, instruments]);
  const [chosen, setChosen] = useState<string>();
  const [withholding, setWithholding] = useState(recordedTax != null ? String(recordedTax) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const instrumentId = chosen ?? (suggested ? String(suggested.id) : '');

  const link = async () => {
    setSaving(true);
    setError('');
    try {
      await onLink({
        transactionId: transaction.id!,
        instrumentId: Number(instrumentId),
        withholdingAmount: withholding === '' ? undefined : Number(withholding),
      });
    } catch (err) {
      setError(errorMessage(err, 'No se pudo vincular.'));
      setSaving(false);
    }
  };

  return (
    <tr className="iot-row">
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
        <input className="iot-input div-link-tax" type="number" min="0" step="0.01" placeholder="Opcional" aria-label={`Retención de ${transaction.description}`} value={withholding} onChange={event => setWithholding(event.target.value)} />
      </td>
      <td className="iot-td">
        <button className="btn secondary" type="button" disabled={!instrumentId || saving} onClick={() => void link()}>{saving ? 'Vinculando…' : 'Vincular'}</button>
      </td>
    </tr>
  );
}
