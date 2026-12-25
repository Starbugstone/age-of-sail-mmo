import { foods, consume, priceFood } from './foodStores';
import { fishingHome, fishingTrip } from './fishingBoats';
import type { Observation } from './marketBook';
import rules from '@shared/data/economy/coastal-markets.json';
import { foodDelays } from '@shared/data/economy/market-events.json';
import { commodities as staples } from '@shared/data/economy/commodities.json';
import catalogue from '@shared/data/economy/goods.json';
import portGoods from '@shared/data/economy/port-goods.json';
import { availableKg, gunPairs } from './armament';
import { noteDeed } from './captainLog/soloLog';
import { haggleAt, haggled, spaceKg, type Haggle } from './company/companyRules';
import { noteBusiness } from './calling/soloCalling';
import { crewWorked, readSoloCompany, type Till } from './company/soloCompany';
import { cargoCapacityKg } from '@shared/data/ships/hero-merchant.json';
import { catches, catchBonus, offshoreCargo, stockId } from './fishCatch';
import type { GroundKind } from './fishing';
import type { Town } from './chart';
import { soloMerchant } from './merchantSupply';
import {
  kindOf,
  regionOf,
  soloEvents,
  targetRange,
  quietTicks,
  type RegionalEvents,
  type Shift,
} from './regionalEvents';
import type { SoloStore } from './soloStore';
import { dressBoard, helped, soloCrises, type Crises, type SoloPart } from './crisis/crisisRules';
export { cargoCapacityKg };
export type GoodClass = 'staple' | 'speciality' | 'luxury';
export type Commodity = Pick<
  (typeof staples)[number],
  'id' | 'name' | 'unit' | 'unitPlural' | 'unitMassKg' | 'stackLimit'
> & { class: GoodClass };
/** Goods available for purchase: the seven staples, then the regional specialities and luxuries. */
export const commodities: Commodity[] = [
  ...staples.map((c) => ({ ...c, class: 'staple' as const })),
  ...catalogue.goods.map(({ id, name, unit, unitPlural, unitMassKg, stackLimit, class: kind }) => ({
    id,
    name,
    unit,
    unitPlural,
    unitMassKg,
    stackLimit,
    class: kind as GoodClass,
  })),
];
export const cargoGoods: Commodity[] = [
  ...commodities,
  ...offshoreCargo.map((c) => ({ ...c, class: 'speciality' as const })),
];
export const goodsById = new Map(cargoGoods.map((c) => [c.id, c]));
export type Side = 'buy' | 'sell' | 'store' | 'withdraw';
/** A buy carries the most it may cost, a sale the least it may earn; transfers carry neither (docs/api.md#markets). */
export type Order = {
  commandId: string;
  commodity: string;
  side: Side;
  units: number;
  epoch: number;
  maxTotal?: number;
  minTotal?: number;
};
/** What a filled market order cost or earned, as the server's receipt reports it. */
export type Receipt = { total?: number };
type Quantities = Record<string, number>;
/** What each store's cargo cost in soldi; null where the cost was never recorded. */
export type Costs = { hold: Record<string, number | null>; entrepot: Record<string, number | null> };
export type IndexEntry = { average: number; ports: number };
export type News = { port: string; name: string; commodity: string; kind: 'short' | 'glut'; km: number };
export type Board = Partial<Observation> & {
  known?: Record<string, Board>;
  refits?: string[];
  /** Hold the officers' gear takes; negative when the carpenter found room. */
  berthKg?: number;
  haggle?: Haggle;
  lines?: Record<string, Line>;
  quotes?: Record<string, PublicQuote>;
  entrepot?: Quantities;
  hold: Quantities;
  purse: number;
  stock: Quantities;
  cost?: Costs;
  index?: { tick: number; goods: Record<string, IndexEntry> };
  news?: News[];
  /** Regional events in force at this town (server boards only; check with parseEvents). */
  events?: unknown;
};
export type Saved = Pick<Board, 'hold' | 'purse' | 'entrepot'> & {
  shipyard?: { item: string }[];
  /** The stock after the last order, its tick, and the merchant units inside it (absent before #30: none). */
  markets: Record<string, { units: number; tick: number; merchant?: number }>;
  /** An outpost's store after the last sale to it (outpostStores.ts). */
  outposts?: Record<string, { units: number; tick: number }>;
  relief?: Record<string, { good: string; observedAt: number }>;
  /** This captain's part in the last town crisis they helped with (docs/town-crises.md). */
  crisis?: SoloPart;
  cost?: Costs;
};
export type Trade = {
  export: string;
  import: string;
  staples: string[];
  makes: string[];
  wants: string[];
  /** Trading-merchant calls a day per listed good (absent: none). */
  traffic?: Record<string, number>;
  /** Percent a wanting town pays on top of wantBias for its distance from the nearest maker (absent: none). */
  premium?: Record<string, number>;
};
const prices: Record<string, number> = rules.baseMinor;
const regional = new Map(catalogue.goods.map((g) => [g.id, g]));
/** Global good order: the index of a good feeds its per-town price variation. */
const order = [...Object.keys(prices), ...regional.keys()];
const table = portGoods.towns as Record<string, Trade>;
export function trade(id: string): Trade {
  const row = table[id];
  if (!row) throw Error('No goods for ' + id + ': regenerate port-goods.json.');
  return row;
}
// Mirror MarketRules::lines. The table (tools/economy/port-goods.mjs) says what each town trades.
export function profile(town: Pick<Town, 'id' | 'rank'>) {
  const seed = Number(town.id.slice(3));
  const t = trade(town.id);
  const tier = rules.tiers[town.rank - 1]!;
  const listed = new Set([...t.staples, ...t.makes, ...t.wants]);
  const goods = order.filter((id) => listed.has(id));
  function line(id: string) {
    const good = regional.get(id);
    const code = Math.floor(seed / 13) + order.indexOf(id) * 37;
    const made = t.makes.includes(id);
    const bias =
      id === t.export
        ? -22
        : id === t.import
          ? 25
          : made
            ? -catalogue.produceBias
            : t.wants.includes(id)
              ? catalogue.wantBias
              : 0;
    // A scarce good is stocked deeper where it is made; distance from the nearest maker raises the price only.
    const reserve = good
      ? Math.max(4, Math.floor((tier.reserve * good.reservePercent) / 100)) * (made ? (good.makerReserve ?? 1) : 1)
      : tier.reserve;
    const premium = t.premium?.[id] ?? 0;
    const target = Math.max(2, Math.floor((reserve * (100 - bias + (code % 15) - 7)) / 100));
    const extra = town.rank === 1 ? Math.sign(bias) * rules.hub.extraBias : 0;
    const swing = town.rank === 1 ? (bias ? rules.hub.tradeSwing : rules.hub.ordinarySwing) : tier.swing;
    const value = Math.floor(
      ((good?.baseMinor ?? prices[id]!) * (100 + bias + extra + premium + (code % 11) - 5)) / 100,
    );
    // Recovery scales with the line (the tier flow at the tier reserve, a share of it for a small
    // line) and with its merchant traffic: recoveryCallsPerDay calls a day double it.
    const busy = rules.merchants.recoveryCallsPerDay,
      den = tier.reserve * busy;
    const flow = Math.max(1, Math.floor((tier.flow * target * (busy + (t.traffic?.[id] ?? 0)) + den - 1) / den));
    // One unit never moves the price by more than stepCapPercent: a line of a few units swings less than its tier.
    return { target, value, flow, swing: Math.min(swing, rules.stepCapPercent * target) };
  }
  return { tier, supply: t.export, demand: t.import, makes: t.makes, wants: t.wants, goods, line };
}
export type Line = ReturnType<ReturnType<typeof profile>['line']> & {
  cause?: string;
  bonusMinor?: number;
  substituteBp?: number;
  residentReserve?: number;
  /** The officers' word on a whole order here. Posted prices stay the town's own. */
  haggle?: Haggle;
};

/** Mirror MarketRules::shifted: the one place an event touches a line. Flow and swing are kept. */
export function shifted(line: Line, shift: Shift): Line {
  if (shift.target === 0 && shift.value === 0) return line;
  return {
    ...line,
    target: Math.max(2, Math.floor((line.target * (100 + shift.target)) / 100)),
    value: Math.max(1, Math.floor((line.value * (100 + shift.value)) / 100)),
  };
}
/** Mirror MarketRules::lines for one good: the line in force during the half hour starting at `tick`. */
export function lineAt(town: Pick<Town, 'id' | 'rank'>, id: string, tick: number, events: RegionalEvents = soloEvents) {
  return shifted(profile(town).line(id), events.shift(regionOf(town.id), id, tick));
}
/** Mirror MarketRules::MAX_CATCHUP_TICKS. */
export const maxCatchupTicks = 1440;
/**
 * Mirror MarketRules::advance: stock advanced from tick `from` to `to`, each half hour at the line
 * in force during it (the old rate up to an event boundary, the new one after). Starts at the
 * region's last quiet run when the line has surely settled there, else at most maxCatchupTicks back.
 */
export function advance(
  town: Pick<Town, 'id' | 'rank'>,
  id: string,
  units: number,
  from: number,
  to: number,
  policy: (line: Line) => Line = (line) => line,
  events: RegionalEvents = soloEvents,
) {
  const base = profile(town).line(id);
  const calm = policy(base);
  if (to <= from || calm.flow === 0) return units;
  const region = regionOf(town.id);
  const q = events.settled(region, from, to);
  if (q !== null) {
    const low = policy(shifted(base, { target: targetRange[0], value: 0 })).target;
    const high = policy(shifted(base, { target: targetRange[1], value: 0 })).target;
    const reach = Math.max(Math.abs(units - calm.target), calm.target - low, high - calm.target);
    if (reach <= quietTicks * calm.flow) [units, from] = [calm.target, q];
  }
  from = Math.max(from, to - maxCatchupTicks);
  let at = from;
  const lineOf = (k: number) => policy(shifted(base, events.shift(region, id, k)));
  for (const next of events.changes(region, id, from, to)) {
    units = recover(lineOf(at), units, next - at);
    at = next;
  }
  return recover(lineOf(at), units, to - at);
}
/** Mirror MarketRules::rest: an untouched line's stock, its calm target advanced through the events. */
export function rest(town: Pick<Town, 'id' | 'rank'>, id: string, tick: number, events: RegionalEvents = soloEvents) {
  return advance(town, id, profile(town).line(id).target, 0, tick, undefined, events);
}
export type Band = 'plenty' | 'low' | 'scarce';
export type PublicQuote = {
  residentsOnly?: boolean;
  cause?: string;
  buy: number;
  sell: number;
  stockBand: Band;
  roomBand: Band;
};
export type Offer = Partial<Observation> & PublicQuote & { port: string };

export function availableUnits(line: Line, stock: number) {
  return Math.max(0, stock - (line.residentReserve ?? 0));
}

export function stockBand(units: number, target: number): Band {
  const { lowAtPercent, plentyAtPercent } = rules.stockBands;
  if (100 * units >= plentyAtPercent * target) return 'plenty';
  return 100 * units >= lowAtPercent * target ? 'low' : 'scarce';
}

/**
 * Public prices, even in a solo game: the next unit on the live curve, with supply and room for
 * deliveries banded from the live stock. Mirrors MarketRules::publicQuote.
 */
export function publicQuote(line: Line, stock: number): PublicQuote {
  return {
    ...(line.cause ? { cause: line.cause } : {}),
    buy: unitPrice(line, 'buy', stock),
    sell: unitPrice(line, 'sell', stock),
    ...(line.residentReserve && stock <= line.residentReserve ? { residentsOnly: true } : {}),
    stockBand: stockBand(availableUnits(line, stock), line.target),
    roomBand: stockBand(2 * line.target - stock, line.target),
  };
}
// The town buys offshore catches into its ordinary fish stock. The bonus belongs to the cargo.
export function cargoLine(line: Line, id: string): Line {
  const bonusMinor = catchBonus(id);
  return bonusMinor ? { ...line, bonusMinor } : line;
}
export function boardLine(board: Board, id: string) {
  const line = board.lines?.[stockId(id)];
  return line && { ...cargoLine(line, id), ...(board.haggle && { haggle: board.haggle }) };
}
export function posted(board: Board, id: string): PublicQuote | undefined {
  const key = stockId(id);
  const line = boardLine(board, id);
  if (line) return publicQuote(line, board.stock[key] ?? line.target);
  const q = board.quotes?.[key];
  return q && key !== id ? { ...q, sell: q.sell + catchBonus(id) } : q;
}

export function recover(line: Line, units: number, ticks: number) {
  const diff = line.target - units;
  return units + Math.sign(diff) * Math.min(Math.abs(diff), Math.max(0, ticks) * line.flow);
}
const spread = BigInt(rules.spread);
/**
 * Mirror MarketRules::series: the total for the units in stock slots lo..hi, each priced at its
 * midpoint and rounded once against the captain. Exact in BigInt, so it matches PHP's 64-bit
 * integers for any admin-set line.
 */
function series(line: Line, lo: number, hi: number, buying: boolean) {
  const target = BigInt(line.target),
    swing = BigInt(line.swing),
    n = BigInt(hi - lo + 1);
  const slots = n * (200n * target + swing * (2n * target + 1n)) - swing * n * BigInt(lo + hi);
  const den = 20000n * target;
  const factor = BigInt(line.value) * (100n + (buying ? spread : -spread));
  let scaled = factor * slots;
  if (line.substituteBp !== undefined) {
    const { shortPercent, maxPremium } = rules.foodTrial;
    const threshold = shortPercent * 100;
    for (let slot = lo; slot <= hi; slot++) {
      const full = Math.max(buying ? 0 : line.substituteBp, Math.floor((10000 * (slot - 1)) / line.target));
      if (full >= threshold) break;
      const premium = Math.floor((100 * maxPremium * (threshold - full)) / threshold);
      const price = factor * (200n * target + swing * (2n * (target - BigInt(slot)) + 1n));
      scaled += (price * BigInt(premium)) / 10000n;
    }
  }
  return Number((scaled + (buying ? den - 1n : 0n)) / den) + (buying ? 0 : Number(n) * (line.bonusMinor ?? 0));
}
/** Posted price of the next unit at this live stock. */
export function unitPrice(line: Line, side: 'buy' | 'sell', basis = line.target) {
  return side === 'buy' ? series(line, basis, basis, true) : series(line, basis + 1, basis + 1, false);
}
/** Halfway between the posted buy and sell price: the figure the map-wide average uses. */
export function mid(line: Line, basis = line.target) {
  return Math.floor((unitPrice(line, 'buy', basis) + unitPrice(line, 'sell', basis)) / 2);
}
// Mirror CostBasis::share and CostBasis::after (average-cost method; null means unrecorded).
// Adding units to a held stack counts an unrecorded side as 0, so the stack gets a true average.
export function costShare(cost: number | null, held: number, units: number) {
  return cost === null || held <= 0 ? null : Math.floor((cost * Math.min(units, held)) / held);
}
export function costAfter(cost: number | null, held: number, delta: number, paid: number | null = 0) {
  if (held + delta <= 0) return null;
  if (delta === 0) return cost;
  if (delta > 0) return held === 0 ? paid : (cost ?? 0) + (paid ?? 0);
  const out = costShare(cost, held, -delta);
  return cost === null || out === null ? null : cost - out;
}
/** Whether a held stack has a recorded cost. A recorded zero (a catch into an empty store) counts. */
export function costRecorded(cost: number | null | undefined) {
  return cost !== null && cost !== undefined;
}
/**
 * Average unit cost of a stack in soldi for display and margins, or null when nothing is held.
 * An unrecorded cost (cargo from before costs were kept, often caught fish) reads as 0, so
 * margins still show. Display only: the stored cost stays null and nothing here is written back.
 */
export function paidEach(cost: number | null | undefined, units: number) {
  return units > 0 ? Math.round((cost ?? 0) / units) : null;
}
/** Mirror MarketRules::quote: the order priced along the curve from the live stock, or null if it cannot fill. */
export function quote(line: Line, stock: number, side: 'buy' | 'sell', units: number) {
  if (side === 'buy' && line.bonusMinor) return null;
  if (
    !Number.isSafeInteger(units) ||
    units < 1 ||
    (side === 'buy' ? availableUnits(line, stock) < units : stock + units > 2 * line.target)
  )
    return null;
  const total =
    side === 'buy' ? series(line, stock - units + 1, stock, true) : series(line, stock + 1, stock + units, false);
  return haggled(total, side, line.haggle);
}
/** Mirror MarketRules::limit: the quote widened by the order tolerance, sent as maxTotal or minTotal. */
export function limitTotal(total: number, side: 'buy' | 'sell') {
  const slack = Math.floor((total * rules.orderTolerancePercent) / 100);
  return side === 'buy' ? total + slack : total - slack;
}
/** The order fields for a quote: { maxTotal } for a buy, { minTotal } for a sale. */
export function limitFields(total: number, side: 'buy' | 'sell') {
  return side === 'buy' ? { maxTotal: limitTotal(total, side) } : { minTotal: limitTotal(total, side) };
}
/** Largest n in [0, hi] for which ok(n) holds, given ok is true up to some point and false after. */
function largest(hi: number, ok: (n: number) => boolean) {
  let lo = 0;
  while (lo < hi) {
    const m = Math.ceil((lo + hi) / 2);
    if (ok(m)) lo = m;
    else hi = m - 1;
  }
  return lo;
}
/** Units a purse can buy from this stock, at most `cap`: exact, since a larger order never costs less. */
export function affordable(line: Line, stock: number, purse: number, cap: number) {
  if (line.bonusMinor) return 0;
  return largest(
    Math.max(0, Math.min(cap, availableUnits(line, stock))),
    (n) => quote(line, stock, 'buy', n)! <= purse,
  );
}
/**
 * How many units, at most `cap`, still trade at the posted unit price on average: the order total
 * stays within n × the posted price (buy) or reaches it (sale).
 */
export function priceHolds(line: Line, stock: number, side: 'buy' | 'sell', cap: number) {
  if (side === 'buy' && line.bonusMinor) return 0;
  const room = side === 'buy' ? availableUnits(line, stock) : 2 * line.target - stock;
  const posted = unitPrice(line, side, stock);
  return largest(Math.max(0, Math.min(cap, room)), (n) => {
    const total = quote(line, stock, side, n)!;
    return n === 0 || (side === 'buy' ? total <= n * posted : total >= n * posted);
  });
}
/**
 * Max profitable: the most units, at most `cap`, for which the last unit still pays. A buy is
 * weighed against selling the same units at the resale market; a sale against the average price
 * paid. Each extra unit costs more to buy and earns less to sell, so the margin of the n-th unit
 * only falls and a binary search finds the last profitable one.
 */
export function profitableUnits(cap: number, next: (n: number) => { cost: number | null; gain: number | null }) {
  return largest(Math.max(0, cap), (n) => {
    if (n === 0) return true;
    const { cost, gain } = next(n);
    return cost !== null && gain !== null && gain > cost;
  });
}
/** The n-th unit of an order at its own rounded price, or null past the stock or capacity. */
export function nthUnit(line: Line, stock: number, side: 'buy' | 'sell', n: number) {
  if (side === 'buy' && line.bonusMinor) return null;
  if (side === 'buy' ? availableUnits(line, stock) < n : stock + n > 2 * line.target) return null;
  return unitPrice(line, side, side === 'buy' ? stock - n + 1 : stock + n - 1);
}
export function mass(hold: Quantities) {
  return cargoGoods.reduce((sum, c) => sum + c.unitMassKg * (hold[c.id] ?? 0), 0);
}
export const soloTradeKey = 'maestrale.solo.trade.v1';
export type Manifest = Pick<Board, 'hold' | 'purse' | 'entrepot' | 'refits' | 'berthKg'> & {
  cost?: Pick<Costs, 'hold'> & Partial<Pick<Costs, 'entrepot'>>;
};
/** What takes room beside the cargo: guns, and the officers' gear. */
function mounted(store: SoloStore, save?: Saved | null) {
  const refits = save?.shipyard?.map((row) => row.item).filter((id) => id.startsWith('gun-'));
  const berthKg = spaceKg(readSoloCompany(store));
  return { ...(refits?.length && { refits }), ...(berthKg && { berthKg }) };
}
/** The solo purse and hold, for the officers' pay. */
export function soloTill(store: SoloStore): Till {
  const inventory = soloInventory(store);
  const { purse, hold } = inventory;
  return {
    purse,
    hold,
    freeKg: availableKg(inventory) - mass(hold),
    pay(minor) {
      const save = JSON.parse(store.getItem(soloTradeKey) ?? 'null') as Saved | null;
      store.setItem(soloTradeKey, JSON.stringify({ hold, markets: {}, ...save, purse: purse - minor }));
    },
  };
}
export function soloInventory(store: SoloStore): Manifest {
  const save = JSON.parse(store.getItem(soloTradeKey) ?? 'null') as Saved | null;
  return {
    ...mounted(store, save),
    hold: save?.hold ?? {},
    purse: save?.purse ?? rules.startingPurseMinor,
    cost: { hold: save?.cost?.hold ?? {} },
  };
}
export function savedCargoKg(store: SoloStore) {
  try {
    return mass(soloInventory(store).hold);
  } catch {
    return 0;
  }
}
type Stocks = Saved['markets'];
type Quay = Pick<Town, 'id' | 'rank'>;

/** Freeze the explanation at the quote tick. Famished takes precedence when food is repriced. */
function regionalCause(lines: Record<string, Line>, region: string | null, tick: number, events: RegionalEvents) {
  const event = events.active(region, tick);
  if (!event) return;
  const cause = kindOf(event.kind)?.cause;
  const line = lines[event.commodity];
  if (line && cause) lines[event.commodity] = { ...line, cause };
}

/** Reconstruct the listed stores as one group, including pre-group saves with different ticks. */
export function soloFood(town: Quay, saved: Stocks, now: number, events: RegionalEvents = soloEvents) {
  const tick = Math.floor(now / 1000 / rules.tickSeconds);
  const market = profile(town);
  const region = regionOf(town.id);
  const ids = foods.filter((id) => market.goods.includes(id));
  const units: Quantities = {},
    base: Record<string, Line> = {},
    lines: Record<string, Line> = {},
    start: Quantities = {};
  for (const id of ids) {
    base[id] = market.line(id);
    units[id] = base[id].target;
    const row = saved[town.id + '/' + id];
    if (row) start[id] = Math.min(tick, Math.max(tick - maxCatchupTicks, row.tick));
  }
  const ticks = Object.values(start);
  let from = Math.min(tick, ...ticks);
  const warm = ticks.length < ids.length || Math.max(...ticks) > from;
  if (warm) from = Math.max(0, from - 48);
  const delays = events.foodDelays(town.id, town.rank, from - foodDelays.recoveryTicks, tick + 1);
  if (warm && delays[0]) from = Math.max(0, Math.min(from, delays[0][0] - 48));
  let delay = 0;
  const changes = Object.fromEntries(ids.map((id) => [id, new Set(events.changes(region, id, from, tick))]));
  const steady = !delays.length && !ticks.length && !fishingHome(town.id) && ids.every((id) => !changes[id]!.size);
  for (let at = from; at <= tick; at++) {
    let reserve = 0;
    for (const id of ids) {
      if (start[id] === at) {
        const row = saved[town.id + '/' + id]!;
        units[id] = row.units - (row.merchant ?? 0);
      }
      if (at === from || changes[id]!.has(at)) lines[id] = shifted(base[id]!, events.shift(region, id, at));
      reserve += lines[id]!.target;
    }
    if (at === tick) break;
    if (delays[delay] && at >= delays[delay]![1] + foodDelays.recoveryTicks) delay++;
    const elapsed = delays[delay] && at >= delays[delay]![0] ? at - delays[delay]![1] : foodDelays.recoveryTicks;
    const late = elapsed < 0;
    let need = Math.ceil((reserve * rules.foodTrial.rationPercent) / 100);
    if (late && 100 * ids.reduce((n, id) => n + units[id]!, 0) < reserve * rules.foodTrial.shortPercent) {
      const scaled = need * foodDelays.rationPercent;
      need = Math.floor(((at + 1) * scaled) / 100) - Math.floor((at * scaled) / 100);
      need = Math.min(
        need,
        Math.max(
          0,
          ids.reduce((n, id) => n + units[id]!, 0) - Math.floor((reserve * foodDelays.subsistencePercent) / 100),
        ),
      );
    }
    consume(units, lines, need);
    for (const id of ids) {
      let line = lines[id]!;
      if (elapsed < foodDelays.recoveryTicks && id !== market.supply && units[id]! < line.target) {
        if (late) continue;
        line = { ...line, flow: Math.max(1, Math.floor((line.flow * (elapsed + 1)) / foodDelays.recoveryTicks)) };
      }
      units[id] = recover(line, units[id]!, 1);
    }
    if (steady && at === from && ids.every((id) => units[id] === base[id]!.target)) break;
    if (lines['fresh-fish'])
      units['fresh-fish'] = Math.min(
        2 * lines['fresh-fish'].target,
        units['fresh-fish']! + (fishingTrip(town.id, at + 1)?.units ?? 0),
      );
  }
  const stock: Quantities = {},
    merchant: Quantities = {};
  for (const id of ids) {
    const line = (lines[id] = shifted(base[id]!, events.shift(region, id, tick)));
    merchant[id] = soloMerchant(town.id, id, line.target, now);
    stock[id] = Math.max(0, Math.min(2 * line.target, units[id]! + merchant[id]));
  }
  regionalCause(lines, region, tick, events);
  priceFood(
    lines,
    stock,
    town.rank,
    delays.some(([start, end]) => start <= tick && tick < end) ? market.supply : undefined,
  );
  return Object.fromEntries(
    ids.map((id) => [id, { line: lines[id]!, stock: stock[id]!, merchant: merchant[id]!, tick }]),
  );
}
/**
 * Mirror PortMarket::project: the saved balance (stock less the merchant units it held) recovered
 * toward the line in force on each half hour, through the public event schedule (an untouched line
 * starts from rest()), plus the merchant units at `now`, clamped to the stalls' capacity.
 */
export function soloListing(
  town: Pick<Town, 'id' | 'rank'>,
  id: string,
  at: Saved['markets'][string] | undefined,
  now: number,
  events: RegionalEvents = soloEvents,
) {
  if (foods.includes(id)) return soloFood(town, at ? { [town.id + '/' + id]: at } : {}, now, events)[id]!;
  const tick = Math.floor(now / 1000 / rules.tickSeconds);
  const line = lineAt(town, id, tick, events);
  const merchant = soloMerchant(town.id, id, line.target, now);
  const units = at
    ? advance(town, id, at.units - (at.merchant ?? 0), at.tick, tick, undefined, events)
    : rest(town, id, tick, events);
  return { line, stock: Math.max(0, Math.min(2 * line.target, units + merchant)), merchant, tick };
}
/** A solo town's lines with its crisis on them, as the board shows them and orders fill (PortMarket::project). */
function inCrisis(
  crises: Crises,
  part: SoloPart | undefined,
  town: string,
  lines: Record<string, Line>,
  tick: number,
): Record<string, Line> {
  const { export: out, makes } = trade(town);
  return dressBoard(crises, part, town, lines, [out, ...makes], tick);
}
/** `soloListing` or a stall of `soloFood` as a buyer or seller meets it at `now`. */
export function postedLine(
  town: string,
  id: string,
  line: Line,
  part: SoloPart | undefined,
  now: number,
  crises: Crises = soloCrises,
) {
  return inCrisis(crises, part, town, { [id]: line }, Math.floor(now / 1000 / rules.tickSeconds))[id]!;
}
/** One snapshot of the save and clock, using the same balances as each quay. */
export function soloOffers(
  store: SoloStore,
  towns: Town[],
  id: string,
  now = Date.now(),
  events: RegionalEvents = soloEvents,
  crises: Crises = soloCrises,
): Offer[] {
  const saved = soloStocks(store);
  const part = soloPart(store);
  const offers: Offer[] = [];
  for (const town of towns) {
    const market = profile(town);
    if (!market.goods.includes(id)) continue;
    const { line, stock } = foods.includes(id)
      ? soloFood(town, saved, now, events)[id]!
      : soloListing(town, id, saved[town.id + '/' + id], now, events);
    offers.push({ port: town.id, ...publicQuote(postedLine(town.id, id, line, part, now, crises), stock) });
  }
  return offers;
}
export function soloMarket(
  store: SoloStore,
  town: Town,
  order?: Order,
  now = Date.now(),
  events: RegionalEvents = soloEvents,
  crises: Crises = soloCrises,
): Board & { receipt?: Receipt } {
  const save = (JSON.parse(store.getItem(soloTradeKey) ?? 'null') as Saved | null) ?? {
    purse: rules.startingPurseMinor,
    hold: {},
    markets: {},
  };
  const market = profile(town);
  const stock: Quantities = {};
  const lines: Record<string, Line> = {};
  const merchant: Quantities = {};
  let receipt: Receipt | undefined;
  const food = soloFood(town, save.markets, now, events);
  for (const id of market.goods) {
    const listing = food[id] ?? soloListing(town, id, save.markets[town.id + '/' + id], now, events);
    lines[id] = listing.line;
    stock[id] = listing.stock;
    merchant[id] = listing.merchant;
  }
  const tick = Math.floor(now / 1000 / rules.tickSeconds);
  const board = () => inCrisis(crises, save.crisis, town.id, lines, tick);
  const aboard = mounted(store, save);
  const haggle = haggleAt(readSoloCompany(store), gunPairs(aboard.refits ?? []), town.rank);
  if (order) {
    const { commodity: id, side, units } = order;
    const key = stockId(id);
    const current = stock[key]!;
    const transfer = side === 'store' || side === 'withdraw';
    const good = goodsById.get(id);
    if (
      !good ||
      !Number.isSafeInteger(units) ||
      units < 1 ||
      units > Math.floor(Math.max(cargoCapacityKg, availableKg(aboard)) / good.unitMassKg)
    )
      throw Error('Invalid lot.');
    if (!transfer && (!lines[key] || (side === 'buy' && key !== id)))
      throw Error(town.name + ' does not trade ' + good.name + '.');
    // The same limit order as MarketService: a better total fills, a worse one only up to the limit.
    const total = transfer ? 0 : quote({ ...cargoLine(board()[key]!, id), haggle }, current, side, units);
    if (total === null) throw Error('Not enough stock or room for ' + units + '. Check the new quote.');
    if (side === 'buy' ? total > (order.maxTotal ?? 0) : side === 'sell' && total < (order.minTotal ?? Infinity))
      throw Error('The price moved beyond your limit. Check the new quote.');
    receipt = { total };
    const delta = side === 'buy' || side === 'withdraw' ? units : -units;
    const cost = (save.cost ??= { hold: {}, entrepot: {} });
    let paid: number | null = null;
    const was = (where: 'hold' | 'entrepot') => cost[where][id] ?? null;
    const heldBefore = save.hold[id] ?? 0,
      storedBefore = save.entrepot?.[id] ?? 0;
    if (transfer) {
      save.entrepot ??= {};
      save.entrepot[id] = (save.entrepot[id] ?? 0) - delta;
      if (save.entrepot[id] < 0) throw Error('Check stored cargo.');
      const [from, held] = side === 'store' ? (['hold', heldBefore] as const) : (['entrepot', storedBefore] as const);
      const moved = costShare(was(from), held, units);
      const hold = costAfter(was('hold'), heldBefore, delta, moved);
      const entrepot = costAfter(was('entrepot'), storedBefore, -delta, moved);
      cost.hold[id] = hold;
      cost.entrepot[id] = entrepot;
    } else {
      paid = costShare(was('hold'), heldBefore, units);
      cost.hold[id] = costAfter(was('hold'), heldBefore, delta, side === 'buy' ? total : 0);
    }
    save.purse += side === 'buy' ? -total : total;
    save.hold[id] = (save.hold[id] ?? 0) + delta;
    if (save.purse < 0 || save.hold[id] < 0 || mass(save.hold) > availableKg(aboard))
      throw Error('Check your silver and cargo.');
    if (!transfer) {
      stock[key] = current - delta;
      if (
        side === 'sell' &&
        lines[key]?.cause === 'Famished' &&
        100 * stock[key] >= rules.foodTrial.shortPercent * lines[key].target
      ) {
        (save.relief ??= {})[town.id] = { good: key, observedAt: now };
      }
      for (const k of food[key] ? Object.keys(food) : [key])
        save.markets[town.id + '/' + k] = { units: stock[k]!, tick, merchant: merchant[k]! };
      if (side === 'sell') save.crisis = helped(crises, save.crisis, town.id, key, units, now);
    }
    store.setItem(soloTradeKey, JSON.stringify(save));
    const profit = paid === null ? null : total - paid;
    if (side === 'sell') noteDeed(store, { type: 'sale', good: id, profit, units }, now, town.id);
    if (!transfer) {
      crewWorked(store, 'market', { side, total, profit: side === 'sell' ? profit : null }, town.rank);
      noteBusiness(store, town.id);
    }
  }
  // A delivery can end a shortage and reveal the underlying regional event again.
  regionalCause(lines, regionOf(town.id), tick, events);
  priceFood(
    lines,
    stock,
    town.rank,
    events.foodDelays(town.id, town.rank, tick, tick + 1).length ? market.supply : undefined,
  );
  return {
    lines: board(),
    entrepot: save.entrepot ?? {},
    ...mounted(store, save),
    ...(haggle && { haggle }),
    hold: save.hold,
    purse: save.purse,
    stock,
    cost: soloCosts(save),
    receipt,
  };
}
// A stack saved before costs were recorded reads as unrecorded (null), like a NULL cost_minor online.
function soloCosts(save: Saved): Costs {
  const out: Costs = { hold: {}, entrepot: {} };
  for (const where of ['hold', 'entrepot'] as const)
    for (const [id, units] of Object.entries(save[where] ?? {}))
      if (units > 0) out[where][id] = save.cost?.[where][id] ?? null;
  return out;
}
/** The solo captain's part in the last crisis they helped with. */
export function soloPart(store: SoloStore): SoloPart | undefined {
  try {
    return (JSON.parse(store.getItem(soloTradeKey) ?? 'null') as Saved | null)?.crisis;
  } catch {
    return undefined;
  }
}
/** Read the solo save's stock records, for the solo map index. */
export function soloStocks(store: SoloStore): Saved['markets'] {
  try {
    return (JSON.parse(store.getItem(soloTradeKey) ?? 'null') as Saved | null)?.markets ?? {};
  } catch {
    return {};
  }
}

/** Max buy, Max sell and the transfer limits, solved exactly from purse, hold space and stock. */
export function lotLimits(board: Board, line: Line, item: (typeof commodities)[number]) {
  const stock = board.stock[stockId(item.id)] ?? line.target;
  const held = board.hold[item.id] ?? 0;
  const space = Math.max(0, Math.floor((availableKg(board) - mass(board.hold)) / item.unitMassKg));
  const buy = affordable(line, stock, board.purse, space);
  return {
    buy,
    sell: Math.min(held, 2 * line.target - stock),
    store: held,
    withdraw: Math.min(space, board.entrepot?.[item.id] ?? 0),
  };
}

/** What this board makes of a purchase or a sale: its total, null when it cannot fill, and the most that fits. */
export function orderNow(board: Board, { side, commodity, units }: Order) {
  const line = boardLine(board, commodity);
  if (!line || (side !== 'buy' && side !== 'sell')) return null;
  return {
    total: quote(line, board.stock[stockId(commodity)] ?? line.target, side, units),
    most: Math.max(0, lotLimits(board, line, goodsById.get(commodity)!)[side]),
  };
}

export function landFish(store: SoloStore, units: number, kind: GroundKind = 'reef') {
  const { id } = catches[kind];
  const save: Saved = (JSON.parse(store.getItem(soloTradeKey) ?? 'null') as Saved | null) ?? {
    purse: rules.startingPurseMinor,
    hold: {},
    markets: {},
  };
  const held = save.hold[id] ?? 0;
  save.hold[id] = held + units;
  save.cost ??= { hold: {}, entrepot: {} };
  save.cost.hold[id] = costAfter(save.cost.hold[id] ?? (held ? null : 0), held, units, 0);
  const kg = mass(save.hold);
  if (kg > availableKg(mounted(store, save))) throw Error('Insufficient cargo space.');
  store.setItem(soloTradeKey, JSON.stringify(save));
  noteDeed(store, { type: 'catch', units, ground: kind }, Date.now());
  crewWorked(store, 'fishing', { side: 'haul', units });
  return kg;
}
