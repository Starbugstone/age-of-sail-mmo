import { outpostById } from '../outposts';
import { pointsOfInterest } from '../pointsOfInterest';
import type { OfficerId } from '../company/companyRules';
import { ports } from '../geography';
import { landmarks } from '../town';
import { sketchOf } from './sketchOf';
import { speciesNames } from './species';
import { entryRenown, goalById, honourOf, paths, rankOf, renown, type LogEntry, type LogState } from './logRules';

/** News from the log for the tracker: a goal reached, a new title, or a line of discoveries. */
export interface Moment {
  readonly kind: 'goal' | 'title' | 'found' | 'officer' | 'wages' | 'leg' | 'paid' | 'level';
  readonly title: string;
  readonly detail: string;
  readonly renown: number;
  /** The drawing beside a discovery. */
  readonly sketch?: string;
  /** The officer who speaks. */
  readonly face?: OfficerId;
  /** The patron who pays. */
  readonly patron?: string;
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

/** What to tell about entries just written, best news first. `log` already holds them. */
export function moments(log: LogState, fresh: readonly LogEntry[]): Moment[] {
  if (!fresh.length) return [];
  const before: LogState = { ...log, entries: new Map(log.entries) };
  for (const e of fresh) before.entries.delete(e.kind + ':' + e.id);
  const news: Moment[] = fresh.flatMap((e) => {
    const goal = e.kind === 'goal' && goalById.get(e.id);
    return goal ? [{ kind: 'goal', title: goal.title, detail: goal.task, renown: goal.renown } as const] : [];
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
