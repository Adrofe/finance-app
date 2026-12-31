import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BatchTransactionModal } from './BatchTransactionModal';
import { CatalogService } from '../services/catalogService';
import { createTransaction } from '../services/transactionsService';
import { fetchTransactionTemplates } from '../services/transactionTemplatesService';

vi.mock('../services/catalogService', () => ({
  CatalogService: {
    fetchAccounts: vi.fn().mockResolvedValue([{ id: 1, name: 'Cuenta corriente', currency: 'EUR', isActive: true }]),
    fetchCategories: vi.fn().mockResolvedValue([{ id: 2, name: 'Alimentación' }]),
    fetchTaxTypes: vi.fn().mockResolvedValue([]),
    fetchTypes: vi.fn().mockResolvedValue([{ id: 1, name: 'EXPENSE' }, { id: 2, name: 'INCOME' }]),
    fetchTags: vi.fn().mockResolvedValue([{ id: 3, name: 'Mensual' }]),
    fetchMerchants: vi.fn().mockResolvedValue([{ id: 4, name: 'Supermercado' }]),
    saveTransactionTax: vi.fn(),
  },
}));

vi.mock('../services/transactionsService', () => ({ createTransaction: vi.fn() }));

vi.mock('../services/transactionTemplatesService', () => ({
  fetchTransactionTemplates: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('BatchTransactionModal', () => {
  it('adds a custom row populated from an income or expense template and excludes transfers', async () => {
    vi.mocked(fetchTransactionTemplates).mockResolvedValue([
      {
        id: 1, name: 'Compra semanal', mode: 'EXPENSE', amount: -42.5,
        categoryId: 2, merchantId: 4, description: 'Compra supermercado', tagIds: [3],
      },
      {
        id: 2, name: 'Traspaso', mode: 'TRANSFER', amount: -10, tagIds: [],
      },
    ]);

    render(<BatchTransactionModal accessToken="test" onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Personalizado/ }));

    await screen.findByRole('option', { name: /Compra semanal/ });
    const templateSelect = screen.getByLabelText('Plantilla');
    expect(within(templateSelect).queryByRole('option', { name: /Traspaso/ })).toBeNull();
    fireEvent.change(templateSelect, { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Añadir plantilla' }));

    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect((within(rows[2]).getByPlaceholderText('Descripción…') as HTMLInputElement).value).toBe('Compra supermercado');
    expect((within(rows[2]).getAllByRole('spinbutton')[0] as HTMLInputElement).value).toBe('-42.5');
    expect(within(rows[2]).getByText('Alimentación')).toBeTruthy();
    expect(within(rows[2]).getByText('Supermercado')).toBeTruthy();
    expect(within(rows[2]).getByText('Mensual')).toBeTruthy();
  });

  it.each(['mass', 'flex'])('fills in the tax of interest until it is changed by hand (%s)', async mode => {
    vi.mocked(fetchTransactionTemplates).mockResolvedValue([]);
    vi.mocked(CatalogService.fetchCategories).mockResolvedValueOnce([{ id: 2, name: 'Alimentación' }, { id: 5, name: 'Interest', code: 'INC.INT' }]);
    vi.mocked(CatalogService.fetchTaxTypes).mockResolvedValueOnce([{ id: 7, code: 'INTEREST_TAX', name: 'Retención intereses' }]);
    vi.mocked(createTransaction).mockResolvedValue({ id: 99 });
    const { container } = render(<BatchTransactionModal accessToken="test" onClose={() => {}} />);
    await screen.findByRole('option', { name: 'Retención intereses' });
    if (mode === 'flex') fireEvent.click(screen.getByRole('button', { name: /Personalizado/ }));
    fireEvent.click(container.querySelector('.btm-dropdown-trigger')!);
    fireEvent.click(screen.getByText('Cuenta corriente'));

    const inputs = () => within(screen.getByRole('table')).getAllByRole('spinbutton') as HTMLInputElement[];
    fireEvent.change(inputs()[0], { target: { value: '81' } });
    expect(inputs()[1].value).toBe('');
    fireEvent.click(container.querySelector('.btm-cell-picker-btn')!);
    fireEvent.click(await screen.findByText('Interest'));
    expect(inputs()[1].value).toBe('19');
    fireEvent.change(inputs()[0], { target: { value: '8.1' } });
    expect(inputs()[1].value).toBe('1.9');

    const save = () => fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    save();
    await waitFor(() => expect(CatalogService.saveTransactionTax).toHaveBeenCalledWith('test', 99, expect.objectContaining({ grossAmount: 10, taxAmount: 1.9, taxTypeId: 7 })));

    vi.mocked(CatalogService.saveTransactionTax).mockClear();
    vi.mocked(createTransaction).mockClear();
    await screen.findByText(/1 transacciones guardadas/);
    fireEvent.change(inputs()[0], { target: { value: '5' } });
    if (mode === 'mass') fireEvent.change(inputs()[1], { target: { value: '0' } });
    save();
    await waitFor(() => expect(createTransaction).toHaveBeenCalledTimes(1));
    expect(CatalogService.saveTransactionTax).not.toHaveBeenCalled();
  });

  it('shows an error and retry action when templates cannot be loaded', async () => {
    vi.mocked(fetchTransactionTemplates).mockRejectedValueOnce(new Error('Network error'));

    render(<BatchTransactionModal accessToken="test" onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Personalizado/ }));

    expect((await screen.findByRole('alert')).textContent).toContain('No se pudieron cargar las plantillas.');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(CatalogService.fetchAccounts).toHaveBeenCalled();
  });
});
