export type InvestmentsSubTab = 'dashboard' | 'investments' | 'fifo' | 'dividends' | 'catalog' | 'forex';

/** Amounts are in the currency of the account; gross = net + withholding. */
export type Dividend = {
  id: number;
  instrumentId: number;
  instrumentSymbol: string;
  instrumentName: string;
  accountId: number;
  /** Income transaction in banking. */
  transactionId: number;
  paymentDate: string;
  grossAmount: number;
  withholdingAmount: number;
  netAmount: number;
  currency: string;
  netAmountEur: number;
  taxPaid: boolean;
  notes?: string | null;
};

export type DividendDraft = {
  instrumentId: number;
  accountId: number;
  paymentDate: string;
  /** Net amount when `taxPaid`, gross otherwise. */
  amount: number;
  taxPaid: boolean;
  /** When missing, 19 % of the gross amount; 0 means there was none. */
  withholdingAmount?: number;
  notes?: string;
};

export type DividendLinkDraft = {
  transactionId: number;
  instrumentId: number;
  withholdingAmount?: number;
};

export type InvestmentOperationType = 'BUY' | 'SELL';

export type InvestmentType = {
  id: number;
  code: string;
  name: string;
};

export type CatalogOption = {
  id: number;
  code: string;
  name: string;
};

export type InvestmentInstrument = {
  id: number;
  typeId: number;
  code: string;
  symbol: string;
  name: string;
  market?: string;
  currency: string;
  lastPrice?: number;
  lastPriceSource?: string;
  lastPriceAt?: string;
  scraperUrl?: string;
  finectUrl?: string;
  countryId?: number;
  countryCode?: string;
  countryName?: string;
  regionId?: number;
  regionCode?: string;
  regionName?: string;
  sectorId?: number;
  sectorCode?: string;
  sectorName?: string;
  industryId?: number;
  industryCode?: string;
  industryName?: string;
};

export type AssetClass = 'EQUITY' | 'FIXED_INCOME' | 'COMMODITY' | 'CASH' | 'CRYPTO' | 'OTHER';

export type InvestmentInstrumentExposure = {
  id: number;
  instrumentId: number;
  dimension: 'COUNTRY' | 'REGION' | 'SECTOR' | 'INDUSTRY' | 'MARKET_REGIME' | 'ASSET_CLASS';
  assetClass?: AssetClass;
  countryId?: number;
  regionId?: number;
  sectorId?: number;
  industryId?: number;
  marketRegimeId?: number;
  bucketCode?: string;
  bucketName?: string;
  weightPct: number;
};

export type InvestmentPlatform = {
  id: number;
  code: string;
  name: string;
};

export type InvestmentPosition = {
  id: number;
  tenantId: number;
  typeId: number;
  typeCode?: string;
  typeName?: string;
  name: string;
  instrumentId: number;
  instrumentSymbol?: string;
  instrumentName?: string;
  platformId?: number;
  platformCode?: string;
  platformName?: string;
  currency: string;
  investedAmount: number;
  currentValueManual?: number;
  currentValueCalculated?: number;
  quantity?: number;
  openedAt?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type InvestmentTypeSummary = {
  typeId: number;
  typeCode?: string;
  typeName?: string;
  count: number;
  investedAmount: number;
  currentValue: number;
  pnl: number;
};

export type InvestmentSummary = {
  totalInvested: number;
  totalCurrentValue: number;
  totalPnl: number;
  totalPnlPct: number;
  positions: number;
  byType: InvestmentTypeSummary[];
};

export type OperationFifoLot = {
  buyOperationId: number;
  quantity: number;
  buyUnitPriceEur: number;
  sellUnitPriceEur: number;
  gainLossEur: number;
};

export type InvestmentOperation = {
  id: number;
  investmentId: number;
  tenantId: number;
  type: InvestmentOperationType;
  operationDate: string;
  quantity: number;
  unitPrice: number;
  fees: number;
  totalAmount: number;
  currency: string;
  linkedAccountId?: number;
  linkedTransactionId?: number;
  eurExchangeRate: number;
  totalAmountEur: number;
  notes?: string;
  createdAt?: string;
  fifoLots?: OperationFifoLot[];
};

export type InvestmentOperationDraft = {
  investmentId?: number;
  instrumentId?: number;
  platformId?: number;
  positionName?: string;
  type: InvestmentOperationType;
  operationDate: string;
  quantity: number;
  unitPrice: number;
  fees?: number;
  currency: string;
  linkedAccountId?: number;
  linkedTransactionId?: number;
  notes?: string;
};

export type InvestmentTaxByInstrument = {
  instrumentId: number;
  code?: string;
  symbol?: string;
  name?: string;
  gainLossEur: number;
};

export type InvestmentTaxByCurrency = {
  currency: string;
  gainLossEur: number;
};

export type InvestmentTaxSummary = {
  tenantId: number;
  year: number;
  totalGainLossEur: number;
  byInstrument: InvestmentTaxByInstrument[];
  byCurrency: InvestmentTaxByCurrency[];
};

export type ExchangeRateEntry = {
  id: number;
  fromCurrency: string;
  toCurrency: string;
  rate: number;
  source?: string;
  asOf: string;
};

export type ExchangeRateUpsertDraft = {
  fromCurrency: string;
  toCurrency: string;
  rate: number;
  asOf: string;
  source?: string;
};

export type PriceRefreshResult = {
  updatedInstruments: number;
  recalculatedPositions: number;
  instrumentIds: number[];
  mode: string;
};

export type ExposureRefreshResult = {
  updatedInstruments: number;
  updatedExposures: number;
  skippedNoData: number;
  instrumentIds: number[];
  mode: string;
  suggestedRegions?: ExposureSuggestion[];
  unknownSectors?: ExposureSuggestion[];
};

export type ExposureSuggestion = {
  name: string;
  occurrences: number;
};

export type ExposureOverviewBucket = {
  code?: string;
  name: string;
  currentValue: number;
  sharePct: number;
};

export type ExposureOverview = {
  totalCurrentValue: number;
  appliedTypeCodes: string[];
  assetClasses: ExposureOverviewBucket[];
  regions: ExposureOverviewBucket[];
  sectors: ExposureOverviewBucket[];
  marketRegimes: ExposureOverviewBucket[];
  regionsBase: number;
  sectorsBase: number;
  marketRegimesBase: number;
};

export type PriceUpdateDraft = {
  instrumentId: number;
  price: number;
  asOf?: string;
  source?: string;
  currency?: string;
};

export type PriceQuotePreview = {
  instrumentId: number;
  symbol: string;
  price: number;
  source: string;
  currency: string;
  retrievedAt: string;
};

export type InstrumentHistoryPoint = {
  date: string;
  price: number;
  quantity: number | null;
  investedEur: number | null;
  valueEur: number | null;
};

export type InstrumentHistory = {
  instrumentId: number;
  symbol: string;
  name: string;
  currency: string;
  points: InstrumentHistoryPoint[];
};

export type PortfolioHistoryPoint = {
  date: string;
  valueEur: number;
};

export type PortfolioHistory = {
  appliedTypeCodes: string[];
  points: PortfolioHistoryPoint[];
};
