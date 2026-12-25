import { workMoved } from '../calling/soloCalling';
import { finite, orNull, parse, record as table, sift, text, type Found } from '../soloRead';
import { onceSaved, together, type SoloStore } from '../soloStore';
import { entryKey, record, type Deed, type LogEntry, type LogState } from './logRules';

/** A solo or guest voyage's log, beside its purse and hold. */
export const soloLogKey = 'maestrale.captain.log.v1';
type Saved = Pick<LogState, 'counters' | 'hailed'> & { entries: LogEntry[] };

export function inspectLog(saved: string | null): Found<Saved> {
  const whole = parse(saved);
  const { save, lost, rows, list } = sift({ counters: {}, entries: [], hailed: [], ...whole });
  if (whole === undefined) lost.add('the captain’s log');
  const name = 'part of the captain’s log';
  rows('counters', (value) => finite(value) && value >= 0, name);
  const near = orNull(text);
  list('entries', (e) => table(e) && text(e.kind) && text(e.id) && finite(e.at) && near(e.near), name);
  list('hailed', (h) => table(h) && finite(h.ship) && finite(h.at), name);
  return { save: save as unknown as Saved, lost: [...lost] };
}
export function readSoloLog(store: SoloStore): LogState {
  const { counters, entries, hailed } = inspectLog(store.getItem(soloLogKey)).save;
  return { counters, entries: new Map(entries.map((e) => [entryKey(e.kind, e.id), e])), hailed };
}

const readers = new Set<(store: SoloStore, log: LogState, fresh: LogEntry[]) => void>();
/** Told of every deed written by `noteDeed`. Answers with the way to stop listening. */
export function onDeed(reader: (store: SoloStore, log: LogState, fresh: LogEntry[]) => void) {
  readers.add(reader);
  return () => void readers.delete(reader);
}

/** What a solo rule just did, for the log and the commission in hand. Online the server reads its own receipts instead. */
export function noteDeed(store: SoloStore, deed: Deed, at: number, near: string | null = null) {
  together(store, (draft) => {
    workMoved(draft, deed, near);
    write(draft, deed, at, near);
  });
}
function write(store: SoloStore, deed: Deed, at: number, near: string | null) {
  const log = readSoloLog(store);
  const counted = JSON.stringify([log.counters, log.hailed]);
  const fresh = record(log, deed, at, near);
  if (!fresh.length && counted === JSON.stringify([log.counters, log.hailed])) return;
  const saved: Saved = { counters: log.counters, hailed: log.hailed, entries: [...log.entries.values()] };
  store.setItem(soloLogKey, JSON.stringify(saved));
  onceSaved(store, (saved) => readers.forEach((reader) => reader(saved, log, fresh)));
}
