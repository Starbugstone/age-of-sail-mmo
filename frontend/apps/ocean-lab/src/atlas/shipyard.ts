import { armamentKg, fittingProblem, pairs, type GunPair } from './armament';
import { HULLS } from '@aos/sailing-model';
import { readHullCondition, type HullCondition } from '@aos/net-sync';
import { startingPurseMinor } from '@shared/data/economy/coastal-markets.json';
import yard from '@shared/data/economy/lab-shipyard.json';
import { spaceKg } from './company/companyRules';
import { readSoloCompany } from './company/soloCompany';
import { goodsById, soloTradeKey } from './markets';
import type { SoloStore } from './soloStore';

export const fittings = ['sweeps', 'canvas'] as const;
export type Refit = (typeof fittings)[number] | GunPair;
export const fittingNames = {
  ...yard.refitNames,
  ...Object.fromEntries(pairs.map((p) => [p.id, p.gun.name + ' pair · station ' + p.station])),
} as Record<Refit, string>;
export const prices = {
  sweeps: yard.outfits.sweeps,
  canvas: yard.outfits.canvas,
  ...Object.fromEntries(pairs.map((p) => [p.id, p.price])),
} as Record<Refit, number>;
const available = [...fittings, ...pairs.map((p) => p.id)];
export type Shipyard = { purse: number; cargoKg: number; refits: Refit[]; condition?: HullCondition };
type Receipt = { commandId: string; port: string; item: Refit; total: number };
export type RefitOrder = ReturnType<typeof refitOrder>;

export function refitOrder(commandId: string, epoch: number, item: Refit) {
  return { commandId, epoch, side: 'refit', units: 1, total: prices[item], commodity: item } as const;
}

const brig = HULLS['hero-merchant']!;
export function fittedBrig(refits: readonly Refit[]) {
  if (!refits.length) return brig;
  return {
    ...brig,
    rowingSpeedMs: brig.rowingSpeedMs * (refits.includes('sweeps') ? yard.rowingMultiplier : 1),
    accelTimeSec: brig.accelTimeSec * (refits.includes('canvas') ? yard.accelerationTimeMultiplier : 1),
  };
}

function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function amount(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 1e12;
}
function fitting(v: unknown): v is Refit {
  return available.some((item) => item === v);
}
function receipt(v: unknown): v is Receipt {
  return (
    record(v) && typeof v.commandId === 'string' && typeof v.port === 'string' && fitting(v.item) && amount(v.total)
  );
}

export function readShipyard(board: unknown, online = false): Shipyard {
  if (!record(board) || !amount(board.purse) || !record(board.hold)) throw Error('Could not read the purse or hold.');
  const { refits } = board;
  if (
    !Array.isArray(refits) ||
    refits.length > available.length ||
    !refits.every(fitting) ||
    new Set(refits).size !== refits.length
  )
    throw Error('Could not read the fitted equipment. Refresh the shipyard.');
  // The officers' gear loads her like cargo; a carpenter's found room never weighs less than nothing.
  let cargoKg = typeof board.berthKg === 'number' ? board.berthKg : 0;
  for (const [id, units] of Object.entries(board.hold)) {
    const good = goodsById.get(id);
    if (!good || !amount(units)) throw Error('Could not read the hold.');
    cargoKg += good.unitMassKg * units;
  }
  for (const [index, item] of refits.entries()) {
    const problem = fittingProblem(refits.slice(0, index), cargoKg, item);
    if (problem) throw Error(problem);
  }
  cargoKg = Math.max(0, cargoKg);
  if (cargoKg + armamentKg(refits) > brig.cargoCapacityKg) throw Error('The saved cargo exceeds hold capacity.');
  const condition = online ? readHullCondition(board.condition) : undefined;
  if (online && board.condition !== undefined && condition?.hullId !== brig.id)
    throw Error('Could not read the hull survey. Refresh the shipyard.');
  return { purse: board.purse, cargoKg, refits, ...(condition && { condition }) };
}

export function savedRefits(store: SoloStore): Refit[] {
  try {
    return soloShipyard(store).refits;
  } catch {
    // Keep sailing available if storage is blocked. Opening the yard reports the error.
    return [];
  }
}

export function soloShipyard(store: SoloStore, dockedPort?: string, order?: RefitOrder): Shipyard {
  const raw = store.getItem(soloTradeKey);
  const save: unknown = raw === null ? { purse: startingPurseMinor, hold: {}, markets: {} } : JSON.parse(raw);
  if (!record(save) || !record(save.markets)) throw Error('Could not read the solo trade save.');
  const receipts = save.shipyard ?? [];
  if (!Array.isArray(receipts) || receipts.length > available.length || !receipts.every(receipt))
    throw Error('Could not read the shipyard receipts.');
  const state = readShipyard({
    ...save,
    berthKg: spaceKg(readSoloCompany(store)),
    refits: receipts.map((r) => r.item),
  });
  if (!order) return state;
  if (!dockedPort) throw Error('Dock before ordering a refit.');
  const { commandId, commodity: item, total } = order;
  if (
    !fitting(item) ||
    order.units !== 1 ||
    order.side !== 'refit' ||
    order.epoch !== 0 ||
    !/^[\w-]{16,64}$/.test(commandId)
  )
    throw Error('Invalid shipyard order.');
  const previous = receipts.find((r) => r.commandId === commandId);
  if (previous) {
    if (previous.item !== item || previous.port !== dockedPort || previous.total !== total)
      throw Error('That order number has been used.');
    return state;
  }
  if (state.refits.includes(item)) throw Error('Already fitted. Refresh the shipyard.');
  const problem = fittingProblem(state.refits, state.cargoKg, item);
  if (problem) throw Error(problem);
  if (total !== prices[item]) throw Error('Refit price changed. Refresh the shipyard.');
  if (state.purse < total) throw Error('Not enough silver for this refit.');
  const purse = state.purse - total;
  const shipyard = [...receipts, { commandId, item, total, port: dockedPort }];
  store.setItem(soloTradeKey, JSON.stringify({ ...save, purse, shipyard }));
  return { purse, cargoKg: state.cargoKg, refits: [...state.refits, item] };
}
