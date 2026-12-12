/**
 * Lab trading and fishing data (docs/decisions.md 2026-12-09): settlements, commodities, fixed
 * prices and fishing grounds from `shared/data/economy/`, validated once. Pure: no DOM, no clock.
 */
import type { DayPhase, FishingGroundKind, Season, Vec2, WildlifeHabitat } from '@aos/contracts';

export interface Commodity {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly unitPlural: string;
  /** Mass of one unit in the hold, whole kilograms. */
  readonly unitMassKg: number;
  readonly stackLimit: number;
}

export interface Settlement {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly placeId: string;
  /** Village centre on land. */
  readonly pos: Vec2;
  /** Shore end of the landing; `seawardDeg` is the compass bearing from it out to sea. */
  readonly quay: Vec2 & { readonly seawardDeg: number };
  /** Anchorage in navigable water. A ship docks within `dockRadiusM` of it. */
  readonly harbour: Vec2;
  readonly berth: Vec2 & { readonly headingDeg: number };
  readonly dockRadiusM: number;
  readonly exports: readonly string[];
  readonly imports: readonly string[];
}

/** Integer minor units per unit: the captain pays `buy` and receives `sell`; `sell < buy`. */
export interface PricePair {
  readonly buy: number;
  readonly sell: number;
}

export interface Currency {
  readonly id: string;
  readonly name: string;
  readonly minorName: string;
  readonly minorPerMajor: number;
}

export interface FishingCatch {
  readonly commodityId: string;
  readonly seasons: readonly Season[];
  readonly dayPhases: readonly DayPhase[];
  /** Whole units per hour of nets in the water, before the bout multiplier and variation. */
  readonly unitsPerHour: number;
}

export interface FishingGround {
  readonly id: string;
  readonly name: string;
  readonly kind: FishingGroundKind;
  readonly habitat: WildlifeHabitat;
  readonly centre: Vec2;
  readonly radiusM: number;
  readonly catches: readonly FishingCatch[];
  /** Wildlife species whose scheduled presence at the ground is a feeding bout. */
  readonly cueSpeciesIds: readonly string[];
  readonly charted: boolean;
}

export interface FishingRules {
  readonly maxSpeedKn: number;
  readonly minCastSec: number;
  readonly maxCastSec: number;
  readonly cooldownSec: number;
  /** Ten-thousandths: 15000 is ×1.5. */
  readonly boutMultiplierBp: number;
  readonly variationMinBp: number;
  readonly variationMaxBp: number;
}

export interface TradeLabSources {
  readonly settlements: { readonly regionId: string; readonly settlements: readonly Settlement[] };
  readonly commodities: { readonly commodities: readonly Commodity[] };
  readonly trade: {
    readonly currency: Currency;
    readonly entrepotSlots: number;
    readonly startingPurseMinor: number;
    readonly characterId: string;
    readonly docking: { readonly maxSpeedKn: number };
    readonly fishing: FishingRules;
    readonly prices: Readonly<Record<string, Readonly<Record<string, PricePair>>>>;
  };
  readonly grounds: { readonly regionId: string; readonly grounds: readonly FishingGround[] };
}

export interface TradeLabData {
  readonly regionId: string;
  readonly currency: Currency;
  readonly entrepotSlots: number;
  readonly startingPurseMinor: number;
  readonly characterId: string;
  readonly dockMaxSpeedKn: number;
  readonly fishing: FishingRules;
  readonly commodities: readonly Commodity[];
  readonly settlements: readonly Settlement[];
  readonly grounds: readonly FishingGround[];
  commodity(id: string): Commodity | undefined;
  settlement(id: string): Settlement | undefined;
  ground(id: string): FishingGround | undefined;
  price(settlementId: string, commodityId: string): PricePair | undefined;
}

const validId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];
const DAY_PHASES: readonly DayPhase[] = ['dawn', 'day', 'dusk', 'night'];
/** Above this a purse, price or total could lose integer precision in sums. */
export const MAX_MINOR = 1e12;

const positiveInt = (n: unknown, max = MAX_MINOR): n is number =>
  Number.isSafeInteger(n) && (n as number) > 0 && (n as number) <= max;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const point = (p: Vec2 | undefined): boolean => !!p && finite(p.x) && finite(p.z);

function uniqueIds(kind: string, entries: readonly { id: string }[]): void {
  if (entries.length === 0) throw new RangeError(`No ${kind} defined`);
  for (const e of entries) if (!validId.test(e.id)) throw new RangeError(`Invalid ${kind} id ${String(e.id)}`);
  if (new Set(entries.map((e) => e.id)).size !== entries.length) throw new RangeError(`Duplicate ${kind} id`);
}

/** Validates the JSON once; throws RangeError on anything a trade or catch could mis-handle. */
export function prepareTradeLab(src: TradeLabSources): TradeLabData {
  const { trade } = src;
  if (!positiveInt(trade.entrepotSlots, 256)) throw new RangeError('Invalid entrepôt capacity');
  const commodities = src.commodities.commodities;
  const settlements = src.settlements.settlements;
  const grounds = src.grounds.grounds;
  uniqueIds('commodity', commodities);
  uniqueIds('settlement', settlements);
  uniqueIds('fishing ground', grounds);
  if (src.settlements.regionId !== src.grounds.regionId)
    throw new RangeError('Settlements and grounds differ in region');
  const commodityById = new Map(commodities.map((c) => [c.id, c]));
  for (const c of commodities) {
    if (!positiveInt(c.unitMassKg, 100000) || !positiveInt(c.stackLimit, 999) || !c.name || !c.unit || !c.unitPlural)
      throw new RangeError(`Invalid commodity ${c.id}`);
  }
  for (const s of settlements) {
    if (
      !point(s.berth) ||
      !finite(s.berth.headingDeg) ||
      s.berth.headingDeg < 0 ||
      s.berth.headingDeg >= 360 ||
      !point(s.pos) ||
      !point(s.harbour) ||
      !point(s.quay) ||
      !(finite(s.dockRadiusM) && s.dockRadiusM > 0)
    )
      throw new RangeError(`Invalid settlement geometry ${s.id}`);
    for (const id of [...s.exports, ...s.imports])
      if (!commodityById.has(id)) throw new RangeError(`Settlement ${s.id} trades unknown commodity ${id}`);
    const table = trade.prices[s.id];
    if (!table) throw new RangeError(`No prices for ${s.id}`);
    for (const id of Object.keys(table))
      if (!commodityById.has(id)) throw new RangeError(`Unknown priced commodity ${id}`);
    for (const c of commodities) {
      const p = table[c.id];
      // sell < buy at every port: an immediate round trip in one port can never profit.
      if (!p || !positiveInt(p.buy) || !positiveInt(p.sell) || p.sell >= p.buy)
        throw new RangeError(`Invalid price for ${c.id} at ${s.id}`);
    }
  }
  for (const id of Object.keys(trade.prices))
    if (!settlements.some((s) => s.id === id)) throw new RangeError(`Prices for unknown settlement ${id}`);
  const f = trade.fishing;
  if (
    !positiveInt(f.minCastSec, 3600) ||
    !positiveInt(f.maxCastSec, 3600) ||
    f.minCastSec > f.maxCastSec ||
    !(Number.isSafeInteger(f.cooldownSec) && f.cooldownSec >= 0 && f.cooldownSec <= 86400) ||
    !positiveInt(f.boutMultiplierBp, 100000) ||
    !positiveInt(f.variationMinBp, 100000) ||
    !positiveInt(f.variationMaxBp, 100000) ||
    f.variationMinBp > f.variationMaxBp ||
    !(finite(f.maxSpeedKn) && f.maxSpeedKn > 0) ||
    !(finite(trade.docking.maxSpeedKn) && trade.docking.maxSpeedKn > 0)
  )
    throw new RangeError('Invalid fishing or docking rules');
  for (const g of grounds) {
    if (!point(g.centre) || !(finite(g.radiusM) && g.radiusM > 0) || g.catches.length === 0)
      throw new RangeError(`Invalid fishing ground ${g.id}`);
    for (const c of g.catches) {
      if (
        !commodityById.has(c.commodityId) ||
        !positiveInt(c.unitsPerHour, 100000) ||
        c.seasons.some((s) => !SEASONS.includes(s)) ||
        c.dayPhases.some((p) => !DAY_PHASES.includes(p))
      )
        throw new RangeError(`Invalid catch at ${g.id}`);
    }
  }
  const c = trade.currency;
  if (!validId.test(c.id) || !c.name || !c.minorName || !positiveInt(c.minorPerMajor, 10000))
    throw new RangeError('Invalid currency');
  if (!positiveInt(trade.startingPurseMinor) || !validId.test(trade.characterId))
    throw new RangeError('Invalid starting purse or character');

  const settlementById = new Map(settlements.map((s) => [s.id, s]));
  const groundById = new Map(grounds.map((g) => [g.id, g]));
  return {
    regionId: src.settlements.regionId,
    currency: c,
    entrepotSlots: trade.entrepotSlots,
    startingPurseMinor: trade.startingPurseMinor,
    characterId: trade.characterId,
    dockMaxSpeedKn: trade.docking.maxSpeedKn,
    fishing: f,
    commodities,
    settlements,
    grounds,
    commodity: (id) => commodityById.get(id),
    settlement: (id) => settlementById.get(id),
    ground: (id) => groundById.get(id),
    price: (settlementId, commodityId) => trade.prices[settlementId]?.[commodityId],
  };
}
