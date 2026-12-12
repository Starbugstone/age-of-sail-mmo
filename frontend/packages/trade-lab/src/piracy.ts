import type { Vec2 } from '@aos/contracts';
import type { TradeLabData } from './data';
import { holdSpaceUnits, withUnits, type Refusal, type ShipReading, type TradeLabSave } from './rules';
import { condition } from './shipyard';

export const piracy = {
  rangeM: 110,
  commodity: 'wine',
  units: 4,
  hullCost: 8,
  penalty: 25,
  recovery: 15,
  limit: 100,
  cooldownSec: 180,
} as const;

export const merchantFleet = [
  { id: 'three-mast-trader-0', hull: 'three-mast-trader', name: 'Stella Maris' },
  { id: 'lateen-coaster-1', hull: 'lateen-coaster', name: 'Sirocco' },
  { id: 'lateen-coaster-2', hull: 'lateen-coaster', name: 'La Rondine' },
  { id: 'three-mast-trader-3', hull: 'three-mast-trader', name: 'Santa Lucia' },
] as const;

export interface MerchantReading {
  readonly id: string;
  readonly pos: Vec2;
}

export function piracySnapshot(
  save: TradeLabSave,
  ship: ShipReading,
  merchants: readonly MerchantReading[],
  now: number,
  data: TradeLabData,
  capacityKg: number,
) {
  const { reputation } = save.captain;
  const standing = reputation < 0 ? 'Pirate' : reputation >= 25 ? 'Trusted' : 'Neutral';
  const unavailable = save.encounter
    ? 'Finish the pursuit first.'
    : save.dockedAt || save.cast || ship.anchored
      ? 'Cast off, weigh anchor and stow the nets first.'
      : condition(save.captain).hull <= piracy.hullCost
        ? 'Repair your hull first.'
        : holdSpaceUnits(data, save.hold, capacityKg, piracy.commodity) < piracy.units
          ? 'No room for the prize.'
          : '';
  const targets = merchantFleet.flatMap((merchant) => {
    const target = merchants.find((m) => m.id === merchant.id);
    if (!target) return [];
    const rangeM = Math.hypot(target.pos.x - ship.pos.x, target.pos.z - ship.pos.z);
    if (!Number.isFinite(rangeM)) return [];
    const cooldownSec = Math.max(0, Math.ceil((save.raidedUntil[merchant.id] ?? now) - now));
    const reason =
      unavailable || (cooldownSec ? 'Already raided.' : rangeM > piracy.rangeM ? `Close to ${piracy.rangeM} m.` : '');
    return [{ ...merchant, pos: { ...target.pos }, rangeM, cooldownSec, reason }];
  });
  const faction = reputation < 0 ? 'Pirates' : 'Merchants';
  return { reputation, faction, standing, targets };
}

export function raidMerchant(
  save: TradeLabSave,
  ship: ShipReading,
  merchants: readonly MerchantReading[],
  now: number,
  data: TradeLabData,
  capacityKg: number,
  targetId: string,
  actionId: number,
): Refusal | { ok: true; save: TradeLabSave; message: string } {
  if (actionId !== save.nextActionId || actionId >= Number.MAX_SAFE_INTEGER)
    return { ok: false, reason: 'Raid order expired.' };
  const target = piracySnapshot(save, ship, merchants, now, data, capacityKg).targets.find((m) => m.id === targetId);
  if (!target || target.reason) return { ok: false, reason: target?.reason ?? 'Merchant unavailable.' };
  const { captain } = save;
  const damage = { ...captain.damage, [captain.hull]: (captain.damage[captain.hull] ?? 0) + piracy.hullCost };
  const reputation = Math.max(-piracy.limit, captain.reputation - piracy.penalty);
  return {
    ok: true,
    save: {
      ...save,
      captain: { ...captain, damage, reputation },
      hold: withUnits(save.hold, piracy.commodity, piracy.units),
      raidedUntil: { ...save.raidedUntil, [target.id]: now + piracy.cooldownSec },
      nextActionId: actionId + 1,
    },
    message: `Raided ${target.name} · +${piracy.units} casks of wine · −${piracy.hullCost} hull · Reputation ${reputation}`,
  };
}
