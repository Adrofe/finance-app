import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import type { BarSeries } from './GroupedBars';
import { GroupedBars } from './GroupedBars';

vi.mock('recharts', () => {
  const Container = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  const BarChart = ({ data, children }: { data: unknown; children?: React.ReactNode }) => <div data-testid="chart" data-rows={JSON.stringify(data)}>{children}</div>;
  const Bar = ({ dataKey, fill }: { dataKey: string; fill: string }) => <i data-testid="bar" title={`${dataKey} ${fill}`} />;
  return { BarChart, Bar, XAxis: Container, YAxis: Container, CartesianGrid: Container, Tooltip: Container, ResponsiveContainer: Container, LabelList: Container, ReferenceLine: () => <i data-testid="zero-line" />, Text: Container };
});

afterEach(cleanup);

const groups = [{ key: '2024', label: '2024' }, { key: '2025', label: '2025' }];
const series: BarSeries[] = [
  { key: 'expense', name: 'Gastos', color: 'coral', rest: { name: 'Resto de gastos', color: 'pink' } },
  { key: 'net', name: 'Neto', color: 'plum', rest: { name: 'Neto', color: 'grey' } },
];
const values: Record<string, Record<string, number>> = { 2024: { expense: 100, net: -40 }, 2025: { expense: 200, net: 10 } };
const amount = (group: string, key: string) => values[group][key];

const rows = () => JSON.parse(screen.getByTestId('chart').dataset.rows!);
const bars = () => screen.getAllByTestId('bar').map(bar => bar.title);

it('draws one bar per series and marks zero when a value is negative', () => {
  render(<GroupedBars groups={groups} series={series} amount={amount} />);

  expect(rows()).toMatchObject([{ group: '2024', expense: 100, net: -40 }, { group: '2025', expense: 200, net: 10 }]);
  expect(bars()).toEqual(['expense coral', 'net plum']);
  expect(screen.getByTestId('zero-line')).toBeTruthy();
  expect(screen.getByText('Gastos')).toBeTruthy();
});

it('splits the bars by tag without changing their total', () => {
  const only = (group: string, value: number) => (g: string, key: string) => (g === group && key === 'expense' ? value : 0);
  render(
    <GroupedBars
      groups={groups}
      series={series}
      amount={amount}
      tagged={{
        highlighted: [{ id: 1, color: 'blue' }, { id: 2, color: 'gold' }],
        tags: [{ name: '#casa', color: 'blue', amount: only('2024', 55) }, { name: '#viaje', color: 'gold', amount: only('2024', 25) }],
        segments: [
          { key: '1', tagIds: [1], amount: only('2024', 30) },
          { key: '2', tagIds: [2], amount: () => 0 },
          { key: '1-2', tagIds: [1, 2], amount: only('2024', 25) },
        ],
      }}
    />,
  );

  expect(rows()).toMatchObject([
    { 'expense_1': 30, 'expense_1-2': 25, expense: 45, net: -40 },
    { 'expense_1': 0, 'expense_1-2': 0, expense: 200, net: 10 },
  ]);
  expect(bars().slice(0, 4)).toEqual(['expense_1 blue', 'expense_2 gold', 'expense_1-2 url(#tags-1-2)', 'expense pink']);
  expect(screen.getByText('Resto de gastos')).toBeTruthy();
});

it('labels the topmost piece, also when a tag takes the whole bar', () => {
  render(
    <GroupedBars
      groups={groups}
      series={[{ ...series[0], shortName: 'G' }]}
      amount={amount}
      tagged={{
        highlighted: [{ id: 1, color: 'blue' }],
        tags: [{ name: '#casa', color: 'blue', amount: () => 100 }],
        segments: [{ key: '1', tagIds: [1], amount: () => 100 }],
      }}
    />,
  );

  expect(rows()).toEqual([
    { group: '2024', expense_1: 100, expense: 0, expense_1_label: 'G' },
    { group: '2025', expense_1: 100, expense: 100, expense_label: 'G' },
  ]);
});
