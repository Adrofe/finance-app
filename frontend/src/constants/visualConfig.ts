// Visual configuration for UI presentation - Backend doesn't need to know about this

type SelectOption = {
  value: string;
  label: string;
};

type InvestmentTypeVisual = {
  emoji: string;
  color: string;
  background: string;
};

const DEFAULT_INVESTMENT_TYPE_VISUAL: InvestmentTypeVisual = {
  emoji: '📊',
  color: 'var(--ink-2)',
  background: 'var(--surface-3)',
};

const INVESTMENT_TYPE_VISUALS: Record<string, InvestmentTypeVisual> = {
  FUND: { emoji: '💰', color: 'var(--brand)', background: 'var(--brand-soft)' },
  ETF: { emoji: '🗂️', color: 'var(--info)', background: 'var(--info-soft)' },
  CRYPTO: { emoji: '₿', color: 'var(--warn)', background: 'var(--warn-soft)' },
  STOCK: { emoji: '📈', color: 'var(--pos)', background: 'var(--pos-soft)' },
};

export const INVESTMENT_MARKET_OPTIONS: SelectOption[] = [
  { value: '', label: 'Sin mercado' },
  { value: 'NASDAQ', label: 'NASDAQ' },
  { value: 'NYSE', label: 'NYSE' },
  { value: 'BME', label: 'BME' },
  { value: 'XETRA', label: 'XETRA' },
  { value: 'EURONEXT', label: 'Euronext' },
  { value: 'LSE', label: 'London Stock Exchange' },
  { value: 'BINANCE', label: 'Binance' },
  { value: 'COINBASE', label: 'Coinbase' },
];

export const INVESTMENT_CURRENCY_OPTIONS: SelectOption[] = [
  { value: 'EUR', label: 'EUR' },
  { value: 'USD', label: 'USD' },
  { value: 'GBP', label: 'GBP' },
  { value: 'CHF', label: 'CHF' },
  { value: 'JPY', label: 'JPY' },
  { value: 'BTC', label: 'BTC' },
  { value: 'ETH', label: 'ETH' },
];

export const INVESTMENT_PRICE_SOURCE_OPTIONS: SelectOption[] = [
  { value: '', label: 'Sin fuente' },
  { value: 'MANUAL', label: 'Manual' },
  { value: 'YAHOO', label: 'Yahoo Finance' },
  { value: 'GOOGLE', label: 'Google Finance' },
  { value: 'BINANCE', label: 'Binance' },
  { value: 'COINBASE', label: 'Coinbase' },
  { value: 'MORNINGSTAR', label: 'Morningstar' },
  { value: 'INVESTING', label: 'Investing.com' },
];

export const CATEGORY_VISUALS: Record<string, { emoji: string; color: string }> = {
  // --- Parent categories (codes from DB seed) ---
  'FOOD':   { emoji: '🍽️', color: '#b8564a' },
  'PURCH':  { emoji: '🛍️', color: '#6c53a7' },
  'ENT':    { emoji: '🎭', color: '#b24f63' },
  'SUBSCR': { emoji: '📺', color: '#8c4e97' },
  'HEALTH': { emoji: '🏥', color: '#498e4a' },
  'TRANSP': { emoji: '🚗', color: '#337ec1' },
  'DWELL':  { emoji: '🏠', color: '#bc731d' },
  'INSUR':  { emoji: '🛡️', color: '#4d778a' },
  'TAXES':  { emoji: '🧾', color: '#825c4e' },
  'COMM':   { emoji: '💳', color: '#bc5c41' },
  'EDU':    { emoji: '🎓', color: '#4e60aa' },
  'DON':    { emoji: '❤️', color: '#b24f63' },
  'INC':    { emoji: '💵', color: '#498e4a' },
  'SAV':    { emoji: '📈', color: '#318379' },
  'INT':    { emoji: '🔄', color: '#4d778a' },
  'ADJ':    { emoji: '⚖️', color: '#7e7e7e' },
  'OTH':    { emoji: '📦', color: '#7e7e7e' },
  'TRAVEL': { emoji: '🧳', color: '#2f7aaf' },

  // --- Food subcategories ---
  'FOOD.SUP':  { emoji: '🛒', color: '#b07474' },
  'FOOD.REST': { emoji: '🍴', color: '#b46261' },
  'FOOD.BAR': { emoji: '🍸', color: '#ad4b62' },
  'FOOD.DEL':  { emoji: '🛵', color: '#ba5651' },
  'FOOD.OTH':  { emoji: '🍱', color: '#b8564a' },

  // --- Purchases subcategories ---
  'PURCH.CLOTH': { emoji: '👕', color: '#9c72a3' },
  'PURCH.ELEC':  { emoji: '📱', color: '#995ea3' },
  'PURCH.HOME':  { emoji: '🛋️', color: '#93549e' },
  'PURCH.BOOK':  { emoji: '📚', color: '#8c4e97' },
  'PURCH.GIFT':  { emoji: '🎁', color: '#864c97' },
  'PURCH.OTH':   { emoji: '📦', color: '#7d4a97' },

  // --- Entertainment subcategories ---
  'ENT.MOV':  { emoji: '🎬', color: '#b56d84' },
  'ENT.CONC': { emoji: '🎵', color: '#ba5877' },
  'ENT.MUS':  { emoji: '🎸', color: '#b5526d' },
  'ENT.GAME': { emoji: '🎮', color: '#b24f63' },
  'ENT.OTH':  { emoji: '🎭', color: '#ad4b62' },

  'ENT.GAME.PC':     { emoji: '💻', color: '#a14261' },
  'ENT.GAME.MOB':    { emoji: '📲', color: '#923e62' },
  'ENT.GAME.SWITCH': { emoji: '🕹️', color: '#a74661' },
  'ENT.GAME.OTH':    { emoji: '🎮', color: '#ad4b62' },

  // --- Subscriptions ---
  'SUBSCR.STREAM': { emoji: '📺', color: '#9c72a3' },
  'SUBSCR.SOFT':   { emoji: '💾', color: '#995ea3' },
  'SUBSCR.OTH':    { emoji: '🔔', color: '#93549e' },

  // --- Health ---
  'HEALTH.MED':   { emoji: '⚕️', color: '#639465' },
  'HEALTH.PHARM': { emoji: '💊', color: '#559158' },
  'HEALTH.GYM':   { emoji: '🏋️', color: '#498e4a' },
  'HEALTH.OTH':   { emoji: '🏥', color: '#478849' },

  // --- Transport ---
  'TRANSP.PUBLIC':  { emoji: '🚌', color: '#518ab8' },
  'TRANSP.TAXI':    { emoji: '🚕', color: '#4084bd' },
  'TRANSP.FUEL':    { emoji: '⛽', color: '#337ec1' },
  'TRANSP.MAINT':   { emoji: '🔧', color: '#3478bc' },
  'TRANSP.OTH':     { emoji: '🚗', color: '#3571b4' },

  // --- Travel ---
  'TRAVEL.FLIGHT':  { emoji: '✈️', color: '#2f7aaf' },
  'TRAVEL.HOTEL':   { emoji: '🏨', color: '#3273a6' },
  'TRAVEL.TRANSIT': { emoji: '🚆', color: '#2c81b7' },
  'TRAVEL.CAR':     { emoji: '🚙', color: '#346699' },
  'TRAVEL.OTH':     { emoji: '🧳', color: '#2f7aaf' },

  // --- Dwelling ---
  'DWELL.RENT':  { emoji: '🏠', color: '#af8c11' },
  'DWELL.UTIL':  { emoji: '💡', color: '#b68015' },
  'DWELL.MAINT': { emoji: '🔨', color: '#ba771a' },
  'DWELL.OTH':   { emoji: '🏡', color: '#bc6f23' },

  // --- Insurance ---
  'INSUR.LIFE': { emoji: '❤️', color: '#5c869a' },
  'INSUR.VEH':  { emoji: '🚗', color: '#557e92' },
  'INSUR.HOME': { emoji: '🏠', color: '#4d778a' },
  'INSUR.OTH':  { emoji: '🛡️', color: '#477184' },

  // --- Taxes ---
  'TAXES.STATE': { emoji: '🧾', color: '#956e60' },
  'TAXES.FED':   { emoji: '🏛️', color: '#8c6557' },
  'TAXES.OTH':   { emoji: '💰', color: '#825c4e' },

  // --- Commissions ---
  'COMM.BANK':   { emoji: '🏦', color: '#be6b50' },
  'COMM.INVEST': { emoji: '📊', color: '#c06043' },
  'COMM.OTH':    { emoji: '💳', color: '#bc5c41' },

  // --- Education ---
  'EDU.COURSE': { emoji: '📓', color: '#6a74a6' },
  'EDU.BOOK':   { emoji: '📚', color: '#5d69a8' },
  'EDU.CERT':   { emoji: '🏅', color: '#4e60aa' },
  'EDU.OTH':    { emoji: '🎓', color: '#4c5da6' },

  // --- Donations ---
  'DON.CHAR': { emoji: '🤝', color: '#b56d84' },
  'DON.OTH':  { emoji: '❤️', color: '#b24f63' },

  // --- Income ---
  'INC.SAL':    { emoji: '💼', color: '#759877' },
  'INC.BON':    { emoji: '🎯', color: '#639465' },
  'INC.DIV':    { emoji: '📊', color: '#559158' },
  'INC.INT':    { emoji: '🏦', color: '#4f9052' },
  'INC.RENT':   { emoji: '🏠', color: '#498e4a' },
  'INC.INVEST': { emoji: '📈', color: '#478849' },
  'INC.SELL':   { emoji: '🏷️', color: '#458146' },
  'INC.CASH':   { emoji: '💸', color: '#437a44' },
  'INC.OTH':    { emoji: '💵', color: '#3f6d40' },

  // --- Savings / Investments ---
  'SAV.FIXED':  { emoji: '🏦', color: '#60948f' },
  'SAV.STOCKS': { emoji: '📈', color: '#468e87' },
  'SAV.BONDS':  { emoji: '📜', color: '#378980' },
  'SAV.ETFS':   { emoji: '🗂️', color: '#318379' },
  'SAV.FUNDS':  { emoji: '💰', color: '#337e73' },
  'SAV.CRYPTO': { emoji: '₿',  color: '#35776c' },
  'SAV.OTH':    { emoji: '💎', color: '#377166' },
  
};

const CATEGORY_PARENT_ORDER = [
  'FOOD', 'PURCH', 'ENT', 'SUBSCR', 'HEALTH', 'TRANSP', 'DWELL', 'INSUR',
  'TAXES', 'COMM', 'EDU', 'DON', 'INC', 'SAV', 'TRAVEL', 'INT', 'ADJ', 'OTH',
];

export function sortCategoryParents<T extends { code?: string }>(categories: T[]): T[] {
  return [...categories].sort((a, b) => {
    const aIndex = CATEGORY_PARENT_ORDER.indexOf((a.code || '').toUpperCase());
    const bIndex = CATEGORY_PARENT_ORDER.indexOf((b.code || '').toUpperCase());
    return (aIndex === -1 ? Number.MAX_SAFE_INTEGER : aIndex)
      - (bIndex === -1 ? Number.MAX_SAFE_INTEGER : bIndex);
  });
}

// Local bank logo paths (served from /public/bank-logos/)
export const INSTITUTION_LOGOS: Record<string, string> = {
  'SANTANDER':           '/bank-logos/santanderbank-com-logo.png',
  'BBVA':                '/bank-logos/bbva-es-logo.png',
  'IMAGIN':              '/bank-logos/imagin-com-logo.png',
  'ING':                 '/bank-logos/ing-com-logo.png',
  'INTERACTIVE BROKERS': '/bank-logos/interactivebrokers-com-logo.png',
  'REVOLUT':             '/bank-logos/revolut-com-logo.png',
  'MYINVESTOR':          '/bank-logos/myinvestor-es-logo.png',
  'BINANCE':             '/bank-logos/binance-com-logo.png',
  'PLUXEE':              '/bank-logos/pluxeegroup-com-logo.png',
  'DEFAULT': '🏦',
};

// Merchant logos as emoji (no local image assets for merchants)
export const MERCHANT_LOGOS: Record<string, string> = {
  // Supermarkets
  'MERCADONA': '🟢',
  'CARREFOUR':  '🛒',
  'LIDL':       '🛒',
  'ALDI':       '🛒',
  'DIA':        '🛒',
  // Restaurants / Fast food
  'MCDONALDS':   '🍔',
  'BURGER KING': '🍔',
  'KFC':         '🍗',
  'STARBUCKS':   '☕',
  // Tech & streaming
  'AMAZON':    '📦',
  'APPLE':     '🍎',
  'GOOGLE':    '🔍',
  'MICROSOFT': '🪟',
  'NETFLIX':   '🎬',
  'SPOTIFY':   '🎵',
  // Others from seed
  'OTHERS': '🏪',
  // Default
  'DEFAULT': '🏪',
};

// Helper functions
export function getCategoryVisual(code: string): { emoji: string; color: string } {
  const upperCode = code?.toUpperCase() || '';
  // Try exact match first, then parent prefix (e.g. "FOOD.SUP" → "FOOD")
  return (
    CATEGORY_VISUALS[upperCode] ||
    CATEGORY_VISUALS[upperCode.split('.')[0]] ||
    { emoji: '📦', color: '#8a7d86' }
  );
}

export function getInvestmentTypeVisual(code?: string, name?: string): InvestmentTypeVisual {
  const normalizedCode = (code || '').trim().toUpperCase();
  const normalizedName = (name || '').trim().toUpperCase();

  return (
    INVESTMENT_TYPE_VISUALS[normalizedCode] ||
    INVESTMENT_TYPE_VISUALS[normalizedName] ||
    DEFAULT_INVESTMENT_TYPE_VISUAL
  );
}

/**
 * Returns a local image path (starts with '/') or a fallback emoji ('🏦').
 * Shared between AccountsTable and CreateTransactionModal.
 */
export function getInstitutionLogo(name: string): string {
  const upperName = (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

  const baseUrl = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  const asAssetPath = (value: string): string => {
    if (!value.startsWith('/')) return value;
    return `${baseUrl}${value}`;
  };

  const exact = INSTITUTION_LOGOS[upperName];
  if (exact) return asAssetPath(exact);

  if (upperName.includes('SANTANDER')) return asAssetPath(INSTITUTION_LOGOS.SANTANDER);
  if (upperName.includes('BBVA')) return asAssetPath(INSTITUTION_LOGOS.BBVA);
  if (upperName.includes('IMAGIN')) return asAssetPath(INSTITUTION_LOGOS.IMAGIN);
  if (upperName.includes('INTERACTIVE') || upperName.includes('BROKERS')) {
    return asAssetPath(INSTITUTION_LOGOS['INTERACTIVE BROKERS']);
  }
  if (upperName.includes('MYINVESTOR')) return asAssetPath(INSTITUTION_LOGOS.MYINVESTOR);
  if (upperName.includes('REVOLUT')) return asAssetPath(INSTITUTION_LOGOS.REVOLUT);
  if (upperName.includes('BINANCE')) return asAssetPath(INSTITUTION_LOGOS.BINANCE);
  if (upperName.includes('PLUXEE')) return asAssetPath(INSTITUTION_LOGOS.PLUXEE);
  if (upperName === 'ING' || upperName.includes('ING ')) return asAssetPath(INSTITUTION_LOGOS.ING);

  return INSTITUTION_LOGOS.DEFAULT;
}

export function getMerchantLogo(name: string): string {
  const upperName = name?.toUpperCase() || '';
  return MERCHANT_LOGOS[upperName] ?? MERCHANT_LOGOS.DEFAULT;
}
