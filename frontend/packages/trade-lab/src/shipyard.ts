import yard from '@shared/data/economy/lab-shipyard.json';
import brig from '@shared/data/ships/hero-merchant.json';
import coaster from '@shared/data/ships/lateen-coaster.json';
import trader from '@shared/data/ships/three-mast-trader.json';
import type { HullDefinition } from '@aos/contracts';
import { patrol } from './patrol';
import type { Refusal, TradeLabSave } from './rules';

export const STARTER = 'hero-merchant';
export const fleet = { 'hero-merchant': brig, 'lateen-coaster': coaster, 'three-mast-trader': trader };
export type HullId = keyof typeof fleet;
export type Outfit = keyof typeof yard.outfits;
export type YardItem = HullId | Outfit;
export const shipPrices = { ...yard.hulls, ...yard.outfits };
export const isHull = (id: unknown): id is HullId => typeof id === 'string' && Object.hasOwn(fleet, id);
export const isItem = (id: unknown): id is YardItem => typeof id === 'string' && Object.hasOwn(shipPrices, id);
export interface Captain {
  readonly hull: HullId;
  readonly owned: readonly YardItem[];
  readonly damage: Readonly<Partial<Record<HullId, number>>>;
  readonly victories: number;
  readonly reputation: number;
  readonly guide: boolean;
  readonly oilUnits: number;
  readonly profitMinor: number;
}
export function newCaptain(): Captain {
  return {
    hull: STARTER,
    owned: [STARTER],
    damage: {},
    victories: 0,
    reputation: 0,
    guide: true,
    oilUnits: 0,
    profitMinor: 0,
  };
}

export function condition(captain: Captain) {
  const damage = captain.damage[captain.hull] ?? 0;
  const speedPercent = damage > patrol.hull * 0.75 ? 75 : damage > patrol.hull * 0.5 ? 90 : 100;
  return { hull: patrol.hull - damage, speedPercent, costMinor: damage * patrol.yardMinorPerPoint };
}

export function harbourPatch(captain: Captain): Captain {
  if (condition(captain).hull >= patrol.harbourPatch) return captain;
  return { ...captain, damage: { ...captain.damage, [captain.hull]: patrol.hull - patrol.harbourPatch } };
}

export function repairHull(save: TradeLabSave, id: HullId): Refusal | { ok: true; save: TradeLabSave } {
  if (!save.dockedAt || save.encounter) return { ok: false, reason: 'Dock to repair your ship.' };
  const { captain } = save;
  if (captain.hull !== id) return { ok: false, reason: 'The ship has changed.' };
  const { costMinor } = condition(captain);
  if (!costMinor) return { ok: false, reason: 'Hull already sound.' };
  if (save.purseMinor < costMinor) return { ok: false, reason: 'Short of silver. Trade or fish for the balance.' };
  const damage = { ...captain.damage };
  delete damage[id];
  return { ok: true, save: { ...save, purseMinor: save.purseMinor - costMinor, captain: { ...captain, damage } } };
}

export function fittedHull(hull: HullDefinition, captain: Captain): HullDefinition {
  return {
    ...hull,
    maxSpeedMs: (hull.maxSpeedMs * condition(captain).speedPercent) / 100,
    rowingSpeedMs: hull.rowingSpeedMs * (captain.owned.includes('sweeps') ? yard.rowingMultiplier : 1),
    accelTimeSec: hull.accelTimeSec * (captain.owned.includes('canvas') ? yard.accelerationTimeMultiplier : 1),
  };
}

export function yardOrder(
  save: TradeLabSave,
  item: YardItem,
  usedKg: number,
): Refusal | { ok: true; save: TradeLabSave } {
  if (!save.dockedAt || save.encounter) return { ok: false, reason: 'Dock to visit the shipyard.' };
  if (!isItem(item)) return { ok: false, reason: 'Unknown shipyard order.' };
  const { captain } = save;
  const owned = captain.owned.includes(item);
  if (owned && (!isHull(item) || captain.hull === item)) return { ok: false, reason: 'Already equipped.' };
  if (isHull(item) && usedKg > fleet[item].cargoCapacityKg)
    return { ok: false, reason: 'Store or sell cargo before changing to this smaller hold.' };
  const price = owned ? 0 : shipPrices[item];
  if (save.purseMinor < price) return { ok: false, reason: 'Not enough silver.' };
  return {
    ok: true,
    save: {
      ...save,
      purseMinor: save.purseMinor - price,
      captain: {
        ...captain,
        hull: isHull(item) ? item : captain.hull,
        owned: owned ? captain.owned : [...captain.owned, item],
      },
    },
  };
}
