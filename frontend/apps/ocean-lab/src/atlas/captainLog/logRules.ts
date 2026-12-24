import data from '@shared/data/captain/log.json';
import { towns } from '@shared/data/world/mediterranean/atlas.json';
import type { GroundKind } from '../fishing';
import { pointsOfInterest } from '../pointsOfInterest';
import { regionOf } from '../regionalEvents';

/**
 * The captain's log (docs/captains-log.md): what a deed adds, which goals it completes and what
 * they are worth. Mirrors backend/src/Log/LogRules.php; both pin shared/data/captain/log-parity.json.
 */
export type Measure =
  | 'sailed'
  | 'nights'
  | 'profitable'
  | 'profitMinor'
  | 'bestProfitMinor'
  | 'catches'
  | 'fishUnits'
  | 'hails'
  | 'warn'
  | 'report'
  | 'menace'
  | 'inform'
  | 'esteem'
  | 'infamy'
  | 'plunderMinor'
  | 'kraken'
  | 'ports'
  | 'greatPorts'
  | 'regions'
  | 'landmarks'
  | 'places'
  | 'species'
  | 'outposts'
  | 'goods'
  | 'groundKinds';
export type PathId = 'chapter' | 'trader' | 'explorer' | 'fisher' | 'merchants' | 'pirate';
export interface Goal {
  readonly id: string;
  readonly path: PathId;
  readonly title: string;
  readonly story: string;
  readonly task: string;
  readonly measure: Measure;
  readonly target: number;
  readonly renown: number;
  /** Only the shared sea has it. */
  readonly online?: boolean;
}
export interface Path {
  readonly id: PathId;
  readonly name: string;
  readonly motto: string;
  readonly honours: readonly { title: string; goals: number }[];
}
export const goals = data.goals as readonly Goal[];
export const paths = data.paths as readonly Path[];
export const { ranks, species: speciesIds, sight } = data;
export const goalById = new Map(goals.map((g) => [g.id, g]));

/** What is written down once: a goal reached, or something seen or visited for the first time. */
export type EntryKind = 'goal' | 'port' | 'landmark' | 'place' | 'species' | 'outpost' | 'good' | 'ground' | 'patron';
export interface LogEntry {
  readonly kind: EntryKind;
  readonly id: string;
  readonly at: number;
  /** The nearest port when it happened, or null where only a receipt tells of it. */
  readonly near: string | null;
}
export type Counters = Partial<Record<Measure | 'nightDay', number>>;
export interface LogState {
  counters: Counters;
  entries: Map<string, LogEntry>;
  /** The crews hailed lately: one crew counts again only after a while. */
  hailed: { ship: number; at: number }[];
}
export type Deed =
  | { type: 'sail' | 'night' | 'kraken' }
  | { type: 'port' | 'landmark' | 'place' | 'species' | 'patron'; id: string }
  | { type: 'sale'; good: string; profit: number | null; units?: number }
  | { type: 'catch'; units: number; ground: GroundKind }
  | { type: 'hail'; ship: number }
  | { type: 'outpost'; id: string; good: string; profit: number | null }
  | { type: 'signal'; action: 'warn' | 'report' | 'menace' | 'inform'; reputation: number; silver: number };

const greatPortIds = new Set(towns.filter((t) => t.rank === 1).map((t) => t.id));
const placeIds = new Set(pointsOfInterest.map((p) => p.id));
const species = new Set(speciesIds);
export const isGreatPort = (id: string) => greatPortIds.has(id);
const setOf: Partial<Record<Measure, EntryKind>> = {
  ports: 'port',
  landmarks: 'landmark',
  places: 'place',
  species: 'species',
  outposts: 'outpost',
  goods: 'good',
  groundKinds: 'ground',
};
const DAY = 86_400_000;

export const emptyLog = (): LogState => ({ counters: {}, entries: new Map(), hailed: [] });
export const entryKey = (kind: EntryKind, id: string) => kind + ':' + id;
export const has = (log: LogState, kind: EntryKind, id: string) => log.entries.has(entryKey(kind, id));

export function measured(log: LogState, measure: Measure): number {
  const kind = setOf[measure];
  if (!kind && measure !== 'greatPorts' && measure !== 'regions') return log.counters[measure] ?? 0;
  const found = [...log.entries.values()].filter((e) => e.kind === (kind ?? 'port'));
  if (measure === 'greatPorts') return found.filter((e) => greatPortIds.has(e.id)).length;
  if (measure === 'regions') return new Set(found.map((e) => regionOf(e.id)).filter(Boolean)).size;
  return found.length;
}

/** Applies one deed to the log in place and returns what was newly written, goals last. */
export function record(log: LogState, deed: Deed, at: number, near: string | null): LogEntry[] {
  const { counters } = log;
  const fresh: LogEntry[] = [];
  const add = (measure: Measure, by = 1) => (counters[measure] = (counters[measure] ?? 0) + by);
  const best = (measure: Measure, value: number) => {
    if (value > (counters[measure] ?? 0)) counters[measure] = value;
  };
  const write = (kind: EntryKind, id: string) => {
    if (has(log, kind, id)) return;
    const entry = { kind, id, at, near };
    log.entries.set(entryKey(kind, id), entry);
    fresh.push(entry);
  };
  const sold = (good: string, profit: number | null) => {
    write('good', good);
    if (profit === null || profit <= 0) return;
    add('profitable');
    add('profitMinor', profit);
    best('bestProfitMinor', profit);
  };
  switch (deed.type) {
    case 'sail':
      counters.sailed = 1;
      break;
    case 'night': {
      // Noon to noon, so one night never counts twice.
      const day = Math.floor((at - DAY / 2) / DAY);
      if (counters.nightDay === day) break;
      counters.nightDay = day;
      add('nights');
      break;
    }
    case 'kraken':
      add('kraken');
      break;
    case 'port':
      write('port', deed.id);
      break;
    case 'landmark':
      if (greatPortIds.has(deed.id)) write('landmark', deed.id);
      break;
    case 'place':
      if (placeIds.has(deed.id)) write('place', deed.id);
      break;
    case 'species':
      if (species.has(deed.id)) write('species', deed.id);
      break;
    case 'patron':
      write('patron', deed.id);
      break;
    case 'sale':
      sold(deed.good, deed.profit);
      break;
    case 'outpost':
      write('outpost', deed.id);
      sold(deed.good, deed.profit);
      break;
    case 'catch':
      if (deed.units <= 0) break;
      add('catches');
      add('fishUnits', deed.units);
      write('ground', deed.ground);
      break;
    case 'hail': {
      log.hailed = log.hailed.filter((h) => at - h.at < data.hailAgainMs);
      if (log.hailed.some((h) => h.ship === deed.ship)) break;
      log.hailed = [...log.hailed, { ship: deed.ship, at }].slice(-20);
      add('hails');
      break;
    }
    case 'signal':
      add(deed.action);
      best('esteem', deed.reputation);
      best('infamy', -deed.reputation);
      if (deed.silver > 0 && (deed.action === 'menace' || deed.action === 'inform')) add('plunderMinor', deed.silver);
      break;
  }
  for (const goal of goals) {
    if (!has(log, 'goal', goal.id) && measured(log, goal.measure) >= goal.target) write('goal', goal.id);
  }
  return fresh;
}

const worth = data.renown;
export function entryRenown({ kind, id }: Pick<LogEntry, 'kind' | 'id'>): number {
  switch (kind) {
    case 'goal':
      return goalById.get(id)?.renown ?? 0;
    case 'port':
      return greatPortIds.has(id) ? worth.greatPort : worth.port;
    case 'landmark':
    case 'place':
    case 'species':
    case 'outpost':
    case 'patron':
      return worth[kind];
    default:
      return 0;
  }
}
/** Never stored: the log itself says what it is worth. */
export const renown = (log: LogState) => [...log.entries.values()].reduce((sum, e) => sum + entryRenown(e), 0);

export function rankOf(points: number) {
  const index = ranks.filter((r) => points >= r.renown).length - 1;
  return { ...ranks[index]!, index, next: ranks[index + 1] ?? null };
}
/** Goals of a path the captain can reach: some need the shared sea. */
export const pathGoals = (path: PathId, online: boolean) =>
  goals.filter((g) => g.path === path && (online || !g.online));
/** The path's honour so far and the next one, by goals reached. */
export function honourOf(log: LogState, path: Path) {
  const done = goals.filter((g) => g.path === path.id && has(log, 'goal', g.id)).length;
  const held = path.honours.filter((h) => done >= h.goals);
  return { done, title: held.at(-1)?.title ?? null, level: held.length, next: path.honours[held.length] ?? null };
}
