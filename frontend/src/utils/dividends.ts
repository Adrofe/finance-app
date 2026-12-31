import type { Transaction } from '../types/banking';
import type { Dividend, InvestmentInstrument } from '../types/investments';

const DEFAULT_WITHHOLDING_PCT = 19;

const toCents = (amount: number) => Math.round(amount * 100);

/** Tax for a net or a gross amount. Same rounding as the backend: half a cent goes up. */
export const defaultWithholding = (amount: number, isNet: boolean) =>
  Math.round(toCents(amount) * DEFAULT_WITHHOLDING_PCT / (isNet ? 100 - DEFAULT_WITHHOLDING_PCT : 100)) / 100;

/** The three amounts from the net or the gross one, with 19 % of tax unless another is given. */
export function dividendAmounts(amount: number, isNet: boolean, withholding = defaultWithholding(amount, isNet)) {
  const other = (toCents(amount) + (isNet ? 1 : -1) * toCents(withholding)) / 100;
  return isNet ? { gross: other, withholding, net: amount } : { gross: amount, withholding, net: other };
}

/** Net dividends in EUR of each instrument. */
export function dividendsByInstrument(dividends: Dividend[]): Map<number, number> {
  const totals = new Map<number, number>();
  dividends.forEach(item => totals.set(item.instrumentId, (totals.get(item.instrumentId) ?? 0) + item.netAmountEur));
  return totals;
}

/** Net dividends in EUR per year, without gaps between the first and the last one. */
export function dividendsByYear(dividends: Dividend[]): { year: string; net: number }[] {
  if (dividends.length === 0) return [];
  const years = dividends.map(item => Number(item.paymentDate.slice(0, 4)));
  const first = Math.min(...years);
  return Array.from({ length: Math.max(...years) - first + 1 }, (_, index) => ({
    year: String(first + index),
    net: dividends.reduce((sum, item, i) => (years[i] === first + index ? sum + item.netAmountEur : sum), 0),
  }));
}

/** Income that can be linked to a dividend: not an expense, a transfer or interest, and not linked yet. */
export function linkableIncome(transactions: Transaction[], dividends: Dividend[], interestCategoryId?: number): Transaction[] {
  const linked = new Set(dividends.map(item => item.transactionId));
  return transactions.filter(item => item.id != null && !linked.has(item.id) && (item.amount ?? 0) > 0
    && item.destinationAccountId == null && item.linkedTransactionId == null
    && (interestCategoryId == null || item.categoryId !== interestCategoryId));
}

export const looksLikeDividend = (transaction: Transaction, dividendCategoryId?: number) =>
  (dividendCategoryId != null && transaction.categoryId === dividendCategoryId) || /dividend/i.test(transaction.description ?? '');

export type BankingMismatch = 'deleted' | 'changed' | null;

/** Whether the transaction was edited or deleted in banking after saving the dividend. */
export function bankingMismatch(dividend: Dividend, transaction: Transaction | undefined): BankingMismatch {
  if (!transaction) return 'deleted';
  const same = toCents(transaction.amount ?? 0) === toCents(dividend.netAmount)
    && transaction.bookingDate?.slice(0, 10) === dividend.paymentDate
    && transaction.sourceAccountId === dividend.accountId;
  return same ? null : 'changed';
}

const wordsOf = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

const GENERIC_WORDS = new Set(['banco', 'bank', 'fondo', 'fund', 'group', 'grupo', 'corp', 'company', 'acciones', 'dividend', 'dividendo', 'dividendos', 'global', 'world']);

/** Instrument whose symbol or name appears in the description, if only one fits best. */
export function suggestInstrument(description: string | undefined, instruments: InvestmentInstrument[]): InvestmentInstrument | undefined {
  const words = new Set(wordsOf(description ?? ''));
  const scored = instruments
    .map(instrument => {
      const symbol = wordsOf(instrument.symbol)[0] ?? '';
      const nameWords = wordsOf(instrument.name).filter(word => word.length >= 4 && !GENERIC_WORDS.has(word));
      const score = (symbol.length >= 2 && words.has(symbol) ? 1 : 0) + 2 * nameWords.filter(word => words.has(word)).length;
      return { instrument, score };
    })
    .filter(item => item.score > 0)
    .sort((left, right) => right.score - left.score);
  return scored.length > 0 && scored[0].score !== scored[1]?.score ? scored[0].instrument : undefined;
}
