import type { KrakenWindow } from '@aos/net-sync';
import { noteDeed } from '../captainLog/soloLog';
import { crewWorked } from '../company/soloCompany';
import type { BattleRecord } from '../kraken/battle';
import { costAfter, type Saved } from '../markets';
import { together, type SoloStore } from '../soloStore';
import { inspect, readTrade, soloTradeKey, writeTrade } from '../soloTrade';

/** A hunt under way. It lives in the same record as the purse and hold, so one write changes them together. */
export interface SavedHunt {
  /** Which of the Kraken (the index in `haunts`). */
  kraken: number;
  window: KrakenWindow;
  limitSec: number;
  /** Rounds left from the opened keg and crate. */
  reserve: number;
  battle: BattleRecord;
  /** The tab that fights it. The last one to take it up has it, and the others stop. */
  helm?: number;
}
export interface KrakenSave {
  /** When each Kraken rises again after a hunt, by index. */
  rests?: Record<number, number>;
  hunt?: SavedHunt;
}
type Voyage = Saved & { kraken?: KrakenSave };

const open = (store: SoloStore): Voyage => readTrade(store);
/** The hunt saved here is still this one, and this tab's. */
function current(save: Voyage, { window, helm }: SavedHunt) {
  const held = save.kraken?.hunt;
  return held?.window.startsMs === window.startsMs && held.helm === helm;
}

// Asked every frame of a fight and every second at sea, and the save rarely changes between two of them.
let glimpse: { raw: string | null; save: Voyage } = { raw: null, save: inspect(null).save };
function glance(store: SoloStore) {
  const raw = store.getItem(soloTradeKey);
  if (raw !== glimpse.raw) glimpse = { raw, save: open(store) };
  return glimpse.save;
}
export function readKraken(store: SoloStore): Readonly<KrakenSave> {
  try {
    return glance(store).kraken ?? {};
  } catch {
    return {};
  }
}
/** Sets of one powder keg and one crate of round shot in the hold. */
export function ammunition(store: SoloStore) {
  const { hold } = glance(store);
  return Math.min(hold.powder ?? 0, hold.shot ?? 0);
}
/** Puts this tab at the helm of the hunt: a new one, or one that another tab or an earlier page began.
 * Throws when the hunt or the rests are no longer as this tab saw them, because another tab may just have been paid. */
export function takeHunt(store: SoloStore, hunt: SavedHunt, seen: KrakenSave) {
  const save = open(store);
  if (JSON.stringify(save.kraken ?? {}) !== JSON.stringify(seen)) throw Error('Another tab has moved the hunt on.');
  writeTrade(store, { ...save, kraken: { ...save.kraken, hunt } } as Voyage);
}
/** The fight as it stands, with the sets that a broadside just opened. False when it is no longer this tab's. */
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
  writeTrade(store, { ...save, kraken: { ...save.kraken, hunt } } as Voyage);
  return true;
}
/** Ends the hunt, pays the prize, writes it in the log and sends him under, all in one save. The hunt it
 * pays for goes with it, so a reload or another tab finds nothing left to pay. False when it had already
 * ended or is another tab's. */
export function settleHunt(store: SoloStore, hunt: SavedHunt, prizeMinor: number, restsUntil: number, now: number) {
  return together(store, (draft) => {
    const save = open(draft);
    if (!current(save, hunt)) return false;
    const rests = { ...save.kraken?.rests, [hunt.kraken]: restsUntil };
    writeTrade(draft, { ...save, purse: save.purse + prizeMinor, kraken: { rests } } as Voyage);
    if (prizeMinor) {
      noteDeed(draft, { type: 'kraken' }, now);
      crewWorked(draft, 'kraken_prize', { total: prizeMinor });
    }
    return true;
  });
}
