import { workMoved } from '../calling/soloCalling';
import type { SoloStore } from '../soloStore';
import { emptyLog, entryKey, record, type Deed, type LogEntry, type LogState } from './logRules';

/** A solo or guest voyage's log, beside its purse and hold. */
export const soloLogKey = 'maestrale.captain.log.v1';
type Saved = Pick<LogState, 'counters' | 'hailed'> & { entries: LogEntry[] };

export function readSoloLog(store: SoloStore): LogState {
  try {
    const saved = JSON.parse(store.getItem(soloLogKey) ?? 'null') as Saved | null;
    if (!saved) return emptyLog();
    const entries = new Map(saved.entries.map((e) => [entryKey(e.kind, e.id), e]));
    return { counters: saved.counters, entries, hailed: saved.hailed };
  } catch {
    return emptyLog();
  }
}

const readers = new Set<(store: SoloStore, log: LogState, fresh: LogEntry[]) => void>();
/** Told of every deed written by `noteDeed`. Answers with the way to stop listening. */
export function onDeed(reader: (store: SoloStore, log: LogState, fresh: LogEntry[]) => void) {
  readers.add(reader);
  return () => void readers.delete(reader);
}

/** What a solo rule just did, for the log and the commission in hand. Online the server reads its own receipts instead. */
export function noteDeed(store: SoloStore, deed: Deed, at: number, near: string | null = null) {
  workMoved(store, deed, near);
  const log = readSoloLog(store);
  const counted = JSON.stringify([log.counters, log.hailed]);
  const fresh = record(log, deed, at, near);
  if (!fresh.length && counted === JSON.stringify([log.counters, log.hailed])) return;
  const saved: Saved = { counters: log.counters, hailed: log.hailed, entries: [...log.entries.values()] };
  store.setItem(soloLogKey, JSON.stringify(saved));
  for (const reader of readers) reader(store, log, fresh);
}
