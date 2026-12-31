import { describe, expect, it } from 'vitest';
import type { Dividend, InvestmentInstrument } from '../types/investments';
import { bankingMismatch, defaultWithholding, dividendAmounts, dividendsByInstrument, dividendsByYear, linkableIncome, looksLikeDividend, suggestInstrument } from './dividends';

const dividend = (overrides: Partial<Dividend>): Dividend => ({
  id: 1, instrumentId: 1, instrumentSymbol: 'ITX', instrumentName: 'Inditex', accountId: 3, transactionId: 500,
  paymentDate: '2025-05-02', grossAmount: 100, withholdingAmount: 19, netAmount: 81, currency: 'EUR', netAmountEur: 81, taxPaid: true,
  ...overrides,
});
const income = { id: 500, sourceAccountId: 3, bookingDate: '2025-05-02T00:00:00', amount: 81 };
const instruments = [
  { id: 1, symbol: 'ITX', name: 'Inditex' }, { id: 2, symbol: 'SAN', name: 'Banco Santander' }, { id: 3, symbol: 'BBVA', name: 'Banco BBVA' },
] as InvestmentInstrument[];

describe('dividends', () => {
  it('rounds the 19 % to cents and works from the gross or the net amount', () => {
    expect(defaultWithholding(12.35, false)).toBe(2.35);
    expect(defaultWithholding(0.5, false)).toBe(0.1); // 0.095
    expect(defaultWithholding(1.5, false)).toBe(0.29); // 0.285
    expect(defaultWithholding(81, true)).toBe(19);
    expect(defaultWithholding(10, true)).toBe(2.35); // 2.3457
    expect(dividendAmounts(100, false, 15)).toEqual({ gross: 100, withholding: 15, net: 85 });
    expect(dividendAmounts(12.35, false)).toEqual({ gross: 12.35, withholding: 2.35, net: 10 });
    expect(dividendAmounts(81, true)).toEqual({ gross: 100, withholding: 19, net: 81 });
  });

  it('totals per instrument and per year, with the years without dividends', () => {
    const items = [dividend({}), dividend({ netAmountEur: 10, paymentDate: '2023-01-31' }), dividend({ instrumentId: 2, netAmountEur: 5 })];
    expect(dividendsByInstrument(items)).toEqual(new Map([[1, 91], [2, 5]]));
    expect(dividendsByYear(items)).toEqual([{ year: '2023', net: 10 }, { year: '2024', net: 0 }, { year: '2025', net: 86 }]);
    expect(dividendsByYear([])).toEqual([]);
  });

  it('offers only income that is not linked yet', () => {
    const others = [
      { ...income, id: 501 }, { ...income, id: 502, amount: -5 }, { ...income, id: 503, destinationAccountId: 4 }, { ...income, id: 504, linkedTransactionId: 9 },
    ];
    expect(linkableIncome([income, ...others], [dividend({})]).map(item => item.id)).toEqual([501]);
    expect(linkableIncome([{ ...income, categoryId: 41 }], [], 41)).toEqual([]);
    expect(looksLikeDividend({ ...income, description: 'Abono DIVIDENDO' })).toBe(true);
    expect(looksLikeDividend({ ...income, categoryId: 40 }, 40)).toBe(true);
    expect(looksLikeDividend(income)).toBe(false);
  });

  it('notices changes made in banking', () => {
    expect(bankingMismatch(dividend({}), income)).toBeNull();
    expect(bankingMismatch(dividend({}), { ...income, amount: 80 })).toBe('changed');
    expect(bankingMismatch(dividend({}), { ...income, bookingDate: '2025-05-03T00:00:00' })).toBe('changed');
    expect(bankingMismatch(dividend({}), undefined)).toBe('deleted');
  });

  it('suggests an instrument only when the description names one', () => {
    expect(suggestInstrument('DIVIDENDO INDITEX SA', instruments)?.id).toBe(1);
    expect(suggestInstrument('Pago SAN cupon', instruments)?.id).toBe(2);
    expect(suggestInstrument('Abono banco', instruments)).toBeUndefined();
    expect(suggestInstrument('Dividendo Inditex y Santander', instruments)).toBeUndefined();
  });
});
