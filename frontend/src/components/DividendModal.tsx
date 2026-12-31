import React, { useState } from 'react';
import type { Account } from '../types/account';
import type { Dividend, DividendDraft, InvestmentInstrument } from '../types/investments';
import { dividendAmounts } from '../utils/dividends';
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

const EMPTY_AMOUNTS = { gross: '', withholding: '', net: '' };

const toText = ({ gross, withholding, net }: ReturnType<typeof dividendAmounts>) =>
  ({ gross: String(gross), withholding: String(withholding), net: String(net) });

export function DividendModal({ dividend, instruments, heldInstrumentIds, accounts, onSave, onClose }: Props) {
  const [instrumentId, setInstrumentId] = useState(dividend ? String(dividend.instrumentId) : '');
  const [accountId, setAccountId] = useState(dividend ? String(dividend.accountId) : '');
  const [paymentDate, setPaymentDate] = useState(dividend?.paymentDate ?? today());
  const [amounts, setAmounts] = useState(() => (dividend
    ? toText({ gross: dividend.grossAmount, withholding: dividend.withholdingAmount, net: dividend.netAmount })
    : EMPTY_AMOUNTS));
  const [taxPaid, setTaxPaid] = useState(dividend?.taxPaid ?? false);
  const [notes, setNotes] = useState(dividend?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const account = accounts.find(item => String(item.id) === accountId);

  // Changing the gross or the net amount works out the other two. The field being typed in keeps its text.
  const changeAmount = (field: 'gross' | 'net', text: string) => {
    const calculated = Number(text) > 0 ? toText(dividendAmounts(Number(text), field === 'net')) : EMPTY_AMOUNTS;
    setAmounts({ ...calculated, [field]: text });
  };

  // Changing the tax keeps what is known for sure: the net amount if it is already paid, the gross one otherwise
  const knownField = (paid: boolean) => (paid ? 'net' : 'gross');
  const changeWithholding = (text: string) => {
    const known = Number(amounts[knownField(taxPaid)]);
    setAmounts({ ...(known > 0 ? toText(dividendAmounts(known, taxPaid, Number(text))) : amounts), withholding: text });
  };

  const changeTaxPaid = (paid: boolean) => {
    setTaxPaid(paid);
    if (!Number(amounts.withholding)) changeAmount(knownField(paid), amounts[knownField(paid)]);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (Number(amounts.net) <= 0) {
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
        amount: Number(amounts[knownField(taxPaid)]),
        taxPaid,
        withholdingAmount: Number(amounts.withholding),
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
              onChange={event => changeTaxPaid(event.target.checked)}
            />
            <span>
              Impuesto ya pagado
              <small>{taxPaid ? 'Escribe en el neto lo que recibiste y se calcula el 19 % que ya te descontaron.' : 'Escribe el bruto y se descuenta el 19 %.'}</small>
            </span>
          </label>

          <div className="div-amounts div-form-wide">
            <div className="modal-row">
              <label htmlFor="div-gross">Bruto</label>
              <input id="div-gross" className="iot-input" type="number" min="0.01" step="0.01" required value={amounts.gross} onChange={event => changeAmount('gross', event.target.value)} />
            </div>
            <div className="modal-row">
              <label htmlFor="div-withholding">Retención</label>
              <input
                id="div-withholding"
                className="iot-input"
                type="number"
                min="0"
                step="0.01"
                value={amounts.withholding}
                onChange={event => changeWithholding(event.target.value)}
                onBlur={() => { if (amounts.withholding === '') changeAmount(knownField(taxPaid), amounts[knownField(taxPaid)]); }}
              />
            </div>
            <div className="modal-row">
              <label htmlFor="div-net">Neto recibido</label>
              <input id="div-net" className="iot-input" type="number" step="0.01" required value={amounts.net} onChange={event => changeAmount('net', event.target.value)} />
            </div>
          </div>

          <div className="modal-row div-form-wide">
            <label htmlFor="div-notes">Notas (opcional)</label>
            <input id="div-notes" className="iot-input" type="text" maxLength={500} value={notes} onChange={event => setNotes(event.target.value)} />
          </div>

          {account && Number(amounts.net) > 0 && (
            <p className="div-preview div-form-wide">
              Ingreso en {account.name}: <strong>{fmtMoney(Number(amounts.net), account.currency)}</strong>
              {Number(amounts.withholding) > 0 && <span>Se anotan {fmtMoney(Number(amounts.withholding), account.currency)} en Retenciones de Banking</span>}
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
