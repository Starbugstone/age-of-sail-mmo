import type { Vec2 } from '@aos/contracts';
import { member, trust } from '@shared/data/economy/factions.json';
import { MAX_MINOR, type TradeLabData } from './data';
import { formatMoney, holdSpaceUnits, withUnits, type Refusal, type ShipReading, type TradeLabSave } from './rules';
import { condition } from './shipyard';

export const piracy = {
  rangeM: 110,
  commodity: 'wine',
  units: 4,
  hullCost: 8,
  penalty: 25,
  recovery: 15,
  member,
  limit: 100,
  cooldownSec: 180,
  trade: { buyMinor: 280, sellMinor: 220 },
  menace: { units: 2, penalty: 10 },
  bribe: { costMinor: 1500, gain: 10, limit: 25 },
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

export type MerchantAction = 'attack' | 'buy' | 'sell' | 'menace' | 'bribe';

export interface MerchantOption {
  readonly action: MerchantAction;
  readonly label: string;
  readonly terms: string;
  readonly reason: string;
}

const bribeGain = (reputation: number) => Math.max(0, Math.min(piracy.bribe.gain, piracy.bribe.limit - reputation));

export function piracySnapshot(
  save: TradeLabSave,
  ship: ShipReading,
  merchants: readonly MerchantReading[],
  now: number,
  data: TradeLabData,
  capacityKg: number,
) {
  const { reputation } = save.captain;
  // The same steps as the Mediterranean fleet standing. Between the member steps the captain is on neither side.
  const faction = reputation <= -member ? 'Pirates' : reputation >= member ? 'Merchants' : 'Neutral';
  const standing =
    faction === 'Pirates' ? 'Pirate' : reputation >= trust ? 'Trusted' : faction === 'Merchants' ? 'Merchant' : faction;
  const unavailable = save.encounter
    ? 'Finish the pursuit first.'
    : save.dockedAt || save.cast || ship.anchored
      ? 'Cast off, weigh anchor and stow the nets first.'
      : '';
  const room = Number.isFinite(capacityKg) ? holdSpaceUnits(data, save.hold, capacityKg, piracy.commodity) : 0;
  const hull = condition(save.captain).hull;
  const { trade, menace, bribe } = piracy;
  const gain = bribeGain(reputation);
  const penalty = (points: number) => {
    const loss = Math.min(points, reputation + piracy.limit);
    return loss ? `−${loss} reputation` : 'Reputation at minimum';
  };
  const buy = formatMoney(trade.buyMinor, data.currency);
  const sell = formatMoney(trade.sellMinor, data.currency);
  const cost = formatMoney(bribe.costMinor, data.currency);
  const remaining = (until?: number) => Math.max(0, Math.ceil((until ?? now) - now));
  const targets = merchantFleet.flatMap((merchant) => {
    const target = merchants.find((m) => m.id === merchant.id);
    if (!target) return [];
    const rangeM = Math.hypot(target.pos.x - ship.pos.x, target.pos.z - ship.pos.z);
    if (!Number.isFinite(rangeM)) return [];
    const blocked =
      unavailable ||
      (save.nextActionId >= Number.MAX_SAFE_INTEGER || !Number.isFinite(now) ? 'Merchant unavailable.' : '') ||
      (rangeM > piracy.rangeM ? `Close to ${piracy.rangeM} m.` : '');
    const option = (action: MerchantAction, label: string, terms: string, reason: string): MerchantOption =>
      Object.freeze({ action, label, terms, reason: blocked || reason });

    // A threat and a raid share one prize window. Only raids cause visible damage.
    const raidSec = remaining(save.raidedUntil[merchant.id]);
    const damaged = raidSec > 0;
    const cooldownSec = Math.max(raidSec, remaining(save.menacedUntil[merchant.id]));
    const bribeSec = remaining(save.bribedUntil[merchant.id]);
    const recovering = cooldownSec
      ? `${damaged ? 'Already raided' : 'Already menaced'} · ${cooldownSec} s remaining`
      : '';
    const attack = option(
      'attack',
      'Attack',
      `+${piracy.units} casks of wine · −${piracy.hullCost} hull · ${penalty(piracy.penalty)}`,
      recovering ||
        (hull <= piracy.hullCost ? 'Repair your hull first.' : room < piracy.units ? 'No room for the prize.' : ''),
    );
    const options = Object.freeze([
      attack,
      option(
        'buy',
        'Buy wine',
        `1 cask for ${buy}`,
        save.purseMinor < trade.buyMinor ? 'Not enough silver.' : room < 1 ? 'No room in the hold.' : '',
      ),
      option(
        'sell',
        'Sell wine',
        `1 cask for ${sell}`,
        !save.hold[piracy.commodity]
          ? 'No wine aboard.'
          : save.purseMinor > MAX_MINOR - trade.sellMinor
            ? 'Purse full.'
            : '',
      ),
      option(
        'menace',
        'Menace',
        `+${menace.units} casks of wine · ${penalty(menace.penalty)}`,
        recovering || (room < menace.units ? 'No room for the tribute.' : ''),
      ),
      option(
        'bribe',
        'Bribe',
        `−${cost} · +${gain} reputation`,
        !gain
          ? 'Already trusted.'
          : bribeSec
            ? `Already bribed · ${bribeSec} s remaining`
            : save.purseMinor < bribe.costMinor
              ? 'Not enough silver.'
              : '',
      ),
    ]);
    return [{ ...merchant, pos: { ...target.pos }, rangeM, cooldownSec, damaged, reason: attack.reason, options }];
  });
  return { reputation, faction, standing, targets };
}

type MerchantResult = Refusal | { ok: true; save: TradeLabSave; message: string };

export function raidMerchant(
  save: TradeLabSave,
  ship: ShipReading,
  merchants: readonly MerchantReading[],
  now: number,
  data: TradeLabData,
  capacityKg: number,
  targetId: string,
  actionId: number,
): MerchantResult {
  return commandMerchant(save, ship, merchants, now, data, capacityKg, targetId, 'attack', actionId);
}

export function commandMerchant(
  save: TradeLabSave,
  ship: ShipReading,
  merchants: readonly MerchantReading[],
  now: number,
  data: TradeLabData,
  capacityKg: number,
  targetId: string,
  action: MerchantAction,
  actionId: number,
): MerchantResult {
  if (actionId !== save.nextActionId || actionId >= Number.MAX_SAFE_INTEGER)
    return { ok: false, reason: 'Merchant order expired.' };
  const target = piracySnapshot(save, ship, merchants, now, data, capacityKg).targets.find((m) => m.id === targetId);
  const option = target?.options.find((o) => o.action === action);
  if (!target || !option || option.reason) return { ok: false, reason: option?.reason ?? 'Merchant unavailable.' };
  const { captain, purseMinor } = save;
  const next = { ...save, nextActionId: actionId + 1 };
  const until = now + piracy.cooldownSec;
  if (action === 'buy' || action === 'sell') {
    const buy = action === 'buy';
    return {
      ok: true,
      save: {
        ...next,
        purseMinor: purseMinor + (buy ? -piracy.trade.buyMinor : piracy.trade.sellMinor),
        hold: withUnits(save.hold, piracy.commodity, buy ? 1 : -1),
      },
      message: `${buy ? 'Bought from' : 'Sold to'} ${target.name} · ${option.terms}`,
    };
  }
  if (action === 'bribe') {
    const reputation = captain.reputation + bribeGain(captain.reputation);
    return {
      ok: true,
      save: {
        ...next,
        captain: { ...captain, reputation },
        purseMinor: purseMinor - piracy.bribe.costMinor,
        bribedUntil: { ...save.bribedUntil, [target.id]: until },
      },
      message: `Bribed ${target.name} · ${option.terms}`,
    };
  }
  const raid = action === 'attack';
  const { units, penalty } = raid ? piracy : piracy.menace;
  const reputation = Math.max(-piracy.limit, captain.reputation - penalty);
  const damage = raid
    ? { ...captain.damage, [captain.hull]: (captain.damage[captain.hull] ?? 0) + piracy.hullCost }
    : captain.damage;
  return {
    ok: true,
    save: {
      ...next,
      captain: { ...captain, damage, reputation },
      hold: withUnits(save.hold, piracy.commodity, units),
      raidedUntil: raid ? { ...save.raidedUntil, [target.id]: until } : save.raidedUntil,
      menacedUntil: raid ? save.menacedUntil : { ...save.menacedUntil, [target.id]: until },
    },
    message: `${raid ? 'Raided' : 'Menaced'} ${target.name} · ${option.terms}`,
  };
}
