import { HULLS } from '@aos/sailing-model';
import { startingPurseMinor } from '@shared/data/economy/coastal-markets.json';
import yard from '@shared/data/economy/lab-shipyard.json';
import { goodsById, soloTradeKey } from './markets';
import type { SoloStore } from './soloStore';

export const fittings = ['sweeps', 'canvas'] as const;
export type Refit = (typeof fittings)[number];
export const fittingNames = yard.refitNames;
export const prices = { sweeps: yard.outfits.sweeps, canvas: yard.outfits.canvas };
export type Shipyard = { purse: number; cargoKg: number; refits: Refit[] };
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
  return fittings.some((item) => item === v);
}
function receipt(v: unknown): v is Receipt {
  return (
    record(v) && typeof v.commandId === 'string' && typeof v.port === 'string' && fitting(v.item) && amount(v.total)
  );
}

export function readShipyard(board: unknown): Shipyard {
  if (!record(board) || !amount(board.purse) || !record(board.hold)) throw Error('Could not read the purse or hold.');
  const { refits } = board;
  if (
    !Array.isArray(refits) ||
    refits.length > fittings.length ||
    !refits.every(fitting) ||
    new Set(refits).size !== refits.length
  )
    throw Error('Could not read the fitted equipment. Refresh the shipyard.');
  let cargoKg = 0;
  for (const [id, units] of Object.entries(board.hold)) {
    const good = goodsById.get(id);
    if (!good || !amount(units)) throw Error('Could not read the hold.');
    cargoKg += good.unitMassKg * units;
  }
  if (cargoKg > brig.cargoCapacityKg) throw Error('The saved cargo exceeds hold capacity.');
  return { purse: board.purse, cargoKg, refits };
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
  if (!Array.isArray(receipts) || receipts.length > fittings.length || !receipts.every(receipt))
    throw Error('Could not read the shipyard receipts.');
  const state = readShipyard({ ...save, refits: receipts.map((r) => r.item) });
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
  if (total !== prices[item]) throw Error('Refit price changed. Refresh the shipyard.');
  if (state.purse < total) throw Error('Not enough silver for this refit.');
  const purse = state.purse - total;
  const shipyard = [...receipts, { commandId, item, total, port: dockedPort }];
  store.setItem(soloTradeKey, JSON.stringify({ ...save, purse, shipyard }));
  return { purse, cargoKg: state.cargoKg, refits: [...state.refits, item] };
}
