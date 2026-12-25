import type { CallingNews } from '../calling/useCallings';
import type { Company } from '../company/companyRules';
import { keepNote, type SoloStore } from '../soloStore';
import type { CrisisNews } from '../crisis/crisisRules';
import type { StoryNews } from '../story/serverStory';
import { emptyLog, entryKey, type Counters, type EntryKind, type LogEntry, type LogState } from './logRules';

/** Kind, id, UTC ms and nearest port, as the server stores and sends an entry. */
type Row = readonly [EntryKind, string, number, string | null];
/** `log` in the answer to an action, or `GET /api/v1/captain/log` (docs/api.md#captains-log). */
export interface LogNews {
  readonly version: number;
  /** Absent when the asker's version is current. */
  readonly entries?: readonly Row[];
  readonly counters?: Counters;
  readonly more?: true;
}
/** The server's log as this page knows it. Version -1 before the first read. */
export interface ServerLog {
  readonly version: number;
  readonly log: LogState;
}
export const unread: ServerLog = { version: -1, log: emptyLog() };

const toEntry = ([kind, id, at, near]: Row): LogEntry => ({ kind, id, at, near });

/** The whole log from the server, and what in it is new to this page. */
export function readWhole(known: ServerLog, page: LogNews) {
  if (!page.entries) return { known: { ...known, version: page.version }, fresh: [] };
  const all = page.entries.map(toEntry);
  const entries = new Map(all.map((e) => [entryKey(e.kind, e.id), e]));
  const log: LogState = { counters: page.counters ?? {}, entries, hailed: [] };
  return {
    known: { version: page.version, log },
    fresh: all.filter((e) => !known.log.entries.has(entryKey(e.kind, e.id))),
  };
}

/** One action's change. Null when a change in between never reached this page, so it must read the log again. */
export function applyNews(known: ServerLog, news: LogNews) {
  if (news.version <= known.version) return { known, fresh: [] };
  if (news.version !== known.version + 1) return null;
  const fresh = (news.entries ?? []).map(toEntry);
  const entries = new Map(known.log.entries);
  for (const e of fresh) entries.set(entryKey(e.kind, e.id), e);
  const log: LogState = { counters: { ...known.log.counters, ...news.counters }, entries, hailed: [] };
  return { known: { version: news.version, log }, fresh };
}

const cacheKey = (captain: number) => 'maestrale.captain.log.server.v1.' + captain;
/** The last log this browser saw of a captain, so an unchanged one is not sent again. */
export function cachedLog(store: SoloStore, captain: number): ServerLog {
  try {
    const page = JSON.parse(store.getItem(cacheKey(captain)) ?? 'null') as LogNews | null;
    return page ? readWhole(unread, page).known : unread;
  } catch {
    return unread;
  }
}
export function cacheLog(store: SoloStore, captain: number, { version, log }: ServerLog) {
  const entries = [...log.entries.values()].map((e): Row => [e.kind, e.id, e.at, e.near]);
  keepNote(store, cacheKey(captain), JSON.stringify({ version, entries, counters: log.counters } satisfies LogNews));
}

/** What an answer may carry beside its own business, and who on this page reads it. */
interface Carried {
  log: LogNews;
  story: StoryNews;
  company: Company;
  calling: CallingNews;
  crisis: CrisisNews;
}
const readers: { [K in keyof Carried]?: ((news: Carried[K]) => void) | undefined } = {};
export function readNews<K extends keyof Carried>(part: K, next: (typeof readers)[K]) {
  readers[part] = next;
}
/**
 * Every answer of the game's server passes here: an action that changed the log, the stories, the officers,
 * a commission or the town crisis says how. The order was carried out, so a reader that fails is a fault of
 * this page alone: it is written to the console, and neither the order nor the other readers hear of it.
 */
export function passNews(reply: unknown) {
  if (!reply || typeof reply !== 'object') return;
  const carried = reply as Partial<Carried>;
  const pass = <K extends keyof Carried>(part: K) => {
    const news = carried[part];
    try {
      if (news) readers[part]?.(news);
    } catch (e) {
      console.error(e);
    }
  };
  (['log', 'story', 'company', 'calling', 'crisis'] as const).forEach(pass);
}
