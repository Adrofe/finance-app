import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BatchTransactionModal } from './BatchTransactionModal';
import { CatalogService } from '../services/catalogService';
import { fetchTransactionTemplates } from '../services/transactionTemplatesService';

vi.mock('../services/catalogService', () => ({
  CatalogService: {
    fetchAccounts: vi.fn().mockResolvedValue([{ id: 1, name: 'Cuenta corriente', currency: 'EUR', isActive: true }]),
    fetchCategories: vi.fn().mockResolvedValue([{ id: 2, name: 'Alimentación' }]),
    fetchTaxTypes: vi.fn().mockResolvedValue([]),
    fetchTypes: vi.fn().mockResolvedValue([{ id: 1, name: 'EXPENSE' }, { id: 2, name: 'INCOME' }]),
    fetchTags: vi.fn().mockResolvedValue([{ id: 3, name: 'Mensual' }]),
    fetchMerchants: vi.fn().mockResolvedValue([{ id: 4, name: 'Supermercado' }]),
  },
}));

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

  it('shows an error and retry action when templates cannot be loaded', async () => {
    vi.mocked(fetchTransactionTemplates).mockRejectedValueOnce(new Error('Network error'));

    render(<BatchTransactionModal accessToken="test" onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Personalizado/ }));

    expect((await screen.findByRole('alert')).textContent).toContain('No se pudieron cargar las plantillas.');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(CatalogService.fetchAccounts).toHaveBeenCalled();
  });
});
