import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

import { fetchBudgetPlans } from '../services/budgetService';
import { CatalogService } from '../services/catalogService';
import { fetchDashboardSummary, fetchSpendingByCategory, fetchTimeSeries } from '../services/dashboardService';
import { getPresetRange } from '../utils/dashboardPresets';
import { Dashboard } from './Dashboard';

vi.mock('../services/dashboardService', () => ({ fetchDashboardSummary: vi.fn(), fetchSpendingByCategory: vi.fn(), fetchTimeSeries: vi.fn() }));
vi.mock('../services/budgetService', () => ({ fetchBudgetPlans: vi.fn(), refreshBudgetSnapshot: vi.fn() }));
vi.mock('recharts', () => {
  const Container = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { BarChart: Container, Bar: Container, XAxis: Container, YAxis: Container, CartesianGrid: Container, Tooltip: Container, ResponsiveContainer: Container, PieChart: Container, Pie: Container, Cell: Container, Legend: Container };
});

const { start } = getPresetRange('this-month');
const month = start.slice(0, 7);

beforeEach(() => {
  vi.mocked(fetchBudgetPlans).mockResolvedValue([]);
  vi.mocked(fetchDashboardSummary).mockResolvedValue({ totalIncome: 1000, totalExpenses: -200, totalInvestments: 0, net: 800, savingsRate: 80, transactionCount: 4 });
  vi.mocked(fetchSpendingByCategory).mockResolvedValue([]);
  vi.mocked(fetchTimeSeries).mockResolvedValue([{ period: month, income: 1000, expenses: -200, net: 800 }]);
  vi.spyOn(CatalogService, 'fetchStatuses').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchAccounts').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchMerchants').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchCategories').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchTypes').mockResolvedValue([]);
  vi.spyOn(CatalogService, 'fetchTags').mockResolvedValue([{ id: 1, name: 'casa' }, { id: 2, name: 'viaje' }]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('shows how much of the period belongs to each highlighted tag, first day included', async () => {
  render(<Dashboard token="test" onUnauthorized={vi.fn()} transactions={[
    { id: 1, bookingDate: `${start}T00:00:00`, amount: -50, tagIds: [1, 2], description: 'Primer día' },
    { id: 2, bookingDate: `${start}T00:00:00`, amount: -30, tagIds: [1] },
    { id: 3, bookingDate: `${start}T00:00:00`, amount: 100, tagIds: [2] },
    { id: 4, bookingDate: '2001-01-01T00:00:00', amount: -999, tagIds: [1] },
  ]} />);

  fireEvent.click(await screen.findByRole('button', { name: 'Resaltar etiquetas' }));
  fireEvent.click(await screen.findByRole('checkbox', { name: '#casa' }));
  fireEvent.click(screen.getByRole('checkbox', { name: '#viaje' }));

  const list = within(screen.getByRole('list', { name: 'Peso de cada etiqueta' })).getAllByRole('listitem');
  expect(list.map(item => item.textContent!.replace(/\s/g, ' '))).toEqual([
    '#casa80,00 €, 40 % de los gastos',
    '#viaje50,00 €, 25 % de los gastos · 100,00 €, 10 % de los ingresos',
  ]);
  expect(screen.getByText('Primer día')).toBeTruthy();
});
