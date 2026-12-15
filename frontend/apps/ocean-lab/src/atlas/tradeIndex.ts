import rules from '@shared/data/economy/coastal-markets.json';
import { towns } from './directory';
import { soloEvents, type RegionalEvents } from './regionalEvents';
import { distance } from './geography';
import type { Town } from './chart';
import type { SoloStore } from './soloStore';
import {
  advance,
  lineAt,
  mid,
  profile,
  rest,
  soloStocks,
  trade,
  type IndexEntry,
  type Line,
  type News,
} from './markets';

// Mirror MarketIndex: a pricing stock at or below 75% of the reserve is a shortage, 125% a glut.
export const SHORT = 75,
  GLUT = 125;
const KEEP = 4;
type Notable = { port: string; commodity: string; kind: 'short' | 'glut'; ratio: number };
export type MapIndex = { goods: Record<string, IndexEntry>; notable: Notable[] };

/** Average posted mid price per good over every town that trades it, and the most extreme stocks. */
export function mapIndex(entries: Iterable<{ port: string; commodity: string; line: Line; basis: number }>): MapIndex {
  const sum: Record<string, number> = {},
    count: Record<string, number> = {};
  const lists: Record<'short' | 'glut', Record<string, Notable[]>> = { short: {}, glut: {} };
  for (const { port, commodity: id, line, basis } of entries) {
    sum[id] = (sum[id] ?? 0) + mid(line, basis);
    count[id] = (count[id] ?? 0) + 1;
    const ratio = Math.floor((100 * basis + Math.floor(line.target / 2)) / line.target);
    const kind = ratio <= SHORT ? 'short' : ratio >= GLUT ? 'glut' : null;
    if (kind) (lists[kind][id] ??= []).push({ port, commodity: id, kind, ratio });
  }
  const goods: Record<string, IndexEntry> = {};
  for (const id of Object.keys(sum))
    goods[id] = { average: Math.floor((2 * sum[id]! + count[id]!) / (2 * count[id]!)), ports: count[id]! };
  const byPort = (a: Notable, b: Notable) => (a.port < b.port ? -1 : a.port > b.port ? 1 : 0);
  const notable = [
    ...Object.values(lists.short).flatMap((l) => l.sort((a, b) => a.ratio - b.ratio || byPort(a, b)).slice(0, KEEP)),
    ...Object.values(lists.glut).flatMap((l) => l.sort((a, b) => b.ratio - a.ratio || byPort(a, b)).slice(0, KEEP)),
  ];
  return { goods, notable };
}

/**
 * Every listed line on the map at this tick, untouched or, in solo play, at the saved stock as it
 * recovers, both through the public event schedule.
 */
export function* survey(
  saved: ReturnType<typeof soloStocks> = {},
  now = Date.now(),
  events: RegionalEvents = soloEvents,
) {
  const tick = Math.floor(now / 1000 / rules.tickSeconds);
  for (const town of towns) {
    for (const id of profile(town).goods) {
      const line: Line = lineAt(town, id, tick, events);
      const at = saved[town.id + '/' + id];
      const basis = at ? advance(town, id, at.units, at.tick, tick, undefined, events) : rest(town, id, tick, events);
      yield { port: town.id, commodity: id, line, basis };
    }
  }
}

let cached: { key: string; index: MapIndex } | undefined;
/** The solo world's index. Prices move after a solo trade and as stock recovers on the half-hour. */
export function soloIndex(store: SoloStore, now = Date.now()) {
  const saved = soloStocks(store);
  const key = Math.floor(now / 1000 / rules.tickSeconds) + JSON.stringify(saved);
  if (cached?.key !== key) cached = { key, index: mapIndex(survey(saved, now)) };
  return cached.index;
}

const byId = new Map(towns.map((t) => [t.id, t]));
const km = (a: Town, b: Town) => Math.round(distance(a.pos, b.pos) / 1000);

/** The nearest shortages and gluts heard at this quay, like MarketIndex::news. */
export function nearbyNews(index: MapIndex, here: Town, limit = 4): News[] {
  return index.notable
    .filter((n) => n.port !== here.id && byId.has(n.port))
    .map((n) => ({ ...n, name: byId.get(n.port)!.name, km: km(byId.get(n.port)!, here) }))
    .sort((a, b) => a.km - b.km || byPort(a.port, b.port) || byPort(a.commodity, b.commodity))
    .slice(0, limit)
    .map(({ port, name, commodity, kind, km }) => ({ port, name, commodity, kind, km }));
}
function byPort(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A standing trade link: where a good that is cheap here sells dear, or where a wanted good is cheap. */
export type Clue = { kind: 'sell' | 'source'; commodity: string; port: string; name: string; km: number };
const cheapAt = (t: Town) => {
  const row = trade(t.id);
  return [row.export, ...row.makes];
};
const dearAt = (t: Town) => {
  const row = trade(t.id);
  return [row.import, ...row.wants];
};
function nearest(here: Town, has: (t: Town) => boolean) {
  let best: Town | undefined,
    bestKm = Infinity;
  for (const t of towns) {
    if (t.id === here.id || !has(t)) continue;
    const d = distance(t.pos, here.pos);
    if (d < bestKm || (d === bestKm && best && t.id < best.id)) [best, bestKm] = [t, d];
  }
  return best;
}
/** For each good this town sells cheaply, the nearest town that pays well, and the reverse. */
export function tradeClues(here: Town): Clue[] {
  const clues: Clue[] = [];
  for (const [kind, goods, test] of [
    ['sell', cheapAt(here), dearAt],
    ['source', dearAt(here), cheapAt],
  ] as const) {
    for (const id of goods) {
      const town = nearest(here, (t) => test(t).includes(id));
      if (town) clues.push({ kind, commodity: id, port: town.id, name: town.name, km: km(town, here) });
    }
  }
  return clues;
}
