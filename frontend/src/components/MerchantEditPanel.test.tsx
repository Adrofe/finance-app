import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MerchantEditPanel } from './MerchantEditPanel';
import { createMerchant, fetchCategories, fetchMerchants, updateMerchant } from '../services/merchantsService';

vi.mock('../services/merchantsService', () => ({ fetchMerchants: vi.fn(), fetchCategories: vi.fn(), createMerchant: vi.fn(), updateMerchant: vi.fn(), deleteMerchant: vi.fn() }));

beforeEach(() => {
  vi.mocked(fetchMerchants).mockResolvedValue([{ id: 1, name: 'Market', categoryId: 2, categoryName: 'Food', defaultDescription: 'Groceries' }]);
  vi.mocked(fetchCategories).mockResolvedValue([{ id: 2, name: 'Food', code: 'FOOD', parentId: null }]);
});

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe('merchant defaults', () => {
  it('creates a merchant with a category and default description', async () => {
    vi.mocked(createMerchant).mockResolvedValue({ id: 3, name: 'Bakery', categoryId: 2, categoryName: 'Food', defaultDescription: 'Bread' });
    const { container } = render(<MerchantEditPanel token="test" />);
    await screen.findByText('Market');
    const composer = within(container.querySelector('.merchant-card--composer') as HTMLElement);
    fireEvent.change(composer.getByLabelText('Nombre'), { target: { value: 'Bakery' } });
    fireEvent.change(composer.getByLabelText('Descripción por defecto'), { target: { value: 'Bread' } });
    fireEvent.click(composer.getByRole('button', { name: /Seleccionar categoría/ }));
    fireEvent.click(within(container.querySelector('.category-picker-dialog') as HTMLElement).getByText('Food'));
    fireEvent.click(composer.getByRole('button', { name: 'Añadir merchant' }));
    await waitFor(() => expect(createMerchant).toHaveBeenCalledWith('test', { name: 'Bakery', categoryId: 2, defaultDescription: 'Bread' }));
    expect(await screen.findByText('Bread')).toBeTruthy();
  });

  it('edits and clears an existing default description', async () => {
    vi.mocked(updateMerchant).mockResolvedValue({ id: 1, name: 'Market', categoryId: 2, categoryName: 'Food', defaultDescription: null });
    render(<MerchantEditPanel token="test" />);
    const card = (await screen.findByText('Market')).closest('article')!;
    expect(within(card).getByText('Groceries')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Editar' }));
    fireEvent.change(within(card).getByLabelText('Descripción por defecto'), { target: { value: '' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(updateMerchant).toHaveBeenCalledWith('test', 1, { name: 'Market', categoryId: 2, defaultDescription: '' }));
    expect(await within(card).findByText('Sin descripción')).toBeTruthy();
  });
});