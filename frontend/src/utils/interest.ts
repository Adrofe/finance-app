import type { Transaction } from '../types/banking';

/** Banking category of the interest of savings accounts, and the tax type withheld from it. */
export const INTEREST_CATEGORY = 'INC.INT';
export const INTEREST_TAX_TYPE = 'INTEREST_TAX';

export type InterestAmounts = { gross: number; withholding: number; net: number };

export type AccountInterest = InterestAmounts & {
  accountId: number;
  currency: string;
  /** Latest year first. */
  years: (InterestAmounts & { year: string })[];
};

/** Interest of each account, the one that has paid most first. `taxes` has the tax withheld by transaction. */
export function interestByAccount(transactions: Transaction[], interestCategoryId: number | undefined, taxes: Map<number, number>): AccountInterest[] {
  const accounts = new Map<number, AccountInterest>();
  transactions.forEach(item => {
    if (interestCategoryId == null || item.categoryId !== interestCategoryId || item.sourceAccountId == null) return;
    const net = item.amount ?? 0;
    const withholding = taxes.get(item.id ?? -1) ?? 0;
    const year = item.bookingDate?.slice(0, 4) ?? '';

    const account = accounts.get(item.sourceAccountId)
      ?? { accountId: item.sourceAccountId, currency: item.currency || 'EUR', gross: 0, withholding: 0, net: 0, years: [] };
    accounts.set(item.sourceAccountId, account);
    let ofYear = account.years.find(entry => entry.year === year);
    if (!ofYear) {
      ofYear = { year, gross: 0, withholding: 0, net: 0 };
      account.years.push(ofYear);
    }
    [account, ofYear].forEach(total => {
      total.gross += net + withholding;
      total.withholding += withholding;
      total.net += net;
    });
  });
  accounts.forEach(account => account.years.sort((left, right) => right.year.localeCompare(left.year)));
  return [...accounts.values()].sort((left, right) => right.net - left.net);
}
