import rules from '@shared/data/economy/coastal-markets.json';
import { commodities } from '@shared/data/economy/commodities.json';
import { cargoCapacityKg } from '@shared/data/ships/hero-merchant.json';
import type { Town } from './chart';
import type { SoloStore } from './soloStore';
export { commodities, cargoCapacityKg };
export type Side = 'buy' | 'sell' | 'store' | 'withdraw';
export type Order = { commandId: string; commodity: string; side: Side; units: number; total: number; epoch: number };
type Quantities = Record<string, number>;
export type Board = {
  lines?: Record<string, Line>;
  entrepot?: Quantities;
  hold: Quantities;
  purse: number;
  stock: Quantities;
};
type Saved = Pick<Board, 'hold' | 'purse' | 'entrepot'> & {
  markets: Record<string, { units: number; tick: number; priceStock?: number }>;
};
const prices: Record<string, number> = rules.baseMinor;
const ids = Object.keys(prices);
const named: Record<string, string[]> = rules.specialties;
export function profile(town: Pick<Town, 'id' | 'rank'>) {
  const seed = Number(town.id.slice(3));
  const i = seed % ids.length;
  const j = (i + 1 + (Math.floor(seed / ids.length) % (ids.length - 1))) % ids.length;
  const [supply, demand] = named[town.id] ?? [ids[i], ids[j]];
  const tier = rules.tiers[town.rank - 1]!;
  function line(id: string) {
    const code = Math.floor(seed / 13) + ids.indexOf(id) * 37;
    const bias = id === supply ? -22 : id === demand ? 25 : 0;
    const target = Math.floor((tier.reserve * (100 - bias + (code % 15) - 7)) / 100);
    const value = Math.floor((prices[id]! * (100 + bias + (code % 11) - 5)) / 100);
    const flow = tier.flow;
    return { target, value, flow, swing: tier.swing };
  }
  return { tier, supply, demand, line };
}
export type Line = ReturnType<ReturnType<typeof profile>['line']> & { priceStock?: number };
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
export function quote(line: Line, stock: number, side: 'buy' | 'sell', units: number) {
  if (!Number.isSafeInteger(units) || units < 1 || (side === 'buy' ? stock < units : stock + units > 2 * line.target))
    return null;
  return units * unitPrice(line, side);
}
export function mass(hold: Quantities) {
  return commodities.reduce((sum, c) => sum + c.unitMassKg * (hold[c.id] ?? 0), 0);
}
const key = 'maestrale.solo.trade.v1';
export function savedCargoKg(store: SoloStore) {
  try {
    const save = JSON.parse(store.getItem(key) ?? 'null') as Saved | null;
    return mass(save?.hold ?? {});
  } catch {
    return 0;
  }
}
export function soloMarket(store: SoloStore, town: Town, order?: Order): Board {
  const save = (JSON.parse(store.getItem(key) ?? 'null') as Saved | null) ?? {
    purse: rules.startingPurseMinor,
    hold: {},
    markets: {},
  };
  const market = profile(town);
  const tick = Math.floor(Date.now() / 1000 / rules.tickSeconds);
  const stock: Quantities = {};
  const lines: Record<string, Line> = {};
  for (const id of ids) {
    const at = save.markets[town.id + '/' + id],
      line = market.line(id);
    lines[id] = {
      ...line,
      priceStock: at ? priceStock(line, at.units, at.priceStock ?? at.units, tick - at.tick) : line.target,
    };
    stock[id] = at ? recover(line, at.units, tick - at.tick) : line.target;
  }
  if (order) {
    const { commodity: id, side, total, units } = order;
    const current = stock[id]!;
    const transfer = side === 'store' || side === 'withdraw';
    if (
      !ids.includes(id) ||
      !Number.isSafeInteger(units) ||
      units < 1 ||
      units > Math.floor(cargoCapacityKg / commodities.find((c) => c.id === id)!.unitMassKg)
    )
      throw Error('Invalid lot.');
    if ((transfer ? 0 : quote(lines[id]!, current, side, units)) !== total)
      throw Error('Prices changed. Refresh the market.');
    const delta = side === 'buy' || side === 'withdraw' ? units : -units;
    if (transfer) {
      save.entrepot ??= {};
      save.entrepot[id] = (save.entrepot[id] ?? 0) - delta;
      if (save.entrepot[id] < 0) throw Error('Check stored cargo.');
    }
    save.purse += side === 'buy' ? -total : total;
    save.hold[id] = (save.hold[id] ?? 0) + delta;
    if (save.purse < 0 || save.hold[id] < 0 || mass(save.hold) > cargoCapacityKg)
      throw Error('Check your silver and cargo.');
    if (!transfer) {
      stock[id] = current - delta;
      save.markets[town.id + '/' + id] = { units: stock[id], tick, priceStock: lines[id]!.priceStock! };
    }
    store.setItem(key, JSON.stringify(save));
  }
  return { lines, entrepot: save.entrepot ?? {}, hold: save.hold, purse: save.purse, stock };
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
  const save: Saved = (JSON.parse(store.getItem(key) ?? 'null') as Saved | null) ?? {
    purse: rules.startingPurseMinor,
    hold: {},
    markets: {},
  };
  save.hold['fresh-fish'] = (save.hold['fresh-fish'] ?? 0) + units;
  const kg = mass(save.hold);
  if (kg > cargoCapacityKg) throw Error('Insufficient cargo space.');
  store.setItem(key, JSON.stringify(save));
  return kg;
}
