import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FINANCE_EVENTS } from '../events/financeEvents';
import { fetchAccounts } from '../services/accountsService';
import { CatalogService } from '../services/catalogService';
import { createDividend, deleteDividend, fetchDividends, linkDividend, updateDividend } from '../services/dividendsService';
import { fetchInstruments } from '../services/investmentCatalogService';
import { fetchInvestmentPositions } from '../services/investmentOperationsService';
import type { Dividend } from '../types/investments';
import { DividendsPanel } from './DividendsPanel';

vi.mock('../services/accountsService', () => ({ fetchAccounts: vi.fn() }));
vi.mock('../services/dividendsService', () => ({
  fetchDividends: vi.fn(), createDividend: vi.fn(), linkDividend: vi.fn(), updateDividend: vi.fn(), deleteDividend: vi.fn(),
}));
vi.mock('../services/investmentCatalogService', () => ({ fetchInstruments: vi.fn() }));
vi.mock('../services/investmentOperationsService', () => ({ fetchInvestmentPositions: vi.fn() }));

const saved: Dividend = {
  id: 9, instrumentId: 1, instrumentSymbol: 'ITX', instrumentName: 'Inditex', accountId: 3, transactionId: 500, paymentDate: '2025-05-02',
  grossAmount: 100, withholdingAmount: 19, netAmount: 81, currency: 'EUR', netAmountEur: 81, taxPaid: false, notes: null,
};
const transactions = [
  { id: 500, sourceAccountId: 3, bookingDate: '2025-05-02T00:00:00', amount: 81, currency: 'EUR', description: 'Dividendo ITX' },
  { id: 501, sourceAccountId: 3, bookingDate: '2024-05-02T00:00:00', amount: 40.5, currency: 'EUR', description: 'DIVIDENDO INDITEX' },
  { id: 502, sourceAccountId: 3, bookingDate: '2024-05-03T00:00:00', amount: 2000, currency: 'EUR', description: 'Nomina' },
];

const show = (items = transactions) => render(
  <DividendsPanel token="test" transactions={items} transactionsLoading={false} transactionsError="" onUnauthorized={vi.fn()} />,
);

beforeEach(() => {
  vi.mocked(fetchDividends).mockResolvedValue([saved]);
  vi.mocked(fetchInstruments).mockResolvedValue([{ id: 1, typeId: 1, code: 'ITX', symbol: 'ITX', name: 'Inditex', currency: 'EUR' }]);
  vi.mocked(fetchInvestmentPositions).mockResolvedValue([]);
  vi.mocked(fetchAccounts).mockResolvedValue([{ id: 3, name: 'Broker', currency: 'EUR' }] as Awaited<ReturnType<typeof fetchAccounts>>);
  vi.spyOn(CatalogService, 'fetchCategories').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchTaxReport').mockResolvedValue([]);
});

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe('dividends panel', () => {
  it('takes off 19 % unless the tax is already paid', async () => {
    const updated = vi.fn();
    window.addEventListener(FINANCE_EVENTS.TRANSACTIONS_UPDATED, updated);
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nuevo dividendo' }));
    const form = within(screen.getByRole('dialog'));
    fireEvent.change(form.getByLabelText('Instrumento'), { target: { value: '1' } });
    fireEvent.change(form.getByLabelText('Cuenta donde se recibe'), { target: { value: '3' } });
    fireEvent.change(form.getByLabelText('Importe bruto'), { target: { value: '12.35' } });
    expect((form.getByLabelText('Retención') as HTMLInputElement).value).toBe('2.35');
    expect(form.getByText(/Ingreso en Broker/).textContent).toContain('10,00');

    fireEvent.click(form.getByRole('checkbox'));
    expect(form.getByText(/Ingreso en Broker/).textContent).toContain('12,35');
    fireEvent.click(form.getByRole('button', { name: 'Guardar dividendo' }));
    await waitFor(() => expect(createDividend).toHaveBeenCalledWith('test', expect.objectContaining({
      instrumentId: 1, accountId: 3, amount: 12.35, taxPaid: true, withholdingAmount: undefined,
    })));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updated).toHaveBeenCalled();
    window.removeEventListener(FINANCE_EVENTS.TRANSACTIONS_UPDATED, updated);
  });

  it('edits a dividend starting from the amount it was entered with', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar dividendo de ITX' }));
    const form = within(screen.getByRole('dialog'));
    fireEvent.change(form.getByLabelText('Importe bruto'), { target: { value: '200' } });
    fireEvent.click(form.getByRole('button', { name: 'Guardar dividendo' }));
    await waitFor(() => expect(updateDividend).toHaveBeenCalledWith('test', 9, expect.objectContaining({ amount: 200, taxPaid: false, withholdingAmount: undefined })));
  });

  it('lists the income that looks like a dividend and links it to the suggested instrument', async () => {
    show();
    const linker = within(await screen.findByRole('region', { name: 'Vincular ingresos de Banking' }));
    expect(linker.getAllByRole('button', { name: 'Vincular' })).toHaveLength(1);
    fireEvent.change(linker.getByLabelText('Retención de DIVIDENDO INDITEX'), { target: { value: '9.5' } });
    fireEvent.click(linker.getByRole('button', { name: 'Vincular' }));
    await waitFor(() => expect(linkDividend).toHaveBeenCalledWith('test', { transactionId: 501, instrumentId: 1, withholdingAmount: 9.5 }));
    fireEvent.click(linker.getByRole('checkbox'));
    expect(linker.getByText('Nomina')).toBeTruthy();
  });

  it('asks what to do with the income when deleting', async () => {
    show();
    const open = async () => fireEvent.click(await screen.findByRole('button', { name: 'Eliminar dividendo de ITX' }));
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Conservar el ingreso' }));
    await waitFor(() => expect(deleteDividend).toHaveBeenLastCalledWith('test', 9, true));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar ambos' }));
    await waitFor(() => expect(deleteDividend).toHaveBeenLastCalledWith('test', 9, false));
  });

  it('warns when the income was changed or deleted in banking', async () => {
    const { unmount } = show([{ ...transactions[0], amount: 80 }]);
    expect(await screen.findByText(/se ha modificado en Banking/)).toBeTruthy();
    unmount();
    show([]);
    expect(await screen.findByText(/ya no existe en Banking/)).toBeTruthy();
  });
});
