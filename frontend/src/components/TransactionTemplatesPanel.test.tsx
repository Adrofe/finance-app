import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { TransactionTemplatesPanel } from './TransactionTemplatesPanel';
import { CreateTransactionModal } from './CreateTransactionModal';
import { CatalogService } from '../services/catalogService';
import * as transactionsService from '../services/transactionsService';
import { deleteTransactionTemplate, fetchTransactionTemplates, saveTransactionTemplate } from '../services/transactionTemplatesService';
import type { TransactionTemplate } from '../types/banking';

vi.mock('../services/transactionTemplatesService', () => ({ fetchTransactionTemplates: vi.fn(), saveTransactionTemplate: vi.fn(), deleteTransactionTemplate: vi.fn() }));

const templates: TransactionTemplate[] = [
  { id: 1, name: 'Alquiler', mode: 'EXPENSE', amount: -800, sourceAccountId: 1, categoryId: 1, description: 'Alquiler mensual', tagIds: [] },
  { id: 2, name: 'Teléfono', mode: 'EXPENSE', amount: -20, categoryId: 3, tagIds: [] },
];

beforeEach(() => {
  vi.mocked(fetchTransactionTemplates).mockResolvedValue(templates);
  vi.spyOn(CatalogService, 'fetchCategories').mockResolvedValue([
    { id: 1, name: 'Hogar', code: 'HOME' }, { id: 2, name: 'Servicios', code: 'SERV' }, { id: 3, name: 'Teléfono', code: 'SERV.PHONE', parentId: 2, parentName: 'Servicios' },
  ]);
  vi.spyOn(CatalogService, 'fetchAccounts').mockResolvedValue([{ id: 1, name: 'Cuenta principal', currency: 'EUR', isActive: true }]);
  vi.spyOn(CatalogService, 'fetchStatuses').mockResolvedValue([{ id: 1, code: 'BOOKED', description: '' }]);
  vi.spyOn(CatalogService, 'fetchTypes').mockResolvedValue([{ id: 1, name: 'EXPENSE', description: '' }, { id: 2, name: 'TRANSFER', description: '' }]);
  vi.spyOn(CatalogService, 'fetchTags').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchMerchants').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchTaxTypes').mockResolvedValue([]);
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); });

describe('transaction templates', () => {
  it('groups and filters templates by parent category', async () => {
    render(<TransactionTemplatesPanel token="test" />);
    await screen.findByText('Alquiler');
    expect(within(screen.getByRole('region', { name: 'Hogar' })).getByText('Alquiler')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: '2' } });
    expect(screen.queryByText('Alquiler')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Servicios' })).getByText('Teléfono')).toBeTruthy();
  });

  it('creates a template without creating a transaction', async () => {
    vi.mocked(saveTransactionTemplate).mockResolvedValue({ id: 3, name: 'Electricidad', mode: 'EXPENSE', amount: -65, categoryId: 1, tagIds: [] });
    const createTransaction = vi.spyOn(transactionsService, 'createTransaction');
    render(<TransactionTemplatesPanel token="test" />);
    await screen.findByText('Alquiler');
    fireEvent.click(screen.getByRole('button', { name: '+ Nueva plantilla' }));
    const modal = within(await screen.findByRole('dialog', { name: 'Nueva plantilla' }));
    fireEvent.change(modal.getByLabelText(/Nombre de la plantilla/), { target: { value: 'Electricidad' } });
    fireEvent.change(modal.getByLabelText('Cantidad'), { target: { value: '65' } });
    fireEvent.click(modal.getByRole('button', { name: 'Categoría' }));
    fireEvent.click(modal.getByRole('button', { name: /Hogar/ }));
    fireEvent.click(modal.getByRole('button', { name: 'Guardar plantilla' }));
    await waitFor(() => expect(saveTransactionTemplate).toHaveBeenCalledWith('test', expect.objectContaining({ name: 'Electricidad', mode: 'EXPENSE', amount: -65, categoryId: 1 }), undefined));
    expect(createTransaction).not.toHaveBeenCalled();
    expect(await screen.findByText('Electricidad')).toBeTruthy();
  });

  it('can save a transfer template without an amount or accounts', async () => {
    vi.mocked(saveTransactionTemplate).mockResolvedValue({ id: 3, name: 'Ahorro', mode: 'TRANSFER', amount: null, tagIds: [] });
    render(<TransactionTemplatesPanel token="test" />);
    await screen.findByText('Alquiler');
    fireEvent.click(screen.getByRole('button', { name: '+ Nueva plantilla' }));
    const modal = within(await screen.findByRole('dialog', { name: 'Nueva plantilla' }));
    fireEvent.change(modal.getByLabelText(/Nombre de la plantilla/), { target: { value: 'Ahorro' } });
    fireEvent.click(modal.getByRole('button', { name: 'Transferencia' }));
    expect(modal.queryByLabelText(/Fecha/)).toBeNull();
    fireEvent.click(modal.getByRole('button', { name: 'Guardar plantilla' }));
    await waitFor(() => expect(saveTransactionTemplate).toHaveBeenCalledWith('test', expect.objectContaining({ name: 'Ahorro', mode: 'TRANSFER', amount: null, sourceAccountId: undefined, destinationAccountId: undefined }), undefined));
  });

  it('uses a template with an editable amount without changing the saved template', async () => {
    const createTransaction = vi.spyOn(transactionsService, 'createTransaction').mockResolvedValue({ id: 90 });
    render(<TransactionTemplatesPanel token="test" />);
    const row = (await screen.findByText('Alquiler')).closest('.templates-row')!;
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Utilizar' }));
    const modal = within(await screen.findByRole('dialog', { name: 'Usar Alquiler' }));
    const amount = modal.getByLabelText(/Cantidad/) as HTMLInputElement;
    expect(amount.value).toBe('800');
    fireEvent.change(amount, { target: { value: '825' } });
    fireEvent.click(modal.getByRole('button', { name: 'Crear Transacción' }));
    await waitFor(() => expect(createTransaction).toHaveBeenCalledWith('test', expect.objectContaining({ amount: -825, sourceAccountId: 1, categoryId: 1, description: 'Alquiler mensual' })));
    expect(saveTransactionTemplate).not.toHaveBeenCalled();
    expect(row.textContent).toContain('800');
  });

  it('updates the stored template only when its editor is saved', async () => {
    vi.mocked(saveTransactionTemplate).mockResolvedValue({ ...templates[0], amount: -900 });
    render(<TransactionTemplatesPanel token="test" />);
    const row = (await screen.findByText('Alquiler')).closest('.templates-row')!;
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Editar' }));
    const modal = within(await screen.findByRole('dialog', { name: 'Editar plantilla' }));
    fireEvent.change(modal.getByLabelText('Cantidad'), { target: { value: '900' } });
    fireEvent.click(modal.getByRole('button', { name: 'Guardar plantilla' }));
    await waitFor(() => expect(saveTransactionTemplate).toHaveBeenCalledWith('test', expect.objectContaining({ name: 'Alquiler', amount: -900 }), 1));
    await waitFor(() => expect(row.textContent).toContain('900'));
  });

  it('opens a transfer template in transfer mode and requires active accounts', async () => {
    vi.mocked(fetchTransactionTemplates).mockResolvedValue([{ id: 5, name: 'Ahorro', mode: 'TRANSFER', amount: -50, sourceAccountId: 1, destinationAccountId: 2, tagIds: [] }]);
    render(<TransactionTemplatesPanel token="test" />);
    const row = (await screen.findByText('Ahorro')).closest('.templates-row')!;
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Utilizar' }));
    const modal = within(await screen.findByRole('dialog', { name: 'Usar Ahorro' }));
    expect(modal.getByRole('button', { name: 'Transferencia' }).getAttribute('aria-pressed')).toBe('true');
    expect((modal.getByLabelText(/Cantidad/) as HTMLInputElement).value).toBe('50');
    expect((modal.getByRole('button', { name: 'Crear transferencia' }) as HTMLButtonElement).disabled).toBe(true);
    expect(modal.getByText('Selecciona una cuenta activa disponible.')).toBeTruthy();
  });

  it('loads a saved template in the ordinary transaction dialog', async () => {
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cargar plantilla' }));
    fireEvent.change(await screen.findByLabelText('Plantilla'), { target: { value: '1' } });
    expect((screen.getByLabelText(/Cantidad/) as HTMLInputElement).value).toBe('800');
    expect(screen.getByRole('button', { name: /Cuenta Origen/ }).textContent).toContain('Cuenta principal');
    expect(screen.getByRole('button', { name: 'Categoría' }).textContent).toContain('Hogar');
    expect((screen.getByLabelText('Descripción') as HTMLTextAreaElement).value).toBe('Alquiler mensual');
  });

  it('keeps unsaved transaction values when template replacement is cancelled', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} />);
    const amount = await screen.findByLabelText(/Cantidad/) as HTMLInputElement;
    fireEvent.change(amount, { target: { value: '33' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cargar plantilla' }));
    fireEvent.change(await screen.findByLabelText('Plantilla'), { target: { value: '1' } });
    expect(amount.value).toBe('33');
    expect(screen.getByLabelText('Plantilla')).toBeTruthy();
  });

  it('confirms before leaving an unfinished transaction for template management', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const manage = vi.fn();
    render(<CreateTransactionModal accessToken="test" onClose={() => {}} onSuccess={() => {}} onManageTemplates={manage} />);
    fireEvent.change(await screen.findByLabelText(/Cantidad/), { target: { value: '33' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cargar plantilla' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Gestionar plantillas' }));
    expect(manage).not.toHaveBeenCalled();
    expect((screen.getByLabelText(/Cantidad/) as HTMLInputElement).value).toBe('33');
  });

  it('deletes only after confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.mocked(deleteTransactionTemplate).mockResolvedValue();
    render(<TransactionTemplatesPanel token="test" />);
    const row = (await screen.findByText('Alquiler')).closest('.templates-row')!;
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Eliminar' }));
    expect(deleteTransactionTemplate).not.toHaveBeenCalled();
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(deleteTransactionTemplate).toHaveBeenCalledWith('test', 1));
    await waitFor(() => expect(screen.queryByText('Alquiler')).toBeNull());
  });
});