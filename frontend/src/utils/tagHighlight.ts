import type { Transaction } from '../types/banking';
import { classifyTransaction } from './yearComparison';

/** Green and coral are left out: they already mean income and expenses. */
const TAG_COLORS = [1, 2, 3, 7, 6, 8].map(slot => `var(--series-${slot})`);
export const MAX_TAGS = TAG_COLORS.length;

export type TagColor = { id: number; color: string };

/** Applies a new selection: tags that stay keep their colour, new ones take the first free one. */
export function assignTagColors(current: TagColor[], ids: number[]): TagColor[] {
  const next = current.filter(tag => ids.includes(tag.id));
  for (const id of ids) {
    if (next.some(tag => tag.id === id)) continue;
    const color = TAG_COLORS.find(candidate => !next.some(tag => tag.color === candidate));
    if (color) next.push({ id, color });
  }
  return next;
}

/** Movements that carry exactly these highlighted tags, so segments never overlap and can be stacked. */
export type TagSegment = { key: string; tagIds: number[]; items: Transaction[] };

export type TagGroups = {
  /** Every movement that carries the tag; a movement can be in several groups. */
  byTag: Map<number, Transaction[]>;
  /** One per tag, followed by one per combination of tags found. */
  segments: TagSegment[];
};

export function groupByTags(transactions: Transaction[], tagIds: number[]): TagGroups {
  const byTag = new Map<number, Transaction[]>(tagIds.map(id => [id, []]));
  const segments = new Map<string, TagSegment>(tagIds.map(id => [String(id), { key: String(id), tagIds: [id], items: [] }]));
  for (const tx of transactions) {
    const own = tagIds.filter(id => tx.tagIds?.includes(id));
    own.forEach(id => byTag.get(id)!.push(tx));
    if (own.length === 0) continue;
    const key = own.join('-');
    if (!segments.has(key)) segments.set(key, { key, tagIds: own, items: [] });
    segments.get(key)!.items.push(tx);
  }
  return { byTag, segments: [...segments.values()].sort((a, b) => a.tagIds.length - b.tagIds.length) };
}

export type PeriodFlow = { income: number; expense: number };

/** Income and expenses per month ("YYYY-MM"), with the same rules as the dashboard time series. */
export function monthlyFlow(
  transactions: Transaction[],
  typeMap: Record<number, string>,
  categoryCodeMap: Record<number, string>,
): Record<string, PeriodFlow> {
  const result: Record<string, PeriodFlow> = {};
  for (const tx of transactions) {
    const kind = classifyTransaction(
      tx,
      tx.typeId != null ? typeMap[tx.typeId] ?? '' : '',
      tx.categoryId != null ? categoryCodeMap[tx.categoryId] ?? '' : '',
    );
    if (!tx.bookingDate || (kind !== 'income' && kind !== 'expense')) continue;
    const flow = result[tx.bookingDate.slice(0, 7)] ??= { income: 0, expense: 0 };
    flow[kind] = Math.round((flow[kind] + Math.abs(tx.amount ?? 0)) * 100) / 100;
  }
  return result;
}

/** What is left of a bar once its segments are taken out. */
export const remainder = (total: number, segments: number[]) =>
  Math.max(0, Math.round((total - segments.reduce((sum, value) => sum + value, 0)) * 100) / 100);

const percent = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 1 });
export const share = (part: number, total: number) => (total > 0 ? percent.format(part / total) : '—');
