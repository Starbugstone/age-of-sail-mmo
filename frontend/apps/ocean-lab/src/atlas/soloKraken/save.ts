import type { KrakenWindow } from '@aos/net-sync';
import { startingPurseMinor } from '@shared/data/economy/coastal-markets.json';
import type { BattleRecord } from '../kraken/battle';
import { costAfter, soloTradeKey, type Saved } from '../markets';
import type { SoloStore } from '../soloStore';

/** A hunt under way. It lives in the same record as the purse and hold, so one write changes them together. */
export interface SavedHunt {
  /** Which of the Kraken (the index in `haunts`). */
  kraken: number;
  window: KrakenWindow;
  limitSec: number;
  /** Rounds left from the opened keg and crate. */
  reserve: number;
  battle: BattleRecord;
}
export interface KrakenSave {
  /** When each Kraken rises again after a hunt, by index. */
  rests?: Record<number, number>;
  hunt?: SavedHunt;
}
type Voyage = Saved & { kraken?: KrakenSave };

function open(store: SoloStore): Voyage {
  const save = JSON.parse(store.getItem(soloTradeKey) ?? 'null') as Voyage | null;
  return save ?? { purse: startingPurseMinor, hold: {}, markets: {} };
}
function write(store: SoloStore, save: Voyage) {
  store.setItem(soloTradeKey, JSON.stringify(save));
}
/** The hunt saved here is still this one. Another tab may have finished it. */
const current = (save: Voyage, hunt: SavedHunt) => save.kraken?.hunt?.window.startsMs === hunt.window.startsMs;

export function readKraken(store: SoloStore): KrakenSave {
  try {
    return open(store).kraken ?? {};
  } catch {
    return {};
  }
}
/** Sets of one powder keg and one crate of round shot in the hold. */
export function ammunition(store: SoloStore) {
  // Asked every frame of a fight, and the save rarely changes between two of them.
  const raw = store.getItem(soloTradeKey);
  if (raw !== counted.raw) {
    const { hold } = open(store);
    counted = { raw, sets: Math.min(hold.powder ?? 0, hold.shot ?? 0) };
  }
  return counted.sets;
}
let counted: { raw: string | null; sets: number } = { raw: null, sets: 0 };
export function beginHunt(store: SoloStore, hunt: SavedHunt) {
  const save = open(store);
  write(store, { ...save, kraken: { ...save.kraken, hunt } });
}
/** The fight as it stands, with the sets that a broadside just opened. False when it is no longer under way. */
export function keepHunt(store: SoloStore, hunt: SavedHunt, opened = 0) {
  const save = open(store);
  if (!current(save, hunt)) return false;
  if (opened) {
    const cost = (save.cost ??= { hold: {}, entrepot: {} });
    for (const id of ['powder', 'shot']) {
      const held = save.hold[id] ?? 0;
      if (held < opened) throw Error('Out of ammunition.');
      cost.hold[id] = costAfter(cost.hold[id] ?? null, held, -opened);
      save.hold[id] = held - opened;
    }
  }
  write(store, { ...save, kraken: { ...save.kraken, hunt } });
  return true;
}
/** Ends the hunt, pays the prize and sends him under in one write. The hunt it pays for goes with it,
 * so a reload or another tab finds nothing left to pay. False when it had already ended. */
export function settleHunt(store: SoloStore, hunt: SavedHunt, prizeMinor: number, restsUntil: number) {
  const save = open(store);
  if (!current(save, hunt)) return false;
  const rests = { ...save.kraken?.rests, [hunt.kraken]: restsUntil };
  write(store, { ...save, purse: save.purse + prizeMinor, kraken: { rests } });
  return true;
}
