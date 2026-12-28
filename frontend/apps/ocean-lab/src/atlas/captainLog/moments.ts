import { outpostById } from '../outposts';
import { pointsOfInterest } from '../pointsOfInterest';
import type { OfficerId } from '../company/companyRules';
import { ports } from '../geography';
import { landmarks } from '../town';
import { sketchOf } from './sketchOf';
import { speciesNames } from './species';
import type { Reward } from '../quest/rewards';
import { entryRenown, goalById, honourOf, paths, rankOf, renown, type LogEntry, type LogState } from './logRules';

/** News for the slip over the sea view: a goal reached, a new title, a line of discoveries, or what a mission brought. */
export interface Moment {
  readonly kind: 'goal' | 'title' | 'found' | 'officer' | 'wages' | 'leg' | 'paid' | 'thanks';
  readonly title: string;
  readonly detail: string;
  /** What the sheet says above it when it is no mission accomplished: a refusal, a broken word. */
  readonly closed?: string;
  readonly renown: number;
  /** Which step of a commission is done. */
  readonly step?: string;
  /** The drawing beside a discovery. */
  readonly sketch?: string;
  /** The officer who speaks. */
  readonly face?: OfficerId;
  /** The patron who pays. */
  readonly patron?: string;
  /** What a finished mission brought. It waits until it has been seen (quest/rewards.ts). */
  readonly reward?: Reward;
  /** The Commissions page keeps it: nothing else in the log does. */
  readonly keep?: true;
}

const portNames = new Map(ports.map((p) => [p.town.id, p.town.name]));
const placeNames = new Map(pointsOfInterest.map((p) => [p.id, p.name]));
export const portName = (id: string | null) => (id && portNames.get(id)) || null;

/** The name of a discovery, or null for what the log only counts. */
export function entryName({ kind, id }: Pick<LogEntry, 'kind' | 'id'>): string | null {
  switch (kind) {
    case 'port':
      return portName(id);
    case 'landmark':
      return landmarks[id]?.name ?? portName(id);
    case 'place':
      return placeNames.get(id) ?? null;
    case 'species':
      return speciesNames.get(id) ?? null;
    case 'outpost':
      return outpostById(id)?.name ?? null;
    default:
      return null;
  }
}

const deeds: Partial<Record<LogEntry['kind'], string>> = {
  port: 'Called at ',
  landmark: 'Sighted ',
  place: 'Sighted ',
  species: 'Sighted ',
  outpost: 'Supplied ',
};
/** An entry as the log words it, or null for what it only counts. */
export function entryLine(entry: Pick<LogEntry, 'kind' | 'id'>): string | null {
  if (entry.kind === 'goal') return goalById.get(entry.id)?.title ?? null;
  const name = entryName(entry);
  if (!name) return null;
  return deeds[entry.kind] + (entry.kind === 'species' ? name.toLowerCase() : name);
}
export function entrySketch({ kind, id }: Pick<LogEntry, 'kind' | 'id'>): string {
  if (kind === 'species') return id;
  if (kind === 'landmark') return sketchOf(landmarks[id]?.mesh ?? '');
  return pointsOfInterest.find((p) => p.id === id)?.kind ?? 'port';
}

/** What to tell about entries just written, best news first. `log` already holds them. `next` is the goal that follows. */
export function moments(log: LogState, fresh: readonly LogEntry[], next?: string): Moment[] {
  if (!fresh.length) return [];
  const before: LogState = { ...log, entries: new Map(log.entries) };
  for (const e of fresh) before.entries.delete(e.kind + ':' + e.id);
  const news: Moment[] = fresh.flatMap((e) => {
    const goal = e.kind === 'goal' && goalById.get(e.id);
    if (!goal) return [];
    const reward: Reward = {
      key: ['goal', goal.id, e.at].join(':'),
      gains: [{ kind: 'renown', what: `+${goal.renown} renown`, where: 'It counts for your rank, in the log.' }],
      next: next ? 'Next goal: ' + next + '.' : '',
    };
    return [{ kind: 'goal', title: goal.title, detail: goal.task, renown: 0, reward } as const];
  });
  const rank = rankOf(renown(log));
  if (rank.index > rankOf(renown(before)).index)
    news.push({ kind: 'title', title: rank.title, detail: rank.line, renown: 0 });
  for (const path of paths) {
    const now = honourOf(log, path);
    if (now.title && now.level > honourOf(before, path).level)
      news.push({ kind: 'title', title: now.title, detail: path.name + ' honour', renown: 0 });
  }
  const found = fresh.filter((e) => e.kind !== 'goal' && entryName(e));
  if (found.length) {
    const names = [...new Set(found.map((e) => entryName(e)!))];
    news.push({
      kind: 'found',
      title: names.slice(0, 2).join(' and ') + (names.length > 2 ? ' and ' + (names.length - 2) + ' more' : ''),
      detail: 'Written in the log',
      renown: found.reduce((sum, e) => sum + entryRenown(e), 0),
      sketch: entrySketch(found[0]!),
    });
  }
  return news;
}
