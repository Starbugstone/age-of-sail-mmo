import { startingPurseMinor } from '@shared/data/economy/coastal-markets.json';
import { haunts } from '@shared/data/pve/kraken-online.json';
import { fittingProblem, gunPairs, pairs } from './armament';
import { mendStanding } from './factions';
import { goodsById, type Saved } from './markets';
import { receipt, type Receipt, type Refit } from './shipyard';
import { amount, finite, parse, record, sift, text, type Found } from './soloRead';
import type { SoloStore } from './soloStore';

/** The solo purse, hold, storage and town stocks, with the refits, the standing and the Kraken hunt. */
export const soloTradeKey = 'maestrale.solo.trade.v1';

const known = (id: string) => goodsById.has(id);
/** Every release has kept whole units and ticks, never below 0. Only what merchants brought or took may be below. */
const stall = (row: unknown) =>
  record(row) &&
  [row.units, row.tick].every(amount) &&
  (row.merchant === undefined || Number.isSafeInteger(row.merchant));
const news = (row: unknown) => record(row) && text(row.good) && finite(row.observedAt);
const part = (row: unknown) =>
  record(row) && amount(row.cycle) && finite(row.units) && (row.met === undefined || finite(row.met));
const thanks = (row: unknown) => row === undefined || (Array.isArray(row) && finite(row[0]) && text(row[1]));
/** What the hunt needs before its rules are loaded. They check the fight itself (soloKraken/hunt.ts). */
const hunt = (row: unknown) =>
  record(row) &&
  amount(row.kraken) &&
  row.kraken < haunts.length &&
  record(row.window) &&
  text(row.window.name) &&
  [row.window.x, row.window.z, row.window.startsMs, row.window.endsMs, row.window.radiusM].every(finite) &&
  [row.window.rewardSilver, row.window.maxParticipants, row.window.rewardPerExtraSilver].every(amount) &&
  finite(row.limitSec) &&
  amount(row.reserve) &&
  (row.helm === undefined || amount(row.helm)) &&
  record(row.battle) &&
  record(row.battle.guns);

/** What can be read of a trade save, and the names of what cannot. Each part is asked what its own rules ask of it. */
export function inspect(saved: string | null): Found<Saved> {
  const fresh: Saved = { purse: startingPurseMinor, hold: {}, markets: {} };
  const whole = parse(saved);
  if (!whole) return { save: fresh, lost: whole === null ? [] : ['everything'] };

  const { save, lost, one, rows } = sift({ hold: null, markets: null, ...whole });
  const goods = (value: unknown, id: string) => known(id) && amount(value);
  const cost = (value: unknown, id: string) => known(id) && (value === null || (finite(value) && value >= 0));
  // No purse is no silver: a new one would pay whoever damages the save.
  if (!amount(save.purse)) {
    lost.add('silver');
    save.purse = 0;
  }
  rows('hold', goods, 'cargo aboard');
  rows('markets', stall, 'town stocks');
  rows('entrepot', goods, 'stored cargo');
  rows('outposts', stall, 'outpost stores');
  rows('relief', news, 'news');
  if ('cost' in save) {
    // A story told before the first order once saved the hold's costs alone.
    const costs = sift({ hold: {}, entrepot: {}, ...(record(save.cost) ? save.cost : { hold: null }) });
    for (const place of ['hold', 'entrepot']) costs.rows(place, cost, 'what cargo cost');
    save.cost = costs.save;
    for (const name of costs.lost) lost.add(name);
  }
  if ('shipyard' in save) {
    const all: unknown[] = Array.isArray(save.shipyard) ? save.shipyard : [null];
    const seen = new Set<Refit>();
    const kept: Receipt[] = [];
    for (const row of all) {
      if (!receipt(row) || seen.has(row.item)) continue;
      seen.add(row.item);
      const fitted = kept.map((r) => r.item);
      // Pairs stand at stations 1, 2, 3 and so on. When one is lost, those behind it move up.
      const pair = pairs.find((p) => p.id === row.item);
      const item = pair ? pairs.find((p) => p.gun === pair.gun && p.station === gunPairs(fitted) + 1)?.id : row.item;
      if (item && !fittingProblem(fitted, 0, item)) kept.push(item === row.item ? row : { ...row, item });
    }
    if (kept.length < all.length || kept.some((row, i) => row !== all[i])) lost.add('refits');
    save.shipyard = kept;
  }
  if ('standing' in save) {
    const standing = mendStanding(save.standing);
    if (standing.lost) lost.add('standing');
    save.standing = standing.save;
  }
  one('lastSignal', record, 'the last signal');
  if ('crisis' in save) {
    const { crisis } = save;
    if (!part(crisis) || !thanks((crisis as { thanked?: unknown }).thanked)) {
      lost.add('news');
      delete save.crisis;
      const thanked = record(crisis) ? crisis.thanked : undefined;
      // The pennant is kept for good.
      if (part(crisis)) save.crisis = { ...(crisis as object), thanked: undefined };
      else if (thanked && thanks(thanked)) save.crisis = { cycle: 0, units: 0, thanked };
    }
  }
  if ('kraken' in save) {
    const kraken = sift(record(save.kraken) ? { ...save.kraken } : { hunt: null });
    kraken.rows('rests', finite, 'when the Kraken returns');
    kraken.one('hunt', hunt, 'the hunt');
    save.kraken = kraken.save;
    for (const name of kraken.lost) lost.add(name);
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
