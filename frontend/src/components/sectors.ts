import type { IconName } from './Icon';

/** Keyed by the codes the server gives to its eleven sectors. */
export const SECTOR_ICONS: Record<string, IconName> = {
  TECHNOLOGY: 'sector-technology',
  FINANCIAL_SERVICES: 'sector-financial',
  HEALTHCARE: 'sector-healthcare',
  CONSUMER_CYCLICAL: 'sector-cyclical',
  CONSUMER_DEFENSIVE: 'sector-defensive',
  INDUSTRIALS: 'sector-industrials',
  COMMUNICATION_SERVICES: 'sector-communication',
  ENERGY: 'sector-energy',
  BASIC_MATERIALS: 'sector-materials',
  UTILITIES: 'sector-utilities',
  REAL_ESTATE: 'sector-real-estate',
};

/** The three families Morningstar puts the sectors in, by how much they follow the economy. */
export const SECTOR_FAMILIES: Array<{ name: string; codes: string[] }> = [
  { name: 'Cíclicos', codes: ['CONSUMER_CYCLICAL', 'FINANCIAL_SERVICES', 'BASIC_MATERIALS', 'REAL_ESTATE'] },
  { name: 'Sensibles al ciclo', codes: ['TECHNOLOGY', 'INDUSTRIALS', 'COMMUNICATION_SERVICES', 'ENERGY'] },
  { name: 'Defensivos', codes: ['HEALTHCARE', 'CONSUMER_DEFENSIVE', 'UTILITIES'] },
];
