import type { Observation } from './marketBook';
import rules from '@shared/data/economy/coastal-markets.json';
import { commodities as staples } from '@shared/data/economy/commodities.json';
import catalogue from '@shared/data/economy/goods.json';
import portGoods from '@shared/data/economy/port-goods.json';
import { cargoCapacityKg } from '@shared/data/ships/hero-merchant.json';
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
export { cargoCapacityKg };
export type GoodClass = 'staple' | 'speciality' | 'luxury';
export type Commodity = Pick<
  (typeof staples)[number],
  'id' | 'name' | 'unit' | 'unitPlural' | 'unitMassKg' | 'stackLimit'
> & { class: GoodClass };
/** Every good a hold can carry: the seven staples, then the regional specialities and luxuries. */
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
export const goodsById = new Map(commodities.map((c) => [c.id, c]));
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
  guestMarkets?: Record<string, Board>;
  refits?: string[];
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
type Saved = Pick<Board, 'hold' | 'purse' | 'entrepot'> & {
  /** The stock after the last order, its tick, and the merchant units inside it (absent before #30: none). */
  markets: Record<string, { units: number; tick: number; merchant?: number }>;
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
export type Line = ReturnType<ReturnType<typeof profile>['line']> & { cause?: string };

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
export type PublicQuote = { cause?: string; buy: number; sell: number; stockBand: Band; roomBand: Band };
export type Offer = Partial<Observation> & PublicQuote & { port: string };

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
    stockBand: stockBand(stock, line.target),
    roomBand: stockBand(2 * line.target - stock, line.target),
  };
}
export function posted(board: Board, id: string): PublicQuote | undefined {
  const line = board.lines?.[id];
  return line ? publicQuote(line, board.stock[id] ?? line.target) : board.quotes?.[id];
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
  const scaled = BigInt(line.value) * slots * (100n + (buying ? spread : -spread));
  return Number((scaled + (buying ? den - 1n : 0n)) / den);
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
  if (!Number.isSafeInteger(units) || units < 1 || (side === 'buy' ? stock < units : stock + units > 2 * line.target))
    return null;
  return side === 'buy' ? series(line, stock - units + 1, stock, true) : series(line, stock + 1, stock + units, false);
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
  return largest(Math.max(0, Math.min(cap, stock)), (n) => quote(line, stock, 'buy', n)! <= purse);
}
/**
 * How many units, at most `cap`, still trade at the posted unit price on average: the order total
 * stays within n × the posted price (buy) or reaches it (sale).
 */
export function priceHolds(line: Line, stock: number, side: 'buy' | 'sell', cap: number) {
  const room = side === 'buy' ? stock : 2 * line.target - stock;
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
  if (side === 'buy' ? stock < n : stock + n > 2 * line.target) return null;
  return unitPrice(line, side, side === 'buy' ? stock - n + 1 : stock + n - 1);
}
export function mass(hold: Quantities) {
  return commodities.reduce((sum, c) => sum + c.unitMassKg * (hold[c.id] ?? 0), 0);
}
export const soloTradeKey = 'maestrale.solo.trade.v1';
export type Manifest = Pick<Board, 'hold' | 'purse' | 'entrepot'> & {
  cost?: Pick<Costs, 'hold'> & Partial<Pick<Costs, 'entrepot'>>;
};
export function soloInventory(store: SoloStore): Manifest {
  const save = JSON.parse(store.getItem(soloTradeKey) ?? 'null') as Saved | null;
  return {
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
  const tick = Math.floor(now / 1000 / rules.tickSeconds);
  const line = lineAt(town, id, tick, events);
  const merchant = soloMerchant(town.id, id, line.target, now);
  const units = at
    ? advance(town, id, at.units - (at.merchant ?? 0), at.tick, tick, undefined, events)
    : rest(town, id, tick, events);
  return { line, stock: Math.max(0, Math.min(2 * line.target, units + merchant)), merchant, tick };
}
/** One snapshot of the save and clock, using the same balances as each quay. */
export function soloOffers(
  store: SoloStore,
  towns: Town[],
  id: string,
  now = Date.now(),
  events: RegionalEvents = soloEvents,
): Offer[] {
  const saved = soloStocks(store);
  const offers: Offer[] = [];
  for (const town of towns) {
    const market = profile(town);
    if (!market.goods.includes(id)) continue;
    const { line, stock } = soloListing(town, id, saved[town.id + '/' + id], now, events);
    offers.push({ port: town.id, ...publicQuote(line, stock) });
  }
  return offers;
}
export function soloMarket(
  store: SoloStore,
  town: Town,
  order?: Order,
  now = Date.now(),
  events: RegionalEvents = soloEvents,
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
  for (const id of market.goods) {
    const listing = soloListing(town, id, save.markets[town.id + '/' + id], now, events);
    lines[id] = listing.line;
    stock[id] = listing.stock;
    merchant[id] = listing.merchant;
  }
  const tick = Math.floor(now / 1000 / rules.tickSeconds);
  // Session guests trade on the demo schedule. Freeze their explanation at the same tick as the quote.
  const region = regionOf(town.id);
  for (const event of events.between(tick, tick + 1)) {
    const line = lines[event.commodity];
    const cause = kindOf(event.kind)?.cause;
    if (line && event.region === region && cause) lines[event.commodity] = { ...line, cause };
  }
  if (order) {
    const { commodity: id, side, units } = order;
    const current = stock[id]!;
    const transfer = side === 'store' || side === 'withdraw';
    const good = goodsById.get(id);
    if (!good || !Number.isSafeInteger(units) || units < 1 || units > Math.floor(cargoCapacityKg / good.unitMassKg))
      throw Error('Invalid lot.');
    if (!transfer && !lines[id]) throw Error(town.name + ' does not trade ' + good.name + '.');
    // The same limit order as MarketService: a better total fills, a worse one only up to the limit.
    const total = transfer ? 0 : quote(lines[id]!, current, side, units);
    if (total === null) throw Error('Not enough stock or room for ' + units + '. Check the new quote.');
    if (side === 'buy' ? total > (order.maxTotal ?? 0) : side === 'sell' && total < (order.minTotal ?? Infinity))
      throw Error('The price moved beyond your limit. Check the new quote.');
    receipt = { total };
    const delta = side === 'buy' || side === 'withdraw' ? units : -units;
    const cost = (save.cost ??= { hold: {}, entrepot: {} });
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
    } else cost.hold[id] = costAfter(was('hold'), heldBefore, delta, side === 'buy' ? total : 0);
    save.purse += side === 'buy' ? -total : total;
    save.hold[id] = (save.hold[id] ?? 0) + delta;
    if (save.purse < 0 || save.hold[id] < 0 || mass(save.hold) > cargoCapacityKg)
      throw Error('Check your silver and cargo.');
    if (!transfer) {
      stock[id] = current - delta;
      save.markets[town.id + '/' + id] = { units: stock[id], tick, merchant: merchant[id]! };
    }
    store.setItem(soloTradeKey, JSON.stringify(save));
  }
  return {
    lines,
    entrepot: save.entrepot ?? {},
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
  const stock = board.stock[item.id] ?? line.target;
  const held = board.hold[item.id] ?? 0;
  const space = Math.max(0, Math.floor((cargoCapacityKg - mass(board.hold)) / item.unitMassKg));
  const buy = affordable(line, stock, board.purse, space);
  return {
    buy,
    sell: Math.min(held, 2 * line.target - stock),
    store: held,
    withdraw: Math.min(space, board.entrepot?.[item.id] ?? 0),
  };
}

export function landFish(store: SoloStore, units: number) {
  const save: Saved = (JSON.parse(store.getItem(soloTradeKey) ?? 'null') as Saved | null) ?? {
    purse: rules.startingPurseMinor,
    hold: {},
    markets: {},
  };
  const held = save.hold['fresh-fish'] ?? 0;
  save.hold['fresh-fish'] = held + units;
  save.cost ??= { hold: {}, entrepot: {} };
  save.cost.hold['fresh-fish'] = costAfter(save.cost.hold['fresh-fish'] ?? (held ? null : 0), held, units, 0);
  const kg = mass(save.hold);
  if (kg > cargoCapacityKg) throw Error('Insufficient cargo space.');
  store.setItem(soloTradeKey, JSON.stringify(save));
  return kg;
}
