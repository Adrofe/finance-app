export type Transaction = {
  id?: number;
  sourceAccountId?: number;
  destinationAccountId?: number;
  bookingDate?: string;
  valueDate?: string;
  amount?: number;
  balanceAfter?: number | null;
  currency?: string;
  description?: string;
  merchantId?: number;
  merchantName?: string;
  categoryId?: number;
  tagIds?: number[];
  externalId?: string;
  statusId?: number;
  typeId?: number;
  linkedTransactionId?: number;
};

export type CreateTransactionRequest = {
  sourceAccountId?: number;
  destinationAccountId?: number;
  bookingDate: string;
  valueDate?: string;
  amount: number;
  currency?: string;
  description?: string;
  merchantId?: number;
  categoryId?: number;
  tagIds?: number[];
  statusId?: number;
  typeId?: number;
};

export type TransactionTemplateMode = 'EXPENSE' | 'INCOME' | 'TRANSFER';
export type TransactionTemplate = {
  id: number;
  name: string;
  mode: TransactionTemplateMode;
  amount: number | null;
  sourceAccountId?: number | null;
  destinationAccountId?: number | null;
  categoryId?: number | null;
  merchantId?: number | null;
  description?: string | null;
  tagIds: number[];
};
export type TransactionTemplateRequest = Omit<TransactionTemplate, 'id'>;

export type AppTab = 'banking' | 'investments' | 'wealth';
export type BankingSubTab = 'dashboard' | 'accounts' | 'transactions' | 'templates' | 'budget' | 'comparison' | 'import' | 'merchants' | 'tags' | 'taxes';

export type BankFormat = 'INTERNAL' | 'SANTANDER' | 'BBVA' | 'ING' | 'IMAGIN';

export type ImportError = {
  rowNumber: number;
  field: string;
  message: string;
  rawValue: string;
};

export type CsvImportResult = {
  totalRows: number;
  successCount: number;
  failedCount: number;
  skippedCount: number;
  errors: ImportError[];
};

export type Merchant = {
  id: number;
  name: string;
  categoryId: number | null;
  categoryName: string | null;
  defaultDescription?: string | null;
};

export type Category = {
  id: number;
  name: string;
  code: string;
  parentId: number | null;
};

export type TaxType = {
  id: number;
  code: string;
  name: string;
  description?: string;
};

export type TransactionTax = {
  id: number;
  transactionId: number;
  grossAmount: number;
  taxAmount: number;
  taxType: TaxType;
  notes?: string;
  bookingDate?: string;
  transactionDescription?: string;
  currency?: string;
};

export type TransactionTaxRequest = {
  grossAmount: number;
  taxAmount: number;
  taxTypeId: number;
  notes?: string;
};
