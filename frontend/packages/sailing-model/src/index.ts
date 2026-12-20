import heroMerchant from '@shared/data/ships/hero-merchant.json';
import lateenCoaster from '@shared/data/ships/lateen-coaster.json';
import threeMastTrader from '@shared/data/ships/three-mast-trader.json';
import type { HullDefinition } from '@aos/contracts';

export * from './model';
export { cruisingYawRate } from './turning';
export * from './simulator';
export { advanceSweeps } from './rowing';
export * from './wind';

export const HULLS: Readonly<Record<string, HullDefinition>> = {
  [heroMerchant.id]: heroMerchant,
  [lateenCoaster.id]: lateenCoaster,
  [threeMastTrader.id]: threeMastTrader,
};

export * from './contact';
export * from './gusts';
export * from './anchor';
