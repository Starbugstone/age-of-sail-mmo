/**
 * Lab trading and fishing rules: pure functions from (data, save, ship reading, time) to a new save.
 * Integer minor units and whole cargo units throughout. Nothing here reads a clock, the DOM or a
 * random source; the lab authority supplies its own ship state and time (docs/decisions.md 2026-12-09).
 */
import { knotsToMs, scheduleHash, type DayPhase, type Season, type Vec2 } from '@aos/contracts';
import type { Encounter } from './encounter';
import type { ContractLog } from './contracts';
import { newCaptain, type Captain } from './shipyard';
import { MAX_MINOR, type Currency, type FishingGround, type TradeLabData } from './data';

/** Horizontal ship state as the authority's own sailing simulation reports it. */
export interface ShipReading {
  readonly headingRad?: number;
  readonly pos: Vec2;
  /** Speed through the water, m/s (the hull speed shown in knots). */
  readonly speedMs: number;
  /** True only once the anchor is holding. */
  readonly anchored: boolean;
}

export interface FishingCast {
  /** Action id: keys the catch variation, so a retry or second haul cannot settle it twice. */
  readonly id: number;
  readonly groundId: string;
  /** Accepted circle when the nets went out. A change of fishing day cannot move a cast. */
  readonly centre: Vec2;
  readonly commodityId: string;
  readonly unitsPerHour: number;
  readonly startSec: number;
  /** A feeding bout was scheduled at the ground when the nets went in. */
  readonly bout: boolean;
}

export interface TradeLabSave {
  readonly version: 1;
  readonly contracts?: ContractLog;
  readonly captain: Captain;
  readonly voyage?: unknown;
  /** The authority's game clock at the last save, seconds. Continues across reloads. */
  readonly clockSec: number;
  readonly purseMinor: number;
  /** Whole units per commodity id; zero entries are dropped. */
  readonly hold: Readonly<Record<string, number>>;
  readonly entrepot: Readonly<Record<string, number>>;
  /** First-delivery jars tracked separately from the guide's jars aboard. */
  readonly storedOilUnits: number;
  readonly dockedAt: string | null;
  readonly cast: FishingCast | null;
  readonly encounter: Encounter | null;
  readonly raidedUntil: Readonly<Record<string, number>>;
  readonly menacedUntil: Readonly<Record<string, number>>;
  readonly bribedUntil: Readonly<Record<string, number>>;
  readonly patrolPlan: number;
  readonly patrolUntil: number | null;
  readonly nextActionId: number;
  /** Ground id → game second from which the next cast is allowed. */
  readonly cooldowns: Readonly<Record<string, number>>;
}

export interface Refusal {
  readonly ok: false;
  readonly reason: string;
}

export const MAX_TRADE_UNITS = 10000;

const refuse = (reason: string): Refusal => ({ ok: false, reason });
const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);
const units = (n: number, unit: { unit: string; unitPlural: string }): string =>
  `${n} ${n === 1 ? unit.unit : unit.unitPlural}`;

export function freshSave(data: TradeLabData, clockSec = 0): TradeLabSave {
  return {
    version: 1,
    captain: newCaptain(),
    clockSec,
    purseMinor: data.startingPurseMinor,
    hold: {},
    entrepot: {},
    storedOilUnits: 0,
    dockedAt: null,
    cast: null,
    encounter: null,
    raidedUntil: {},
    menacedUntil: {},
    bribedUntil: {},
    patrolPlan: 0,
    patrolUntil: null,
    nextActionId: 1,
    cooldowns: {},
  };
}

/** "300.00 silver" for a decimal currency, "3 silver 5 soldi" otherwise. */
export function formatMoney(minor: number, currency: Currency): string {
  const per = currency.minorPerMajor;
  const major = Math.floor(minor / per),
    rest = minor % per;
  const digits = Math.log10(per);
  if (Number.isInteger(digits))
    return `${major}${digits > 0 ? '.' + String(rest).padStart(digits, '0') : ''} ${currency.name}`;
  return `${major} ${currency.name} ${rest} ${currency.minorName}`;
}

/* ------------------------------------------------------------------ hold */

export function holdMassKg(data: TradeLabData, hold: TradeLabSave['hold']): number {
  let kg = 0;
  for (const [id, n] of Object.entries(hold)) kg += n * (data.commodity(id)?.unitMassKg ?? 0);
  return kg;
}

/** Whole units of a commodity that still fit in the hold. */
export function holdSpaceUnits(data: TradeLabData, hold: TradeLabSave['hold'], capacityKg: number, id: string): number {
  const mass = data.commodity(id)?.unitMassKg;
  return mass ? Math.max(0, Math.floor((capacityKg - holdMassKg(data, hold)) / mass)) : 0;
}

/** Cargo mass over the hull's capacity: the sailing model's `loadFraction`. */
export function cargoLoadFraction(data: TradeLabData, hold: TradeLabSave['hold'], capacityKg: number): number {
  return capacityKg > 0 ? Math.min(1, Math.max(0, holdMassKg(data, hold) / capacityKg)) : 0;
}

export function withUnits(hold: TradeLabSave['hold'], id: string, delta: number): TradeLabSave['hold'] {
  const next = { ...hold };
  const n = (next[id] ?? 0) + delta;
  if (n > 0) next[id] = n;
  else delete next[id];
  return next;
}

/* --------------------------------------------------------------- docking */

export type DockCheck = { readonly ok: true; readonly settlementId: string } | Refusal;

/**
 * A ship may dock inside a settlement's radius at under the speed limit (hove-to), or once its
 * anchor holds there. Without `settlementId`, the nearest settlement in reach.
 */
export function checkDock(data: TradeLabData, ship: ShipReading, settlementId?: string): DockCheck {
  const candidates = settlementId === undefined ? data.settlements : [data.settlement(settlementId)];
  let best: { id: string; name: string; d: number } | null = null;
  for (const s of candidates) {
    if (!s) return refuse(`Unknown settlement ${settlementId}.`);
    const d = distance(ship.pos, s.harbour);
    if (d <= s.dockRadiusM && (!best || d < best.d)) best = { id: s.id, name: s.name, d };
  }
  if (!best) {
    const s = settlementId === undefined ? undefined : data.settlement(settlementId);
    return refuse(s ? `Sail within ${s.dockRadiusM} m of the ${s.name} anchorage to dock.` : 'No harbour in reach.');
  }
  if (!ship.anchored && !(ship.speedMs < knotsToMs(data.dockMaxSpeedKn)))
    return refuse(`Slow below ${data.dockMaxSpeedKn} kn or anchor to dock at ${best.name}.`);
  return { ok: true, settlementId: best.id };
}

/* ----------------------------------------------------------------- trade */

export type TradeSide = 'buy' | 'sell';

export interface TradeRequest {
  readonly side: TradeSide;
  readonly commodityId: string;
  readonly quantity: number;
}

export interface Quote {
  readonly ok: true;
  readonly unitPriceMinor: number;
  readonly totalMinor: number;
}

export interface TradeReceipt {
  readonly side: TradeSide;
  readonly settlementId: string;
  readonly commodityId: string;
  readonly quantity: number;
  readonly unitPriceMinor: number;
  readonly totalMinor: number;
  readonly purseAfterMinor: number;
  readonly heldAfter: number;
  readonly holdMassAfterKg: number;
  readonly text: string;
}

/** Price and total for a request at a settlement; checks only the arithmetic bounds. */
export function quoteTrade(data: TradeLabData, settlementId: string, req: TradeRequest): Quote | Refusal {
  const price = data.price(settlementId, req.commodityId);
  if (!price) return refuse(`Nothing to trade in ${req.commodityId} here.`);
  if (!Number.isSafeInteger(req.quantity) || req.quantity < 1 || req.quantity > MAX_TRADE_UNITS)
    return refuse(`Trade between 1 and ${MAX_TRADE_UNITS} units.`);
  const unit = req.side === 'buy' ? price.buy : price.sell;
  const total = unit * req.quantity;
  if (!Number.isSafeInteger(total) || total > MAX_MINOR) return refuse('That order is too large.');
  return { ok: true, unitPriceMinor: unit, totalMinor: total };
}

/** One atomic trade at the docked settlement: either every field changes or none does. */
export function executeTrade(
  data: TradeLabData,
  save: TradeLabSave,
  req: TradeRequest,
  ship: ShipReading,
  capacityKg: number,
): { readonly ok: true; readonly save: TradeLabSave; readonly receipt: TradeReceipt } | Refusal {
  if (!save.dockedAt) return refuse('Dock at a settlement to trade.');
  const dock = checkDock(data, ship, save.dockedAt);
  if (!dock.ok) return dock;
  const commodity = data.commodity(req.commodityId);
  if (!commodity) return refuse(`Unknown commodity ${req.commodityId}.`);
  const quote = quoteTrade(data, save.dockedAt, req);
  if (!quote.ok) return quote;
  const held = save.hold[commodity.id] ?? 0;
  let purse = save.purseMinor,
    hold = save.hold;
  if (req.side === 'buy') {
    if (quote.totalMinor > purse)
      return refuse(`Not enough silver: ${formatMoney(quote.totalMinor, data.currency)} needed.`);
    if (req.quantity > holdSpaceUnits(data, hold, capacityKg, commodity.id))
      return refuse(`The hold has room for ${units(holdSpaceUnits(data, hold, capacityKg, commodity.id), commodity)}.`);
    purse -= quote.totalMinor;
    hold = withUnits(hold, commodity.id, req.quantity);
  } else {
    if (req.quantity > held)
      return refuse(`The hold carries ${units(held, commodity)} of ${commodity.name.toLowerCase()}.`);
    if (purse > MAX_MINOR - quote.totalMinor) return refuse('Make room in your purse for the sale.');
    purse += quote.totalMinor;
    hold = withUnits(hold, commodity.id, -req.quantity);
  }
  const settlement = data.settlement(save.dockedAt)!;
  const money = formatMoney(quote.totalMinor, data.currency);
  const receipt: TradeReceipt = {
    side: req.side,
    settlementId: settlement.id,
    commodityId: commodity.id,
    quantity: req.quantity,
    unitPriceMinor: quote.unitPriceMinor,
    totalMinor: quote.totalMinor,
    purseAfterMinor: purse,
    heldAfter: hold[commodity.id] ?? 0,
    holdMassAfterKg: holdMassKg(data, hold),
    text: `${req.side === 'buy' ? 'Bought' : 'Sold'} ${units(req.quantity, commodity)} of ${commodity.name.toLowerCase()} ${
      req.side === 'buy' ? 'for' : 'and received'
    } ${money} at ${settlement.name}.`,
  };
  let captain = save.captain;
  if (req.commodityId === 'olive-oil' && !captain.profitMinor) {
    if (req.side === 'buy' && save.dockedAt === 'velastra') {
      captain = { ...captain, oilUnits: captain.oilUnits + req.quantity };
    } else if (req.side === 'sell') {
      const delivered = Math.min(req.quantity, captain.oilUnits);
      const margin =
        save.dockedAt === 'torre-grigia' ? quote.unitPriceMinor - data.price('velastra', 'olive-oil')!.buy : 0;
      captain = {
        ...captain,
        oilUnits: margin * delivered > 0 ? 0 : captain.oilUnits - delivered,
        profitMinor: Math.max(0, margin * delivered),
      };
    }
  }
  return {
    ok: true,
    save: { ...save, captain, purseMinor: purse, hold, storedOilUnits: captain.profitMinor ? 0 : save.storedOilUnits },
    receipt,
  };
}

/* --------------------------------------------------------------- fishing */

export interface FishingCalendar {
  readonly season: Season;
  readonly dayPhase: DayPhase;
}

export interface CatchReceipt {
  readonly castId: number;
  readonly groundId: string;
  readonly commodityId: string;
  readonly units: number;
  readonly elapsedSec: number;
  readonly bout: boolean;
  readonly variationBp: number;
  /** The catch before the hold capped it. */
  readonly netted: number;
  readonly text: string;
}

/** The charted ground whose circle holds `pos`, nearest centre first. */
export function groundAt(data: TradeLabData, pos: Vec2): FishingGround | undefined {
  let best: FishingGround | undefined,
    bestD = Infinity;
  for (const g of data.grounds) {
    const d = distance(pos, g.centre);
    if (g.charted && d <= g.radiusM && d < bestD) {
      best = g;
      bestD = d;
    }
  }
  return best;
}

const fishingSpeedOk = (data: TradeLabData, ship: ShipReading): boolean =>
  ship.anchored || ship.speedMs < knotsToMs(data.fishing.maxSpeedKn);

/** Seconds since the nets went in, and how long until they can be hauled or are full. */
export function castProgress(data: TradeLabData, cast: FishingCast, nowSec: number) {
  const elapsedSec = Math.max(0, nowSec - cast.startSec);
  return {
    elapsedSec,
    readyInSec: Math.max(0, data.fishing.minCastSec - elapsedSec),
    fullInSec: Math.max(0, data.fishing.maxCastSec - elapsedSec),
  };
}

/** Deterministic ±20 % (by default) per (ground, character, cast), in ten-thousandths. */
export function catchVariationBp(data: TradeLabData, groundId: string, castId: number): number {
  const { variationMinBp: lo, variationMaxBp: hi } = data.fishing;
  return lo + (scheduleHash(`fishing/${groundId}/${data.characterId}/${castId}`) % (hi - lo + 1));
}

/** Units netted: rate × whole seconds (capped at the longest cast) × bout × variation, floored. */
export function nettedUnits(data: TradeLabData, cast: FishingCast, elapsedSec: number): number {
  const seconds = Math.min(Math.floor(Math.max(0, elapsedSec)), data.fishing.maxCastSec);
  const bout = cast.bout ? data.fishing.boutMultiplierBp : 10000;
  // BigInt keeps the product exact for every validated input (up to 3.6e18), not only the shipped data.
  const scaled =
    BigInt(cast.unitsPerHour) * BigInt(seconds) * BigInt(bout) * BigInt(catchVariationBp(data, cast.groundId, cast.id));
  return Number(scaled / 360_000_000_000n);
}

export function runningCatch(ground: FishingGround, calendar: FishingCalendar) {
  return ground.catches.find(
    (rule) => rule.seasons.includes(calendar.season) && rule.dayPhases.includes(calendar.dayPhase),
  );
}

export function castNets(
  data: TradeLabData,
  save: TradeLabSave,
  ctx: {
    readonly ship: ShipReading;
    readonly calendar: FishingCalendar;
    readonly bout: boolean;
    readonly nowSec: number;
  },
): { readonly ok: true; readonly save: TradeLabSave; readonly cast: FishingCast } | Refusal {
  if (save.cast) return refuse('The nets are already out.');
  if (save.dockedAt) return refuse('Undock before casting nets.');
  const ground = groundAt(data, ctx.ship.pos);
  if (!ground) return refuse('Sail onto a charted fishing ground to cast nets.');
  if (!fishingSpeedOk(data, ctx.ship))
    return refuse(`Heave to below ${data.fishing.maxSpeedKn} kn or anchor to cast nets.`);
  const until = save.cooldowns[ground.id] ?? -Infinity;
  if (ctx.nowSec < until)
    return refuse(`The fish at ${ground.name} have scattered. Cast again in ${Math.ceil(until - ctx.nowSec)} s.`);
  const rule = runningCatch(ground, ctx.calendar);
  if (!rule) return refuse(`Nothing is running at ${ground.name} at this hour.`);
  const cast: FishingCast = {
    id: save.nextActionId,
    groundId: ground.id,
    centre: { ...ground.centre },
    commodityId: rule.commodityId,
    unitsPerHour: rule.unitsPerHour,
    startSec: ctx.nowSec,
    bout: ctx.bout,
  };
  return { ok: true, cast, save: { ...save, cast, nextActionId: save.nextActionId + 1 } };
}

/** Called as the ship sails: nets foul (no catch) if it leaves the ground or makes way. */
export function watchCast(
  data: TradeLabData,
  save: TradeLabSave,
  ship: ShipReading,
): { readonly save: TradeLabSave; readonly fouled: string | null } {
  const cast = save.cast;
  if (!cast) return { save, fouled: null };
  const ground = data.ground(cast.groundId);
  let fouled: string | null = null;
  if (!ground || distance(ship.pos, cast.centre) > ground.radiusM)
    fouled = `Nets fouled and lost their catch: the ship left ${ground?.name ?? 'the ground'}.`;
  else if (!fishingSpeedOk(data, ship))
    fouled = `Nets fouled and lost their catch: the ship made way above ${data.fishing.maxSpeedKn} kn.`;
  return fouled ? { save: { ...save, cast: null }, fouled } : { save, fouled };
}

export function haulNets(
  data: TradeLabData,
  save: TradeLabSave,
  ctx: { readonly ship: ShipReading; readonly nowSec: number; readonly capacityKg: number },
): { readonly ok: true; readonly save: TradeLabSave; readonly receipt: CatchReceipt } | Refusal {
  const cast = save.cast;
  if (!cast) return refuse('No nets are out.');
  const ground = data.ground(cast.groundId);
  const commodity = data.commodity(cast.commodityId);
  if (!ground || !commodity) return refuse('The cast refers to unknown data.');
  const { elapsedSec, readyInSec } = castProgress(data, cast, ctx.nowSec);
  if (readyInSec > 0) return refuse(`The nets need ${Math.ceil(readyInSec)} s more before hauling.`);
  const watched = watchCast(data, save, ctx.ship);
  if (watched.fouled) return refuse(watched.fouled);
  const netted = nettedUnits(data, cast, elapsedSec);
  const caught = Math.min(netted, holdSpaceUnits(data, save.hold, ctx.capacityKg, commodity.id));
  const receipt: CatchReceipt = {
    castId: cast.id,
    groundId: ground.id,
    commodityId: commodity.id,
    units: caught,
    elapsedSec: Math.min(Math.floor(elapsedSec), data.fishing.maxCastSec),
    bout: cast.bout,
    variationBp: catchVariationBp(data, ground.id, cast.id),
    netted,
    text:
      `Hauled ${units(caught, commodity)} of ${commodity.name.toLowerCase()} at ${ground.name}` +
      (cast.bout ? ' while the tuna were feeding' : '') +
      (caught < netted ? `; ${netted - caught} more did not fit in the hold.` : '.'),
  };
  return {
    ok: true,
    receipt,
    save: {
      ...save,
      cast: null,
      hold: withUnits(save.hold, commodity.id, caught),
      cooldowns: { ...save.cooldowns, [ground.id]: ctx.nowSec + data.fishing.cooldownSec },
    },
  };
}
