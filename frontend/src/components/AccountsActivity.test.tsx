import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Account } from '../types/account';
import { fetchAccounts, updateAccount } from '../services/accountsService';
import { fetchInstitutions } from '../services/institutionsService';
import { fetchAccountTypes } from '../services/accountTypesService';
import { CatalogService } from '../services/catalogService';
import { AccountsTable } from './AccountsTable';
import { BankImportPanel } from './BankImportPanel';
import { CreateTransactionModal } from './CreateTransactionModal';
import { BatchTransactionModal } from './BatchTransactionModal';
import * as transactionsService from '../services/transactionsService';

vi.mock('../services/accountsService', () => ({
  fetchAccounts: vi.fn(),
  updateAccount: vi.fn(),
  createAccount: vi.fn(),
  deleteAccount: vi.fn(),
}));
vi.mock('../services/institutionsService', () => ({ fetchInstitutions: vi.fn() }));
vi.mock('../services/accountTypesService', () => ({ fetchAccountTypes: vi.fn() }));

const activeAccount: Account = {
  id: 1, name: 'Active account', currency: 'EUR', accountTypeId: 1,
  lastBalanceReal: 100, lastBalanceAvailable: 90, isActive: true,
};
const closedAccount: Account = {
  id: 2, name: 'Closed account', currency: 'EUR', accountTypeId: 1,
  lastBalanceReal: 50, lastBalanceAvailable: 40, isActive: false,
};

function mockCatalogs(accounts: Account[]) {
  vi.spyOn(CatalogService, 'fetchAccounts').mockResolvedValue(accounts);
  vi.spyOn(CatalogService, 'fetchCategories').mockResolvedValue([{ id: 1, name: 'Internal transfers', code: 'INT' }]);
  vi.spyOn(CatalogService, 'fetchStatuses').mockResolvedValue([{ id: 1, code: 'BOOKED', description: '' }]);
  vi.spyOn(CatalogService, 'fetchTypes').mockResolvedValue([
    { id: 1, name: 'EXPENSE', description: '' },
    { id: 2, name: 'INCOME', description: '' },
    { id: 3, name: 'TRANSFER', description: '' },
  ]);
  vi.spyOn(CatalogService, 'fetchTags').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchMerchants').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchTaxTypes').mockResolvedValue([]);
}

beforeEach(() => {
  vi.mocked(fetchInstitutions).mockResolvedValue([]);
  vi.mocked(fetchAccountTypes).mockResolvedValue([]);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe('account activity', () => {
  it('deactivates and reactivates without losing access to account history', async () => {
    let accounts = [{ ...activeAccount }, { ...closedAccount }];
    vi.mocked(fetchAccounts).mockImplementation(async () => accounts.map(account => ({ ...account })));
    vi.mocked(updateAccount).mockImplementation(async (_token, id, update) => {
      accounts = accounts.map(account => account.id === id ? { ...account, ...update } : account);
      return accounts.find(account => account.id === id)!;
    });
    const onViewTransactions = vi.fn();
    render(<AccountsTable token="test" onViewTransactions={onViewTransactions} />);

    const activeToggle = await screen.findByRole('checkbox', { name: 'Desactivar Active account' });
    const summary = document.querySelector('.at-summary-stats')!;
    expect(within(summary as HTMLElement).getByText('1')).toBeTruthy();
    expect(within(summary as HTMLElement).getByText('100,00 €')).toBeTruthy();
    expect(within(summary as HTMLElement).getByText('90,00 €')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Closed account' }));
    expect(onViewTransactions).toHaveBeenCalledWith(2);

    fireEvent.click(activeToggle);
    await screen.findByRole('checkbox', { name: 'Reactivar Active account' });
    expect(vi.mocked(updateAccount)).toHaveBeenCalledWith('test', 1, expect.objectContaining({ isActive: false }));
    expect(within(summary as HTMLElement).getByText('0')).toBeTruthy();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Reactivar Closed account' }));
    await screen.findByRole('checkbox', { name: 'Desactivar Closed account' });
    expect(vi.mocked(updateAccount)).toHaveBeenCalledWith('test', 2, expect.objectContaining({ isActive: true }));
    expect(within(summary as HTMLElement).getByText('50,00 €')).toBeTruthy();
    expect(within(summary as HTMLElement).getByText('40,00 €')).toBeTruthy();
  });

  it('excludes closed accounts from new transactions but allows legacy accounts', async () => {
    mockCatalogs([activeAccount, closedAccount, { ...activeAccount, id: 3, name: 'Legacy account', isActive: null }]);
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} />);

    fireEvent.click(await screen.findByRole('button', { name: /Cuenta Origen/ }));
    expect(screen.getByRole('button', { name: /Active account/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Legacy account/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Closed account/ })).toBeNull();
  });

  it('only shows a destination account for internal transfers', async () => {
    mockCatalogs([activeAccount, { ...activeAccount, id: 3, name: 'Other account' }]);
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} />);
    await screen.findByRole('button', { name: /Cuenta Origen/ });
    expect(screen.queryByRole('button', { name: /Cuenta Destino/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Transferencia' }));
    expect(screen.getByRole('button', { name: /Cuenta Destino/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Gasto' }));
    expect(screen.queryByRole('button', { name: /Cuenta Destino/ })).toBeNull();
  });

  it.each([
    { mode: 'Gasto', amount: -42.5, typeId: 1 },
    { mode: 'Ingreso', amount: 42.5, typeId: 2 },
  ])('creates a $mode with the correct signed amount and no destination', async ({ mode, amount, typeId }) => {
    mockCatalogs([activeAccount]);
    const create = vi.spyOn(transactionsService, 'createTransaction').mockResolvedValue({ id: 99 });
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    render(<CreateTransactionModal accessToken="test" onClose={onClose} onSuccess={onSuccess}
      initialValues={{ sourceAccountId: 1, destinationAccountId: 3, bookingDate: '2026-03-10' }} />);
    fireEvent.click(await screen.findByRole('button', { name: mode }));
    fireEvent.change(screen.getByLabelText(/Cantidad/), { target: { value: '42.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear Transacción' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith('test', expect.objectContaining({ sourceAccountId: 1, destinationAccountId: undefined, amount, typeId, bookingDate: '2026-03-10T00:00:00' })));
    expect(onSuccess).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('creates an internal transfer with two distinct accounts and a negative source amount', async () => {
    mockCatalogs([activeAccount, { ...activeAccount, id: 3, name: 'Other account' }]);
    const create = vi.spyOn(transactionsService, 'createTransaction').mockResolvedValue({ id: 99 });
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}}
      initialValues={{ sourceAccountId: 1, bookingDate: '2026-03-10' }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Transferencia' }));
    fireEvent.change(screen.getByLabelText(/Cantidad/), { target: { value: '20' } });
    const submit = screen.getByRole('button', { name: 'Crear transferencia' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Cuenta Destino/ }));
    expect(screen.queryByRole('button', { name: /Active account/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Other account/ }));
    fireEvent.click(submit);
    await waitFor(() => expect(create).toHaveBeenCalledWith('test', expect.objectContaining({ sourceAccountId: 1, destinationAccountId: 3, amount: -20, typeId: 3, categoryId: 1, description: 'Transferencia Interna' })));
  });

  it('prevents an internal transfer between accounts in different currencies', async () => {
    mockCatalogs([activeAccount, { ...activeAccount, id: 3, name: 'Dollar account', currency: 'USD' }]);
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} initialValues={{ sourceAccountId: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Transferencia' }));
    fireEvent.change(screen.getByLabelText(/Cantidad/), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: /Cuenta Destino/ }));
    fireEvent.click(screen.getByRole('button', { name: /Dollar account/ }));
    expect(screen.getByRole('alert').textContent).toContain('distintas divisas');
    expect((screen.getByRole('button', { name: 'Crear transferencia' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('preserves locked negative amounts for investment transactions', async () => {
    mockCatalogs([activeAccount]);
    const create = vi.spyOn(transactionsService, 'createTransaction').mockResolvedValue({ id: 99 });
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} hideDestinationAccount lockAmount
      initialValues={{ sourceAccountId: 1, amount: -15, bookingDate: '2026-03-10' }} />);
    const input = await screen.findByLabelText(/Cantidad/) as HTMLInputElement;
    expect(input.value).toBe('15');
    expect(input.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Gasto' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Crear Transacción' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith('test', expect.objectContaining({ amount: -15, typeId: 1 })));
  });

  it('saves a category and optional merchant, tags and description', async () => {
    mockCatalogs([activeAccount]);
    vi.mocked(CatalogService.fetchCategories).mockResolvedValue([{ id: 2, name: 'Food', code: 'FOOD' }]);
    vi.mocked(CatalogService.fetchMerchants).mockResolvedValue([{ id: 3, name: 'Market' }]);
    vi.mocked(CatalogService.fetchTags).mockResolvedValue([{ id: 4, name: 'Shopping' }]);
    const create = vi.spyOn(transactionsService, 'createTransaction').mockResolvedValue({ id: 99 });
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} initialValues={{ sourceAccountId: 1 }} />);
    fireEvent.change(await screen.findByLabelText(/Cantidad/), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Categoría' }));
    fireEvent.click(screen.getByRole('button', { name: /Food/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Más detalles' }));
    expect(screen.getByRole('button', { name: 'Más detalles' }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.focus(screen.getByLabelText('Comerciante'));
    fireEvent.click(screen.getByRole('button', { name: /Market/ }));
    fireEvent.focus(screen.getByLabelText('Etiquetas'));
    fireEvent.click(screen.getByRole('button', { name: /Shopping/ }));
    fireEvent.change(screen.getByLabelText('Descripción'), { target: { value: 'Lunch' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear Transacción' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith('test', expect.objectContaining({ amount: -12, categoryId: 2, merchantId: 3, tagIds: [4], description: 'Lunch' })));
  });

  it('still saves tax withholding from the optional details', async () => {
    mockCatalogs([activeAccount]);
    vi.mocked(CatalogService.fetchTaxTypes).mockResolvedValue([{ id: 8, code: 'IRPF', name: 'IRPF' }]);
    vi.spyOn(transactionsService, 'createTransaction').mockResolvedValue({ id: 99 });
    const saveTax = vi.spyOn(CatalogService, 'saveTransactionTax').mockResolvedValue({ id: 1, transactionId: 99, grossAmount: 100, taxAmount: 20, taxType: { id: 8, code: 'IRPF', name: 'IRPF' } });
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} initialValues={{ sourceAccountId: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ingreso' }));
    fireEvent.change(screen.getByLabelText(/Cantidad/), { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: 'Más detalles' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tiene retención fiscal' }));
    fireEvent.change(screen.getByLabelText(/Importe bruto/), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText(/Tipo de retención/), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear Transacción' }));
    await waitFor(() => expect(saveTax).toHaveBeenCalledWith('test', 99, expect.objectContaining({ grossAmount: 100, taxAmount: 20, taxTypeId: 8 })));
  });

  it('still creates an optional rounding transfer', async () => {
    mockCatalogs([activeAccount, { ...activeAccount, id: 3, name: 'Other account' }]);
    const create = vi.spyOn(transactionsService, 'createTransaction').mockResolvedValue({ id: 99 });
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} initialValues={{ sourceAccountId: 1 }} />);
    fireEvent.change(await screen.findByLabelText(/Cantidad/), { target: { value: '10.25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Más detalles' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Redondeo al euro/ }));
    expect((screen.getByRole('button', { name: 'Crear Transacción' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Selecciona cuenta destino/ }));
    fireEvent.click(screen.getByRole('button', { name: /Other account/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Crear Transacción' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create).toHaveBeenNthCalledWith(2, 'test', expect.objectContaining({ sourceAccountId: 1, destinationAccountId: 3, amount: -0.75, categoryId: 1, typeId: 3 }));
  });

  it('prevents rounding to an account in a different currency', async () => {
    mockCatalogs([activeAccount, { ...activeAccount, id: 3, name: 'Dollar account', currency: 'USD' }]);
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} initialValues={{ sourceAccountId: 1 }} />);
    fireEvent.change(await screen.findByLabelText(/Cantidad/), { target: { value: '10.25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Más detalles' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Redondeo al euro/ }));
    fireEvent.click(screen.getByRole('button', { name: /Selecciona cuenta destino/ }));
    fireEvent.click(screen.getByRole('button', { name: /Dollar account/ }));
    expect(screen.getByRole('alert').textContent).toContain('misma divisa');
    expect((screen.getByRole('button', { name: 'Crear Transacción' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows a save error without closing the dialog', async () => {
    mockCatalogs([activeAccount]);
    vi.spyOn(transactionsService, 'createTransaction').mockRejectedValue({ isAxiosError: true, response: { data: { message: 'Save failed' } } });
    const onClose = vi.fn();
    render(<CreateTransactionModal accessToken="test" onClose={onClose} onSuccess={() => {}} initialValues={{ sourceAccountId: 1 }} />);
    fireEvent.change(await screen.findByLabelText(/Cantidad/), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear Transacción' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Save failed');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('excludes closed accounts from batch transactions', async () => {
    mockCatalogs([activeAccount, closedAccount]);
    render(<BatchTransactionModal accessToken="test" onClose={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: /Selecciona cuenta/ }));
    expect(await screen.findByText('Active account')).toBeTruthy();
    expect(screen.queryByText('Closed account')).toBeNull();
  });

  it('only offers active accounts for CSV imports', async () => {
    vi.mocked(fetchAccounts).mockResolvedValue([closedAccount, activeAccount]);
    render(<BankImportPanel token="test" />);

    const select = await screen.findByLabelText('Cuenta destino') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('1'));
    expect(within(select).getByRole('option', { name: /Active account/ })).toBeTruthy();
    expect(within(select).queryByRole('option', { name: /Closed account/ })).toBeNull();
  });
});