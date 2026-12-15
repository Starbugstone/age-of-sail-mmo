import rules from '@shared/data/economy/coastal-markets.json';
import { commodities as staples } from '@shared/data/economy/commodities.json';
import catalogue from '@shared/data/economy/goods.json';
import portGoods from '@shared/data/economy/port-goods.json';
import { cargoCapacityKg } from '@shared/data/ships/hero-merchant.json';
import type { Town } from './chart';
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
export type Order = { commandId: string; commodity: string; side: Side; units: number; total: number; epoch: number };
type Quantities = Record<string, number>;
/** What each store's cargo cost in soldi; null where the cost was never recorded. */
export type Costs = { hold: Record<string, number | null>; entrepot: Record<string, number | null> };
export type IndexEntry = { average: number; ports: number };
export type News = { port: string; name: string; commodity: string; kind: 'short' | 'glut'; km: number };
export type Board = {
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
};
type Saved = Pick<Board, 'hold' | 'purse' | 'entrepot'> & {
  markets: Record<string, { units: number; tick: number; priceStock?: number }>;
  cost?: Costs;
};
export type Trade = { export: string; import: string; staples: string[]; makes: string[]; wants: string[] };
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
    const bias =
      id === t.export
        ? -22
        : id === t.import
          ? 25
          : t.makes.includes(id)
            ? -catalogue.produceBias
            : t.wants.includes(id)
              ? catalogue.wantBias
              : 0;
    const reserve = good ? Math.max(4, Math.floor((tier.reserve * good.reservePercent) / 100)) : tier.reserve;
    const target = Math.max(2, Math.floor((reserve * (100 - bias + (code % 15) - 7)) / 100));
    const value = Math.floor(((good?.baseMinor ?? prices[id]!) * (100 + bias + (code % 11) - 5)) / 100);
    return { target, value, flow: tier.flow, swing: tier.swing };
  }
  return { tier, supply: t.export, demand: t.import, makes: t.makes, wants: t.wants, goods, line };
}
export type Line = ReturnType<ReturnType<typeof profile>['line']> & { priceStock?: number };
type Band = 'plenty' | 'low' | 'scarce';
export type PublicQuote = { buy: number; sell: number; stockBand: Band; roomBand: Band };
export type Offer = PublicQuote & { port: string };

export function stockBand(units: number, target: number): Band {
  const { lowAtPercent, plentyAtPercent } = rules.stockBands;
  if (100 * units >= plentyAtPercent * target) return 'plenty';
  return 100 * units >= lowAtPercent * target ? 'low' : 'scarce';
}

/** Public prices carry an estimate of supply and room for deliveries, even in a solo game. */
export function publicQuote(line: Line, stock: number): PublicQuote {
  return {
    buy: unitPrice(line, 'buy'),
    sell: unitPrice(line, 'sell'),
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
// Mirror MarketRules::priceStock. The price follows the closing balance on the half-hour.
export function priceStock(line: Line, balance: number, basis: number, ticks: number) {
  const step = Math.ceil(line.target / 20);
  for (let i = Math.max(0, ticks - 60); i < ticks; i++) {
    const close = recover(line, balance, i);
    basis += Math.max(-step, Math.min(step, close - basis));
  }
  return basis;
}
export function unitPrice(line: Line, side: 'buy' | 'sell') {
  const buying = side === 'buy';
  const scaled =
    line.value *
    (100 * line.target + line.swing * (line.target - (line.priceStock ?? line.target))) *
    (100 + (buying ? rules.spread : -rules.spread));
  return (buying ? Math.ceil : Math.floor)(scaled / (10000 * line.target));
}
/** Halfway between the posted buy and sell price: the figure the map-wide average uses. */
export function mid(line: Line) {
  return Math.floor((unitPrice(line, 'buy') + unitPrice(line, 'sell')) / 2);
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
export function quote(line: Line, stock: number, side: 'buy' | 'sell', units: number) {
  if (!Number.isSafeInteger(units) || units < 1 || (side === 'buy' ? stock < units : stock + units > 2 * line.target))
    return null;
  return units * unitPrice(line, side);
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
function soloListing(line: Line, at: Saved['markets'][string] | undefined, tick: number) {
  return {
    line: {
      ...line,
      priceStock: at ? priceStock(line, at.units, at.priceStock ?? at.units, tick - at.tick) : line.target,
    },
    stock: at ? recover(line, at.units, tick - at.tick) : line.target,
  };
}
/** One snapshot of the save and clock, using the same balances as each quay. */
export function soloOffers(store: SoloStore, towns: Town[], id: string, now = Date.now()): Offer[] {
  const saved = soloStocks(store);
  const tick = Math.floor(now / 1000 / rules.tickSeconds);
  const offers: Offer[] = [];
  for (const town of towns) {
    const market = profile(town);
    if (!market.goods.includes(id)) continue;
    const { line, stock } = soloListing(market.line(id), saved[town.id + '/' + id], tick);
    offers.push({ port: town.id, ...publicQuote(line, stock) });
  }
  return offers;
}
export function soloMarket(store: SoloStore, town: Town, order?: Order): Board {
  const save = (JSON.parse(store.getItem(soloTradeKey) ?? 'null') as Saved | null) ?? {
    purse: rules.startingPurseMinor,
    hold: {},
    markets: {},
  };
  const market = profile(town);
  const tick = Math.floor(Date.now() / 1000 / rules.tickSeconds);
  const stock: Quantities = {};
  const lines: Record<string, Line> = {};
  for (const id of market.goods) {
    const listing = soloListing(market.line(id), save.markets[town.id + '/' + id], tick);
    lines[id] = listing.line;
    stock[id] = listing.stock;
  }
  if (order) {
    const { commodity: id, side, total, units } = order;
    const current = stock[id]!;
    const transfer = side === 'store' || side === 'withdraw';
    const good = goodsById.get(id);
    if (!good || !Number.isSafeInteger(units) || units < 1 || units > Math.floor(cargoCapacityKg / good.unitMassKg))
      throw Error('Invalid lot.');
    if (!transfer && !lines[id]) throw Error(town.name + ' does not trade ' + good.name + '.');
    if ((transfer ? 0 : quote(lines[id]!, current, side, units)) !== total)
      throw Error('Prices changed. Refresh the market.');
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
      save.markets[town.id + '/' + id] = { units: stock[id], tick, priceStock: lines[id]!.priceStock! };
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

export function lotLimits(board: Board, line: Line, item: (typeof commodities)[number]) {
  const stock = board.stock[item.id] ?? line.target;
  const held = board.hold[item.id] ?? 0;
  const space = Math.max(0, Math.floor((cargoCapacityKg - mass(board.hold)) / item.unitMassKg));
  const buy = Math.min(space, stock, Math.floor(board.purse / unitPrice(line, 'buy')));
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
