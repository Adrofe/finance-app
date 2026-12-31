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
import { TransactionEditableRow } from './TransactionEditableRow';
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

  it('fills in the tax of interest until it is changed by hand', async () => {
    mockCatalogs([activeAccount]);
    vi.mocked(CatalogService.fetchCategories).mockResolvedValue([{ id: 2, name: 'Food', code: 'FOOD' }, { id: 3, name: 'Interest', code: 'INC.INT' }]);
    vi.mocked(CatalogService.fetchTaxTypes).mockResolvedValue([{ id: 7, code: 'INTEREST_TAX', name: 'Retención intereses' }]);
    vi.spyOn(transactionsService, 'createTransaction').mockResolvedValue({ id: 99 });
    const saveTax = vi.spyOn(CatalogService, 'saveTransactionTax').mockResolvedValue({} as never);
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} initialValues={{ sourceAccountId: 1 }} />);
    const pick = (category: RegExp) => {
      fireEvent.click(screen.getByRole('button', { name: 'Categoría' }));
      fireEvent.click(screen.getByRole('button', { name: category }));
    };
    const value = (label: RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;
    const amount = await screen.findByLabelText(/Cantidad/);
    fireEvent.change(amount, { target: { value: '81' } });
    pick(/Interest/);
    expect(screen.queryByLabelText(/Importe bruto/)).toBeNull(); // still an expense
    fireEvent.click(screen.getByRole('button', { name: 'Ingreso' }));
    expect([value(/Importe bruto/), value(/^Retención/), value(/Tipo de retención/)]).toEqual(['100', '19', '7']);
    fireEvent.change(amount, { target: { value: '8.1' } });
    expect([value(/Importe bruto/), value(/^Retención/)]).toEqual(['10', '1.9']);
    pick(/Food/);
    expect(screen.queryByLabelText(/Importe bruto/)).toBeNull();
    pick(/Interest/);
    fireEvent.change(screen.getByLabelText(/^Retención/), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear Transacción' }));
    await waitFor(() => expect(saveTax).toHaveBeenCalledWith('test', 99, expect.objectContaining({ grossAmount: 9.1, taxAmount: 1, taxTypeId: 7 })));
  });

  it('fills defaults for selected merchants and preserves fields edited by the user', async () => {
    mockCatalogs([activeAccount]);
    vi.mocked(CatalogService.fetchCategories).mockResolvedValue([{ id: 2, name: 'Food', code: 'FOOD' }, { id: 3, name: 'Travel', code: 'TRAVEL' }]);
    vi.mocked(CatalogService.fetchMerchants).mockResolvedValue([
      { id: 4, name: 'Market', categoryId: 2, defaultDescription: 'Weekly groceries' },
      { id: 5, name: 'Airline', categoryId: 3, defaultDescription: 'Flight' },
    ]);
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} initialValues={{ sourceAccountId: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Más detalles' }));
    fireEvent.focus(screen.getByLabelText('Comerciante'));
    fireEvent.click(screen.getByRole('button', { name: /Market/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Categoría' }).textContent).toContain('Food'));
    expect((screen.getByLabelText('Descripción') as HTMLTextAreaElement).value).toBe('Weekly groceries');
    fireEvent.change(screen.getByLabelText('Descripción'), { target: { value: 'Personal note' } });
    fireEvent.click(screen.getByRole('button', { name: 'Quitar comerciante' }));
    fireEvent.focus(screen.getByLabelText('Comerciante'));
    fireEvent.click(screen.getByRole('button', { name: /Airline/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Categoría' }).textContent).toContain('Travel'));
    expect((screen.getByLabelText('Descripción') as HTMLTextAreaElement).value).toBe('Personal note');
  });

  it('keeps a manually selected category and prefilled description when selecting a merchant', async () => {
    mockCatalogs([activeAccount]);
    vi.mocked(CatalogService.fetchCategories).mockResolvedValue([{ id: 2, name: 'Food', code: 'FOOD' }, { id: 3, name: 'Travel', code: 'TRAVEL' }]);
    vi.mocked(CatalogService.fetchMerchants).mockResolvedValue([{ id: 4, name: 'Market', categoryId: 2, defaultDescription: 'Groceries' }]);
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} initialValues={{ sourceAccountId: 1, description: 'Existing note' }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Categoría' }));
    fireEvent.click(screen.getByRole('button', { name: /Travel/ }));
    fireEvent.focus(screen.getByLabelText('Comerciante'));
    fireEvent.click(screen.getByRole('button', { name: /Market/ }));
    expect(screen.getByRole('button', { name: 'Categoría' }).textContent).toContain('Travel');
    expect((screen.getByLabelText('Descripción') as HTMLTextAreaElement).value).toBe('Existing note');
  });

  it('creates a merchant with chosen defaults and applies them to the transaction', async () => {
    mockCatalogs([activeAccount]);
    vi.mocked(CatalogService.fetchCategories).mockResolvedValue([{ id: 2, name: 'Food', code: 'FOOD' }]);
    const createMerchant = vi.spyOn(CatalogService, 'createMerchant').mockResolvedValue({ id: 4, name: 'New market', categoryId: 2, defaultDescription: 'Groceries' });
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} initialValues={{ sourceAccountId: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Más detalles' }));
    fireEvent.change(screen.getByLabelText('Comerciante'), { target: { value: 'New market' } });
    fireEvent.click(screen.getByRole('button', { name: /Crear "New market"/ }));
    fireEvent.change(screen.getByLabelText('Categoría por defecto'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Descripción por defecto'), { target: { value: 'Groceries' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear comerciante' }));
    await waitFor(() => expect(createMerchant).toHaveBeenCalledWith('test', 'New market', { categoryId: 2, defaultDescription: 'Groceries' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Categoría' }).textContent).toContain('Food'));
    expect((screen.getByLabelText('Descripción') as HTMLTextAreaElement).value).toBe('Groceries');
  });

  it('prepopulates a new merchant with the current transaction category and description', async () => {
    mockCatalogs([activeAccount]);
    vi.mocked(CatalogService.fetchCategories).mockResolvedValue([{ id: 2, name: 'Food', code: 'FOOD' }]);
    const createMerchant = vi.spyOn(CatalogService, 'createMerchant').mockResolvedValue({ id: 4, name: 'Bakery', categoryId: 2, defaultDescription: 'Bread' });
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} initialValues={{ sourceAccountId: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Categoría' }));
    fireEvent.click(screen.getByRole('button', { name: /Food/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Más detalles' }));
    fireEvent.change(screen.getByLabelText('Descripción'), { target: { value: 'Bread' } });
    fireEvent.change(screen.getByLabelText('Comerciante'), { target: { value: 'Bakery' } });
    fireEvent.click(screen.getByRole('button', { name: /Crear "Bakery"/ }));
    expect((screen.getByLabelText('Categoría por defecto') as HTMLSelectElement).value).toBe('2');
    expect((screen.getByLabelText('Descripción por defecto') as HTMLInputElement).value).toBe('Bread');
    fireEvent.click(screen.getByRole('button', { name: 'Crear comerciante' }));
    await waitFor(() => expect(createMerchant).toHaveBeenCalledWith('test', 'Bakery', { categoryId: 2, defaultDescription: 'Bread' }));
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

  it('fills empty batch row fields from a merchant without overwriting existing values', async () => {
    mockCatalogs([activeAccount]);
    vi.mocked(CatalogService.fetchCategories).mockResolvedValue([{ id: 2, name: 'Food', code: 'FOOD' }]);
    vi.mocked(CatalogService.fetchMerchants).mockResolvedValue([{ id: 4, name: 'Market', categoryId: 2, defaultDescription: 'Groceries' }]);
    render(<BatchTransactionModal accessToken="test" onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: /Personalizado/ }));
    fireEvent.click(screen.getByRole('button', { name: /comercio/i }));
    fireEvent.click(screen.getByText('Market'));
    expect((screen.getByPlaceholderText('Descripción…') as HTMLInputElement).value).toBe('Groceries');
    expect(screen.getByRole('button', { name: /Food/ })).toBeTruthy();
  });

  it('preserves a batch row description entered before selecting a merchant', async () => {
    mockCatalogs([activeAccount]);
    vi.mocked(CatalogService.fetchCategories).mockResolvedValue([{ id: 2, name: 'Food', code: 'FOOD' }]);
    vi.mocked(CatalogService.fetchMerchants).mockResolvedValue([{ id: 4, name: 'Market', categoryId: 2, defaultDescription: 'Groceries' }]);
    render(<BatchTransactionModal accessToken="test" onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: /Personalizado/ }));
    fireEvent.change(screen.getByPlaceholderText('Descripción…'), { target: { value: 'Personal note' } });
    fireEvent.click(screen.getByRole('button', { name: /comercio/i }));
    fireEvent.click(screen.getByText('Market'));
    expect((screen.getByPlaceholderText('Descripción…') as HTMLInputElement).value).toBe('Personal note');
    expect(screen.getByRole('button', { name: /Food/ })).toBeTruthy();
  });

  it('fills only missing values when selecting a merchant while editing a transaction', async () => {
    const update = vi.spyOn(transactionsService, 'updateTransaction').mockResolvedValue({ id: 11 });
    render(<table><tbody><TransactionEditableRow tx={{ id: 11, description: 'Existing note' }} accessToken="test"
      categories={[]} statuses={[]} types={[]} accounts={[]} tags={[]}
      merchants={[{ id: 4, name: 'Market', categoryId: 2, defaultDescription: 'Groceries' }]}
      categoryCodeMap={{}} categoryMap={{}} statusMap={{}} typeMap={{}} accountDetailMap={{}} tagMap={{}}
      selectMode={false} isSelected={false} onDelete={() => {}} onRefresh={() => {}} onExitEdit={() => {}} /></tbody></table>);
    fireEvent.click(screen.getByRole('button', { name: /Merchant/ }));
    fireEvent.click(screen.getByRole('button', { name: /Market/ }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('test', 11, expect.objectContaining({ merchantId: 4, categoryId: 2, description: 'Existing note' })));
  });

  it('updates the tax when the category of a transaction becomes or stops being interest', async () => {
    vi.spyOn(transactionsService, 'updateTransaction').mockResolvedValue({ id: 11 });
    const taxType = { id: 7, code: 'INTEREST_TAX', name: 'Retención intereses' };
    vi.spyOn(CatalogService, 'fetchTaxTypes').mockResolvedValue([taxType]);
    const recorded = vi.spyOn(CatalogService, 'getTransactionTax').mockResolvedValue(null);
    const saveTax = vi.spyOn(CatalogService, 'saveTransactionTax').mockResolvedValue({} as never);
    const deleteTax = vi.spyOn(CatalogService, 'deleteTransactionTax').mockResolvedValue();
    const onRefresh = vi.fn();
    const change = async (from: number, to: string) => {
      cleanup();
      onRefresh.mockClear();
      render(<table><tbody><TransactionEditableRow tx={{ id: 11, amount: 81, categoryId: from }} accessToken="test"
        categories={[{ id: 2, name: 'Salary', code: 'INC.SAL' }, { id: 3, name: 'Interest', code: 'INC.INT' }]}
        statuses={[]} types={[]} accounts={[]} tags={[]} merchants={[]}
        categoryCodeMap={{ 2: 'INC.SAL', 3: 'INC.INT' }} categoryMap={{ 2: 'Salary', 3: 'Interest' }} statusMap={{}} typeMap={{}} accountDetailMap={{}} tagMap={{}}
        selectMode={false} isSelected={false} onDelete={() => {}} onRefresh={onRefresh} onExitEdit={() => {}} /></tbody></table>);
      fireEvent.click(screen.getByText(from === 2 ? 'Salary' : 'Interest'));
      fireEvent.click(screen.getAllByText(to).pop()!);
      await waitFor(() => expect(onRefresh).toHaveBeenCalled());
    };

    await change(2, 'Interest');
    expect(saveTax).toHaveBeenCalledWith('test', 11, { grossAmount: 100, taxAmount: 19, taxTypeId: 7 });

    recorded.mockResolvedValue({ id: 1, transactionId: 11, grossAmount: 100, taxAmount: 19, taxType });
    await change(2, 'Interest');
    expect(saveTax).toHaveBeenCalledTimes(1);
    await change(3, 'Salary');
    expect(deleteTax).toHaveBeenCalledWith('test', 11);

    recorded.mockResolvedValue({ id: 1, transactionId: 11, grossAmount: 91, taxAmount: 10, taxType });
    await change(3, 'Salary');
    expect(deleteTax).toHaveBeenCalledTimes(1);
  });

  it('keeps transaction editing pickers inside a narrow viewport', () => {
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 700 });
    try {
      render(<table><tbody><TransactionEditableRow tx={{ id: 11, description: 'Item' }} accessToken="test"
        categories={[]} statuses={[]} types={[]} accounts={[]} tags={[]} merchants={[{ id: 4, name: 'Market' }]}
        categoryCodeMap={{}} categoryMap={{}} statusMap={{}} typeMap={{}} accountDetailMap={{}} tagMap={{}}
        selectMode={false} isSelected={false} onDelete={() => {}} onRefresh={() => {}} onExitEdit={() => {}} /></tbody></table>);
      const trigger = screen.getByRole('button', { name: /Merchant/ });
      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({ left: 280, right: 310, top: 400, bottom: 430, width: 30, height: 30, x: 280, y: 400, toJSON: () => ({}) });
      fireEvent.click(trigger);
      const picker = document.querySelector<HTMLElement>('.tie-merchant-picker')!;
      expect(parseFloat(picker.style.left) + parseFloat(picker.style.minWidth)).toBeLessThanOrEqual(308);
      expect(parseFloat(picker.style.top) + parseFloat(picker.style.maxHeight)).toBeLessThanOrEqual(688);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight });
    }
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