import axios from 'axios';
import type { ApiResponse } from '../types/api';
import type { TransactionTemplate, TransactionTemplateRequest } from '../types/banking';

const BASE = '/v1/api/transaction-templates';
const headers = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function fetchTransactionTemplates(token: string): Promise<TransactionTemplate[]> {
  const response = await axios.get<ApiResponse<TransactionTemplate[]>>(BASE, { headers: headers(token) });
  return response.data.data ?? [];
}

export async function saveTransactionTemplate(token: string, template: TransactionTemplateRequest, id?: number): Promise<TransactionTemplate> {
  const response = id == null
    ? await axios.post<ApiResponse<TransactionTemplate>>(BASE, template, { headers: headers(token) })
    : await axios.put<ApiResponse<TransactionTemplate>>(`${BASE}/${id}`, template, { headers: headers(token) });
  return response.data.data;
}

export async function deleteTransactionTemplate(token: string, id: number): Promise<void> {
  await axios.delete(`${BASE}/${id}`, { headers: headers(token) });
}