import { describe, expect, it } from 'vitest';
import { interestByAccount } from './interest';

describe('interestByAccount', () => {
  it('adds up gross, tax and net per account and year', () => {
    const income = (id: number, sourceAccountId: number, year: number, amount: number, categoryId = 41) =>
      ({ id, sourceAccountId, bookingDate: `${year}-01-31T00:00:00`, amount, currency: 'EUR', categoryId });
    const items = [income(1, 3, 2025, 81), income(2, 3, 2026, 8.1), income(3, 3, 2026, 5), income(4, 7, 2026, 200), income(5, 3, 2026, 999, 40)];
    const result = interestByAccount(items, 41, new Map([[1, 19], [2, 1.9], [5, 1]]));

    expect(result.map(item => item.accountId)).toEqual([7, 3]);
    expect(result[1]).toMatchObject({ gross: 115, withholding: 20.9 });
    expect(result[1].net).toBeCloseTo(94.1);
    expect(result[1].years).toEqual([
      { year: '2026', gross: 15, withholding: 1.9, net: 13.1 },
      { year: '2025', gross: 100, withholding: 19, net: 81 },
    ]);
    expect(interestByAccount(items, undefined, new Map())).toEqual([]);
  });
});
