import { describe, expect, it } from 'vitest';

import type { Transaction } from '../types/banking';
import { assignTagColors, groupByTags, MAX_TAGS, monthlyFlow, remainder } from './tagHighlight';

describe('tag highlight', () => {
  it('keeps the colour of the tags that stay and never repeats one', () => {
    const three = assignTagColors([], [1, 2, 3]);
    expect(new Set(three.map(tag => tag.color)).size).toBe(3);

    const swapped = assignTagColors(three, [2, 3, 4]);
    expect(swapped.slice(0, 2)).toEqual(three.slice(1));
    expect(swapped[2]).toEqual({ id: 4, color: three[0].color });
    expect(assignTagColors([], Array.from({ length: 10 }, (_, id) => id))).toHaveLength(MAX_TAGS);
  });

  it('puts each movement in a single segment but counts it in every tag it carries', () => {
    const items: Transaction[] = [
      { id: 1, tagIds: [1, 2, 9] }, { id: 2, tagIds: [1] }, { id: 3, tagIds: [2] }, { id: 4, tagIds: [9] }, { id: 5 },
    ];
    const { byTag, segments } = groupByTags(items, [1, 2]);

    expect(byTag.get(1)!.map(tx => tx.id)).toEqual([1, 2]);
    expect(byTag.get(2)!.map(tx => tx.id)).toEqual([1, 3]);
    expect(segments.map(({ key, items: own }) => [key, own.map(tx => tx.id)])).toEqual([['1', [2]], ['2', [3]], ['1-2', [1]]]);
  });

  it('adds income and expenses per month without transfers or savings', () => {
    const items: Transaction[] = [
      { bookingDate: '2025-01-01T00:00:00', amount: -10.1, categoryId: 1, typeId: 1 },
      { bookingDate: '2025-01-31T00:00:00', amount: -20.2, typeId: 1 },
      { bookingDate: '2025-02-01T00:00:00', amount: 100, categoryId: 1, typeId: 2 },
      { bookingDate: '2025-02-02T00:00:00', amount: -50, categoryId: 2, typeId: 1 },
      { bookingDate: '2025-02-03T00:00:00', amount: -70, categoryId: 1, typeId: 3 },
    ];
    expect(monthlyFlow(items, { 1: 'EXPENSE', 2: 'INCOME', 3: 'TRANSFER' }, { 1: 'FOOD', 2: 'SAV.FUNDS' })).toEqual({
      '2025-01': { income: 0, expense: 30.3 },
      '2025-02': { income: 100, expense: 0 },
    });
  });

  it('never returns a negative remainder', () => {
    expect(remainder(100, [30.1, 20.2])).toBe(49.7);
    expect(remainder(10, [12])).toBe(0);
  });
});
