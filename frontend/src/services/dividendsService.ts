import axios from 'axios';
import type { ApiResponse } from '../types/api';
import type { Dividend, DividendDraft, DividendLinkDraft } from '../types/investments';

const DIVIDENDS_BASE = '/v1/api/investments/dividends';

const headers = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function fetchDividends(token: string): Promise<Dividend[]> {
  const res = await axios.get<ApiResponse<Dividend[]>>(DIVIDENDS_BASE, { headers: headers(token) });
  return res.data.data ?? [];
}

/** Also creates the income transaction in banking. */
export async function createDividend(token: string, draft: DividendDraft): Promise<Dividend> {
  const res = await axios.post<ApiResponse<Dividend>>(DIVIDENDS_BASE, draft, { headers: headers(token) });
  return res.data.data;
}

/** Records as a dividend an income that is already in banking. */
export async function linkDividend(token: string, draft: DividendLinkDraft): Promise<Dividend> {
  const res = await axios.post<ApiResponse<Dividend>>(`${DIVIDENDS_BASE}/link`, draft, { headers: headers(token) });
  return res.data.data;
}

export async function updateDividend(token: string, id: number, draft: DividendDraft): Promise<Dividend> {
  const res = await axios.put<ApiResponse<Dividend>>(`${DIVIDENDS_BASE}/${id}`, draft, { headers: headers(token) });
  return res.data.data;
}

/** Deletes its transaction in banking too, unless `keepTransaction` is set. */
export async function deleteDividend(token: string, id: number, keepTransaction: boolean): Promise<void> {
  await axios.delete(`${DIVIDENDS_BASE}/${id}`, { headers: headers(token), params: { keepTransaction } });
}
