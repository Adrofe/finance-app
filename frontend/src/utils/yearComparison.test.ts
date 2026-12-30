import { describe, expect, it } from 'vitest';

import type { Transaction } from '../types/banking';
import { buildYearComparison, selectionTotals, displayNodes } from './yearComparison';

const categories = [
  { id: 1, name: 'Comida', code: 'FOOD' },
  { id: 2, name: 'Supermercado', code: 'FOOD.SUP', parentId: 1 },
  { id: 3, name: 'Restaurantes', code: 'FOOD.REST', parentId: 1 },
  { id: 4, name: 'Ingresos', code: 'INC' },
  { id: 5, name: 'Nómina', code: 'INC.SAL', parentId: 4 },
  { id: 6, name: 'Ahorro', code: 'SAV' },
  { id: 7, name: 'Fondos', code: 'SAV.FUNDS', parentId: 6 },
  { id: 8, name: 'Impuestos', code: 'TAXES' },
];
const typeMap = { 1: 'EXPENSE', 2: 'INCOME', 3: 'TRANSFER' };

const transactions: Transaction[] = [
  { bookingDate: '2024-03-01T00:00:00', amount: -100.1, categoryId: 2, typeId: 1 },
  { bookingDate: '2024-11-01T00:00:00', amount: -50.2, categoryId: 3, typeId: 1 },
  { bookingDate: '2025-03-01T00:00:00', amount: -120, categoryId: 2, typeId: 1 },
  { bookingDate: '2025-03-02T00:00:00', amount: -30, categoryId: 1, typeId: 1 },
  { bookingDate: '2025-03-03T00:00:00', amount: 12, categoryId: 2, typeId: 2 },
  { bookingDate: '2025-03-04T00:00:00', amount: 2000, categoryId: 5, typeId: 2 },
  { bookingDate: '2025-03-05T00:00:00', amount: -400, categoryId: 7, typeId: 1 },
  { bookingDate: '2025-03-06T00:00:00', amount: -999, categoryId: 2, typeId: 3 },
  { bookingDate: '2025-03-07T00:00:00', amount: -5, typeId: 1 },
  { bookingDate: '2025-03-08T00:00:00', amount: -300, categoryId: 8, typeId: 1 },
];

describe('yearly comparison', () => {
  it('splits income, expenses and savings per year and ignores transfers', () => {
    const { years, totals } = buildYearComparison(transactions, categories, typeMap);

    expect(years).toEqual([2024, 2025]);
    expect(totals.expense).toEqual({ 2024: 150.3, 2025: 455 });
    expect(totals.income).toEqual({ 2025: 2012 });
    expect(totals.investment).toEqual({ 2025: 400 });
  });

  it('rolls subcategories up to their parent and keeps direct and uncategorised movements visible', () => {
    const nodes = displayNodes(buildYearComparison(transactions, categories, typeMap).nodes.expense, [2024, 2025]);

    expect(nodes.map(node => node.name)).toEqual(['Comida', 'Impuestos', 'Sin categoría']);
    expect(nodes[0].totals).toEqual({ 2024: 150.3, 2025: 150 });
    expect(nodes[0].children.map(child => [child.name, child.totals])).toEqual([
      ['Supermercado', { 2024: 100.1, 2025: 120 }],
      ['Restaurantes', { 2024: 50.2 }],
      ['Sin subcategoría', { 2025: 30 }],
    ]);
    expect(nodes[1].children).toEqual([]);
  });

  it('can limit every year to the same day', () => {
    const { years, totals } = buildYearComparison(transactions, categories, typeMap, '03-01');

    expect(years).toEqual([2024, 2025]);
    expect(totals.expense).toEqual({ 2024: 100.1, 2025: 120 });
  });

  it('does not count a subcategory twice when its parent is selected', () => {
    const nodes = buildYearComparison(transactions, categories, typeMap).nodes.expense;

    expect(selectionTotals(nodes, new Set(['1', '2']), [2024, 2025])).toEqual({ 2024: 150.3, 2025: 150 });
    expect(selectionTotals(nodes, new Set(['2', '8']), [2024, 2025])).toEqual({ 2024: 100.1, 2025: 420 });
  });
});
