import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FINANCE_EVENTS } from '../events/financeEvents';
import { fetchAccounts } from '../services/accountsService';
import { CatalogService } from '../services/catalogService';
import { createDividend, deleteDividend, fetchDividends, linkDividend, updateDividend } from '../services/dividendsService';
import { fetchInstruments } from '../services/investmentCatalogService';
import { fetchInvestmentPositions } from '../services/investmentOperationsService';
import { updateTransaction } from '../services/transactionsService';
import type { Dividend } from '../types/investments';
import { DividendsPanel } from './DividendsPanel';

vi.mock('../services/accountsService', () => ({ fetchAccounts: vi.fn() }));
vi.mock('../services/dividendsService', () => ({
  fetchDividends: vi.fn(), createDividend: vi.fn(), linkDividend: vi.fn(), updateDividend: vi.fn(), deleteDividend: vi.fn(),
}));
vi.mock('../services/transactionsService', () => ({ updateTransaction: vi.fn() }));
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
  it('works out the other amounts from the gross, the net or the tax', async () => {
    const updated = vi.fn();
    window.addEventListener(FINANCE_EVENTS.TRANSACTIONS_UPDATED, updated);
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nuevo dividendo' }));
    const form = within(screen.getByRole('dialog'));
    fireEvent.change(form.getByLabelText('Instrumento'), { target: { value: '1' } });
    fireEvent.change(form.getByLabelText('Cuenta donde se recibe'), { target: { value: '3' } });
    const type = (label: string, value: string) => fireEvent.change(form.getByLabelText(label), { target: { value } });
    const amounts = () => ['Bruto', 'Retención', 'Neto recibido'].map(label => (form.getByLabelText(label) as HTMLInputElement).value);
    type('Bruto', '12.35');
    expect(amounts()).toEqual(['12.35', '2.35', '10']);
    type('Neto recibido', '81');
    expect(amounts()).toEqual(['100', '19', '81']);
    type('Retención', '15');
    expect(amounts()).toEqual(['100', '15', '85']);
    type('Retención', '0');
    expect(amounts()).toEqual(['100', '0', '100']);

    fireEvent.click(form.getByRole('checkbox')); // paid and still 0: the tax is worked out from what was received
    expect(amounts()).toEqual(['123.46', '23.46', '100']);
    type('Retención', '10');
    expect(amounts()).toEqual(['110', '10', '100']);
    type('Neto recibido', '81');
    expect(form.getByText(/Ingreso en Broker/).textContent).toContain('81,00');
    fireEvent.click(form.getByRole('button', { name: 'Guardar dividendo' }));
    await waitFor(() => expect(createDividend).toHaveBeenCalledWith('test', expect.objectContaining({
      instrumentId: 1, accountId: 3, amount: 81, taxPaid: true, withholdingAmount: 19,
    })));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updated).toHaveBeenCalled();
    window.removeEventListener(FINANCE_EVENTS.TRANSACTIONS_UPDATED, updated);
  });

  it('edits a dividend starting from the amount it was entered with', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar dividendo de ITX' }));
    const form = within(screen.getByRole('dialog'));
    fireEvent.change(form.getByLabelText('Bruto'), { target: { value: '200' } });
    fireEvent.click(form.getByRole('button', { name: 'Guardar dividendo' }));
    await waitFor(() => expect(updateDividend).toHaveBeenCalledWith('test', 9, expect.objectContaining({ amount: 200, taxPaid: false, withholdingAmount: 38 })));
  });

  it('lists the income that looks like a dividend and links it to the suggested instrument', async () => {
    show();
    const linker = within(await screen.findByRole('region', { name: 'Vincular ingresos de Banking' }));
    expect(linker.getAllByRole('button', { name: 'Vincular' })).toHaveLength(1);
    expect((linker.getByLabelText('Retención de DIVIDENDO INDITEX') as HTMLInputElement).value).toBe('9.5');
    fireEvent.change(linker.getByLabelText('Retención de DIVIDENDO INDITEX'), { target: { value: '0' } });
    fireEvent.click(linker.getByRole('button', { name: 'Vincular' }));
    await waitFor(() => expect(linkDividend).toHaveBeenCalledWith('test', { transactionId: 501, instrumentId: 1, withholdingAmount: 0 }));
    fireEvent.click(linker.getByRole('checkbox'));
    expect(linker.getByText('Nomina')).toBeTruthy();
  });

  it('calculates the tax of the dividends saved without it', async () => {
    const untaxed = { ...saved, taxPaid: true, grossAmount: 81, withholdingAmount: 0 };
    vi.mocked(fetchDividends).mockResolvedValue([untaxed, { ...untaxed, id: 10, transactionId: 501, paymentDate: '2024-05-02', netAmount: 40.5 }, { ...saved, id: 11 }]);
    show();
    expect(await screen.findAllByRole('button', { name: 'Calcular retención de ITX' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Calcular el 19 % en 2 sin retención' }));
    await waitFor(() => expect(updateDividend).toHaveBeenCalledTimes(2));
    expect(updateDividend).toHaveBeenLastCalledWith('test', 10, expect.objectContaining({ amount: 40.5, taxPaid: true }));
    expect(vi.mocked(updateDividend).mock.calls[0][2].withholdingAmount).toBeUndefined();
  });

  it('marks an income as interest with its own tax and category', async () => {
    vi.mocked(CatalogService.fetchCategories).mockResolvedValue([{ id: 40, name: 'Interest', code: 'INC.INT' }]);
    vi.spyOn(CatalogService, 'fetchTaxTypes').mockResolvedValue([{ id: 1, code: 'DIVIDEND_WITHHOLDING', name: '' }, { id: 2, code: 'INTEREST_TAX', name: '' }]);
    const recorded = vi.spyOn(CatalogService, 'getTransactionTax').mockResolvedValue(null);
    const save = vi.spyOn(CatalogService, 'saveTransactionTax').mockResolvedValue({} as never);
    const remove = vi.spyOn(CatalogService, 'deleteTransactionTax').mockResolvedValue();
    vi.mocked(updateTransaction).mockRejectedValueOnce(new Error('down'));
    show();
    const button = await screen.findByRole('button', { name: 'Es un interés' });
    fireEvent.click(button);
    expect((await screen.findByRole('alert')).textContent).toBe('No se pudo marcar como interés.');
    fireEvent.click(button);
    await waitFor(() => expect(updateTransaction).toHaveBeenCalledTimes(2));
    expect(save).toHaveBeenLastCalledWith('test', 501, { grossAmount: 50, taxAmount: 9.5, taxTypeId: 2, notes: undefined });
    expect(updateTransaction).toHaveBeenLastCalledWith('test', 501, { ...transactions[1], categoryId: 40 });
    expect(linkDividend).not.toHaveBeenCalled();

    cleanup();
    vi.mocked(CatalogService.fetchTaxReport).mockResolvedValue([{ transactionId: 501, taxAmount: 9.5 }] as never);
    show([transactions[0], { ...transactions[1], categoryId: 40 } as typeof transactions[0]]);
    const summary = within(await screen.findByRole('region', { name: 'Intereses de cuentas remuneradas' }));
    expect(summary.getByText('Broker').closest('tr')?.textContent).toMatch(/50,00.*9,50.*40,50/);
    expect(summary.getByText('2024')).toBeTruthy();

    cleanup();
    vi.mocked(CatalogService.fetchTaxReport).mockResolvedValue([]);
    recorded.mockResolvedValue({ id: 1 } as never);
    show();
    fireEvent.change(await screen.findByLabelText('Retención de DIVIDENDO INDITEX'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Es un interés' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('test', 501));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('marks several incomes as interest at once', async () => {
    vi.mocked(CatalogService.fetchCategories).mockResolvedValue([{ id: 40, name: 'Interest', code: 'INC.INT' }]);
    vi.spyOn(CatalogService, 'fetchTaxTypes').mockResolvedValue([{ id: 2, code: 'INTEREST_TAX', name: '' }]);
    vi.spyOn(CatalogService, 'getTransactionTax').mockResolvedValue(null);
    const save = vi.spyOn(CatalogService, 'saveTransactionTax').mockResolvedValue({} as never);
    const income = [501, 503, 504].map(id => ({ ...transactions[1], id, description: `Dividendo ${id}` }));
    vi.mocked(updateTransaction).mockImplementation(async (_token, id) => {
      if (id === 504) throw new Error('down');
      return { id };
    });
    show([...income, transactions[2]]);
    const all = await screen.findByRole('checkbox', { name: 'Seleccionar todos los ingresos mostrados' }) as HTMLInputElement;
    expect((screen.getByRole('button', { name: 'Marcar como interés' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(all);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Dividendo 501' }));
    expect(all.indeterminate).toBe(true);
    fireEvent.change(screen.getByLabelText('Buscar ingresos'), { target: { value: '503' } });
    expect(screen.getByRole('button', { name: 'Marcar 1 como interés' })).toBeTruthy(); // hidden ones are left out
    fireEvent.change(screen.getByLabelText('Buscar ingresos'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Retención de Dividendo 503'), { target: { value: '5' } });
    vi.mocked(fetchDividends).mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Marcar 2 como interés' }));
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudieron marcar 1 de 2');
    expect(vi.mocked(updateTransaction).mock.calls.map(call => call[1])).toEqual([503, 504]);
    expect(save).toHaveBeenCalledWith('test', 503, expect.objectContaining({ grossAmount: 45.5, taxAmount: 5, taxTypeId: 2 }));
    expect(fetchDividends).toHaveBeenCalledTimes(1);
    expect((screen.getByRole('checkbox', { name: 'Seleccionar Dividendo 503' }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole('checkbox', { name: 'Seleccionar Dividendo 504' }) as HTMLInputElement).checked).toBe(true);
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
