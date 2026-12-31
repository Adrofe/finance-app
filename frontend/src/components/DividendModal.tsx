import React, { useState } from 'react';
import type { Account } from '../types/account';
import type { Dividend, DividendDraft, InvestmentInstrument } from '../types/investments';
import { defaultWithholding, dividendAmounts } from '../utils/dividends';
import { errorMessage } from '../utils/errors';
import { Icon } from './Icon';

type Props = {
  dividend?: Dividend;
  instruments: InvestmentInstrument[];
  heldInstrumentIds: Set<number>;
  accounts: Account[];
  onSave: (draft: DividendDraft) => Promise<void>;
  onClose: () => void;
};

const fmtMoney = (value: number, currency: string) => value.toLocaleString('es-ES', { style: 'currency', currency });

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

/** Undefined while the withholding is the one that applies on its own. */
const customWithholding = (dividend?: Dividend) => {
  if (!dividend) return undefined;
  const automatic = dividend.taxPaid ? 0 : defaultWithholding(dividend.grossAmount);
  return dividend.withholdingAmount === automatic ? undefined : String(dividend.withholdingAmount);
};

export function DividendModal({ dividend, instruments, heldInstrumentIds, accounts, onSave, onClose }: Props) {
  const [instrumentId, setInstrumentId] = useState(dividend ? String(dividend.instrumentId) : '');
  const [accountId, setAccountId] = useState(dividend ? String(dividend.accountId) : '');
  const [paymentDate, setPaymentDate] = useState(dividend?.paymentDate ?? today());
  const [amount, setAmount] = useState(dividend ? String(dividend.taxPaid ? dividend.netAmount : dividend.grossAmount) : '');
  const [taxPaid, setTaxPaid] = useState(dividend?.taxPaid ?? false);
  const [withholding, setWithholding] = useState(() => customWithholding(dividend));
  const [notes, setNotes] = useState(dividend?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const account = accounts.find(item => String(item.id) === accountId);
  const automaticWithholding = taxPaid || !Number(amount) ? '' : String(defaultWithholding(Number(amount)));
  const amounts = dividendAmounts(Number(amount), taxPaid, Number(withholding ?? automaticWithholding));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (amounts.net <= 0) {
      setError('La retención tiene que ser menor que el dividendo.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        instrumentId: Number(instrumentId),
        accountId: Number(accountId),
        paymentDate,
        amount: Number(amount),
        taxPaid,
        withholdingAmount: withholding ? Number(withholding) : undefined,
        notes: notes.trim() || undefined,
      });
    } catch (err) {
      setError(errorMessage(err, 'No se pudo guardar el dividendo.'));
      setSaving(false);
    }
  };

  const options = (held: boolean) => instruments
    .filter(item => heldInstrumentIds.has(item.id) === held)
    .map(item => <option key={item.id} value={item.id}>{item.symbol} · {item.name}</option>);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={dividend ? 'Editar dividendo' : 'Nuevo dividendo'}>
      <div className="modal div-modal">
        <div className="modal-header">
          <h4>{dividend ? 'Editar dividendo' : 'Nuevo dividendo'}</h4>
          <button className="modal-close" type="button" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button>
        </div>
        <form className="modal-body div-form" onSubmit={submit}>
          <div className="modal-row div-form-wide">
            <label htmlFor="div-instrument">Instrumento</label>
            <select id="div-instrument" className="iot-input" required value={instrumentId} onChange={event => setInstrumentId(event.target.value)}>
              <option value="">Elige un instrumento</option>
              <optgroup label="En cartera">{options(true)}</optgroup>
              <optgroup label="Otros">{options(false)}</optgroup>
            </select>
          </div>
          <div className="modal-row">
            <label htmlFor="div-account">Cuenta donde se recibe</label>
            <select id="div-account" className="iot-input" required value={accountId} onChange={event => setAccountId(event.target.value)}>
              <option value="">Elige una cuenta</option>
              {accounts.map(item => <option key={item.id} value={item.id}>{item.name} ({item.currency})</option>)}
            </select>
          </div>
          <div className="modal-row">
            <label htmlFor="div-date">Fecha de cobro</label>
            <input id="div-date" className="iot-input" type="date" required value={paymentDate} onChange={event => setPaymentDate(event.target.value)} />
          </div>

          <label className="div-check div-form-wide">
            <input
              type="checkbox"
              checked={taxPaid}
              onChange={event => { setTaxPaid(event.target.checked); setWithholding(undefined); }}
            />
            <span>
              Impuesto ya pagado
              <small>{taxPaid ? 'El importe ya lleva la retención descontada.' : 'Se descontará un 19 % del importe.'}</small>
            </span>
          </label>

          <div className="modal-row">
            <label htmlFor="div-amount">{taxPaid ? 'Importe neto recibido' : 'Importe bruto'}</label>
            <input id="div-amount" className="iot-input" type="number" min="0.01" step="0.01" required value={amount} onChange={event => setAmount(event.target.value)} />
          </div>
          <div className="modal-row">
            <label htmlFor="div-withholding">{taxPaid ? 'Retención aplicada (opcional)' : 'Retención'}</label>
            <input
              id="div-withholding"
              className="iot-input"
              type="number"
              min="0"
              step="0.01"
              value={withholding ?? automaticWithholding}
              onChange={event => setWithholding(event.target.value)}
              onBlur={() => { if (withholding === '') setWithholding(undefined); }}
            />
          </div>

          <div className="modal-row div-form-wide">
            <label htmlFor="div-notes">Notas (opcional)</label>
            <input id="div-notes" className="iot-input" type="text" maxLength={500} value={notes} onChange={event => setNotes(event.target.value)} />
          </div>

          {account && Number(amount) > 0 && (
            <p className="div-preview div-form-wide">
              Ingreso en {account.name}: <strong>{fmtMoney(amounts.net, account.currency)}</strong>
              {amounts.withholding > 0 && <span>{fmtMoney(amounts.gross, account.currency)} brutos − {fmtMoney(amounts.withholding, account.currency)} de retención</span>}
            </p>
          )}
          {error && <p className="modal-error div-form-wide" role="alert">{error}</p>}

          <div className="modal-actions div-form-wide">
            <button className="btn secondary" type="button" onClick={onClose} disabled={saving}>Cancelar</button>
            <button className="btn primary" type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Guardar dividendo'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
