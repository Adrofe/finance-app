import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

import { CatalogService } from '../services/catalogService';
import type { Transaction } from '../types/banking';
import { YearComparison } from './YearComparison';

vi.mock('recharts', () => {
  const Container = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { BarChart: Container, Bar: Container, XAxis: Container, YAxis: Container, CartesianGrid: Container, Tooltip: Container, ResponsiveContainer: Container, Legend: Container, LabelList: Container, ReferenceLine: Container, Text: Container };
});

const transactions: Transaction[] = [
  { id: 1, bookingDate: '2023-05-01', amount: -100, categoryId: 11, typeId: 1, currency: 'EUR' },
  { id: 2, bookingDate: '2024-05-01', amount: -150, categoryId: 11, tagIds: [1, 2], typeId: 1, currency: 'EUR' },
  { id: 3, bookingDate: '2024-05-02', amount: -40, categoryId: 12, tagIds: [1], typeId: 1, currency: 'EUR' },
  { id: 4, bookingDate: '2024-05-03', amount: -70, categoryId: 20, typeId: 1, currency: 'EUR' },
  { id: 5, bookingDate: '2024-05-04', amount: 900, categoryId: 31, typeId: 2, currency: 'EUR' },
];

beforeEach(() => {
  vi.spyOn(CatalogService, 'fetchStatuses').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchAccounts').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchTags').mockResolvedValue([{ id: 1, name: 'casa' }, { id: 2, name: 'viaje' }]);
  vi.spyOn(CatalogService, 'fetchMerchants').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchTypes').mockResolvedValue([{ id: 1, name: 'EXPENSE', description: '' }, { id: 2, name: 'INCOME', description: '' }]);
  vi.spyOn(CatalogService, 'fetchCategories').mockResolvedValue([
    { id: 10, name: 'Comida', code: 'FOOD' },
    { id: 11, name: 'Supermercado', code: 'FOOD.SUP', parentId: 10 },
    { id: 12, name: 'Restaurantes', code: 'FOOD.REST', parentId: 10 },
    { id: 20, name: 'Hogar', code: 'DWELL' },
    { id: 30, name: 'Trabajo', code: 'INC' },
    { id: 31, name: 'Nómina', code: 'INC.SAL', parentId: 30 },
  ]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const setup = async () => {
  render(<YearComparison token="test" transactions={transactions} loading={false} error="" />);
  await screen.findByRole('region', { name: 'Gastos por categoría' });
};

/** Row label and figures of the category table, without currency signs. */
const rows = (name = 'Gastos por categoría') =>
  within(screen.getByRole('region', { name })).getAllByRole('row').slice(1).map(row =>
    [within(row).getByRole('rowheader'), ...within(row).getAllByRole('cell')].map(cell => cell.textContent!.replace(/\s/g, ' ')));

describe('YearComparison', () => {
  it('starts by comparing every parent category across the years', async () => {
    await setup();
    const table = rows();
    expect(table.map(row => row[0])).toEqual([expect.stringContaining('Comida'), expect.stringContaining('Hogar'), 'Total seleccionado']);
    expect(table[0].slice(1)).toEqual(['100,00 €', '190,00 €', '+90,00 €+90,0 %']);
    expect(table[1].slice(1)).toEqual(['—', '70,00 €', '+70,00 €']);
  });

  it('compares exactly the chosen parents and subcategories', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Ninguna' }));
    expect(screen.getByText('Marca una o varias categorías para compararlas.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Desplegar Comida' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Supermercado (Comida)' }));
    expect(rows().map(row => row[2])).toEqual(['150,00 €', '150,00 €']);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Comida' }));
    expect(rows().map(row => row[2])).toEqual(['190,00 €', '150,00 €', '190,00 €']);
  });

  it('switches to income and keeps the expense selection', async () => {
    await setup();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hogar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ingresos' }));
    expect(rows('Ingresos por categoría')[0].slice(1, 3)).toEqual(['—', '900,00 €']);

    fireEvent.click(screen.getByRole('button', { name: 'Gastos' }));
    expect(rows()).toHaveLength(2);
  });

  it('compares only the chosen years', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: '2023' }));
    expect(rows()[0].slice(1)).toEqual(['190,00 €']);
  });

  it('shows the weight of each highlighted tag in the selected categories', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Resaltar etiquetas' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '#casa' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '#viaje' }));

    const tagRows = () => within(screen.getByRole('table', { name: 'Peso de cada etiqueta en lo seleccionado' })).getAllByRole('row').slice(1)
      .map(row => row.textContent!.replace(/\s/g, ' '));
    expect(tagRows()).toEqual(['#casa—190,00 €73,1 %', '#viaje—150,00 €57,7 %']);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Hogar' }));
    expect(tagRows()).toEqual(['#casa—190,00 €100 %', '#viaje—150,00 €78,9 %']);
  });

  it('finds subcategories from the search box', async () => {
    await setup();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar categoría' }), { target: { value: 'restau' } });
    expect(screen.getByRole('checkbox', { name: 'Restaurantes (Comida)' })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Hogar' })).toBeNull();
  });
});
