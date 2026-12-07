import heroMerchant from '@shared/data/ships/hero-merchant.json';
import type { HullDefinition } from '@aos/contracts';

export * from './model';
export * from './simulator';
export * from './wind';

export const HULLS: Readonly<Record<string, HullDefinition>> = {
  [heroMerchant.id]: heroMerchant,
};
