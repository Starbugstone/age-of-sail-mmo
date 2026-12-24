import { startingPurseMinor } from '@shared/data/economy/coastal-markets.json';
import type { Saved } from './markets';
import type { SoloStore } from './soloStore';

/** The solo purse, hold, storage and town stocks, with the refits, the standing and the Kraken hunt. */
export const soloTradeKey = 'maestrale.solo.trade.v1';

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
const units = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;
const cost = (value: unknown) => value === null || Number.isFinite(value);
const stall = (value: unknown) => record(value) && Number.isFinite(value.units) && Number.isFinite(value.tick);

/** What can be read of a trade save, and the names of what cannot. */
export function inspect(text: string | null): { save: Saved; lost: string[] } {
  const fresh: Saved = { purse: startingPurseMinor, hold: {}, markets: {} };
  if (text === null) return { save: fresh, lost: [] };
  let saved: unknown;
  try {
    saved = JSON.parse(text);
  } catch {
    /* Reported below. */
  }
  if (saved === null) return { save: fresh, lost: [] };
  if (!record(saved)) return { save: fresh, lost: ['everything'] };

  const save = { ...saved };
  const lost = new Set<string>();
  const rows = (value: unknown, fits: (row: unknown) => boolean, name: string) => {
    const all = record(value) ? Object.entries(value) : [];
    const good = all.filter(([, row]) => fits(row));
    if (!record(value) || good.length < all.length) lost.add(name);
    return Object.fromEntries(good);
  };
  // No purse is no silver: a new one would pay whoever damages the save.
  if (!units(save.purse)) {
    lost.add('silver');
    save.purse = 0;
  }
  save.hold = rows(save.hold, units, 'cargo aboard');
  save.markets = rows(save.markets, stall, 'town stocks');
  if ('entrepot' in save) save.entrepot = rows(save.entrepot, units, 'stored cargo');
  if ('outposts' in save) save.outposts = rows(save.outposts, stall, 'outpost stores');
  if ('cost' in save) {
    // A story told before the first order once saved the hold's costs alone.
    const { hold = {}, entrepot = {} } = record(save.cost) ? save.cost : { hold: null };
    save.cost = { hold: rows(hold, cost, 'what cargo cost'), entrepot: rows(entrepot, cost, 'what cargo cost') };
  }
  if ('shipyard' in save) {
    const all: unknown[] = Array.isArray(save.shipyard) ? save.shipyard : [null];
    save.shipyard = all.filter((row) => record(row) && typeof row.item === 'string');
    if ((save.shipyard as unknown[]).length < all.length) lost.add('refits');
  }
  for (const [part, name] of Object.entries({
    standing: 'standing',
    lastSignal: 'standing',
    kraken: 'the hunt',
    crisis: 'news',
    relief: 'news',
  }))
    if (part in save && !record(save[part])) {
      lost.add(name);
      delete save[part];
    }
  return { save: save as unknown as Saved, lost: [...lost] };
}
/** The solo voyage's trade save, or a new one. Refuses a damaged save, so that no rule writes over it (soloMend.ts). */
export function readTrade(store: SoloStore): Saved {
  const { save, lost } = inspect(store.getItem(soloTradeKey));
  if (lost.length) throw Error('Your saved voyage could not be read. Reload the game to repair it.');
  return save;
}
export function writeTrade(store: SoloStore, save: Saved) {
  store.setItem(soloTradeKey, JSON.stringify(save));
}
/** Takes silver from the solo purse, or adds it when negative. */
export function pay(store: SoloStore, minor: number) {
  const save = readTrade(store);
  writeTrade(store, { ...save, purse: save.purse - minor });
}
