import type { TransactionCategory } from '../services/catalogService';
import type { Transaction } from '../types/banking';

export type FlowKind = 'expense' | 'income' | 'investment';

/** Absolute amounts keyed by year. */
export type YearTotals = Record<number, number>;

export type CategoryNode = {
  key: string;
  name: string;
  code: string;
  parentName?: string;
  totals: YearTotals;
  children: CategoryNode[];
};

export type YearComparison = {
  /** Years with movements, oldest first. */
  years: number[];
  totals: Record<FlowKind, YearTotals>;
  nodes: Record<FlowKind, CategoryNode[]>;
};

export const UNCATEGORISED_KEY = 'none';

const isSavingsCode = (code: string) => code === 'SAV' || code.startsWith('SAV.');

/** Same rules as the banking dashboard: transfers are ignored and savings are kept apart from expenses. */
export function classifyTransaction(tx: Transaction, typeName: string, categoryCode: string): FlowKind | null {
  const amount = tx.amount ?? 0;
  if (amount === 0 || typeName.toUpperCase() === 'TRANSFER') return null;
  if (amount > 0) return 'income';
  return isSavingsCode(categoryCode.toUpperCase()) ? 'investment' : 'expense';
}

function add(totals: YearTotals, year: number, amount: number) {
  // Round to cents on every step so long sums do not drift
  totals[year] = Math.round(((totals[year] ?? 0) + amount) * 100) / 100;
}

/**
 * Groups movements by flow, parent category, subcategory and year.
 * @param untilMonthDay optional "MM-DD": only counts each year up to that day (inclusive).
 */
export function buildYearComparison(
  transactions: Transaction[],
  categories: TransactionCategory[],
  typeMap: Record<number, string>,
  untilMonthDay?: string,
): YearComparison {
  const byId = new Map(categories.map(category => [category.id, category]));
  const years = new Set<number>();
  const totals: YearComparison['totals'] = { expense: {}, income: {}, investment: {} };
  const parents: Record<FlowKind, Map<string, CategoryNode>> = { expense: new Map(), income: new Map(), investment: new Map() };

  for (const tx of transactions) {
    const year = Number(tx.bookingDate?.slice(0, 4));
    if (!year) continue;
    const category = tx.categoryId != null ? byId.get(tx.categoryId) : undefined;
    const kind = classifyTransaction(tx, tx.typeId != null ? typeMap[tx.typeId] ?? '' : '', category?.code ?? '');
    if (!kind) continue;
    years.add(year);

    const parent = category?.parentId != null ? byId.get(category.parentId) ?? category : category;
    const parentKey = parent ? String(parent.id) : UNCATEGORISED_KEY;
    let node = parents[kind].get(parentKey);
    if (!node) {
      node = { key: parentKey, name: parent?.name ?? 'Sin categoría', code: parent?.code ?? '', totals: {}, children: [] };
      parents[kind].set(parentKey, node);
    }

    // Movements filed directly under the parent get their own line, so subcategories always add up
    const isOwn = category === parent;
    const childKey = isOwn ? `${parentKey}:own` : String(category!.id);
    let child = node.children.find(item => item.key === childKey);
    if (!child) {
      child = {
        key: childKey,
        name: isOwn ? 'Sin subcategoría' : category!.name,
        code: category?.code ?? '',
        parentName: node.name,
        totals: {},
        children: [],
      };
      node.children.push(child);
    }

    if (untilMonthDay && tx.bookingDate!.slice(5, 10) > untilMonthDay) continue;
    const amount = Math.abs(tx.amount ?? 0);
    add(totals[kind], year, amount);
    add(node.totals, year, amount);
    add(child.totals, year, amount);
  }

  const finish = (map: Map<string, CategoryNode>) => [...map.values()].map(node => ({
    ...node,
    children: node.children.length === 1 && node.children[0].key.endsWith(':own') ? [] : node.children,
  }));

  return {
    years: [...years].sort((a, b) => a - b),
    totals,
    nodes: { expense: finish(parents.expense), income: finish(parents.income), investment: finish(parents.investment) },
  };
}

export const sumYears = (totals: YearTotals, years: number[]) => years.reduce((sum, year) => sum + (totals[year] ?? 0), 0);

/** Orders parents and their subcategories by the amount moved in the given years, largest first. */
export function sortNodes(nodes: CategoryNode[], years: number[]): CategoryNode[] {
  return nodes
    .map(node => ({ ...node, children: sortNodes(node.children, years) }))
    .sort((a, b) => sumYears(b.totals, years) - sumYears(a.totals, years) || a.name.localeCompare(b.name));
}

/** Total of the selection per year. A subcategory is not counted again when its parent is selected too. */
export function selectionTotals(nodes: CategoryNode[], selected: ReadonlySet<string>, years: number[]): YearTotals {
  const result: YearTotals = {};
  for (const node of nodes) {
    const counted = selected.has(node.key) ? [node] : node.children.filter(child => selected.has(child.key));
    counted.forEach(item => years.forEach(year => add(result, year, item.totals[year] ?? 0)));
  }
  return result;
}
