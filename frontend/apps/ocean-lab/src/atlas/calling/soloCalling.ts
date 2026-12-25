import type { Deed } from '../captainLog/logRules';
import { knownTraits, soloCallingKey } from '../company/traits';
import type { SoloStore } from '../soloStore';
import { advance, callings, mayCarry, spans, type CallingRecord, type Task, type TaskState } from './callingRules';

/** What a solo or guest captain has earned, and the commission in hand. */
export interface SoloCalling {
  readonly record: CallingRecord;
  readonly task: TaskState;
  /** The town of the last trade, hire or other business (App\Captain\CaptainStore::lastBusinessPort). */
  readonly business?: string;
}

const fields = (v: unknown) => (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
const text = (v: unknown): v is string => typeof v === 'string';
const whole = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
/** The entries of a saved table whose key and value make sense. */
const rows = (v: unknown, fits: (value: unknown, key: string) => boolean) =>
  Object.fromEntries(Object.entries(fields(v)).filter(([key, value]) => fits(value, key))) as Record<string, number>;

function readRecord(saved: Record<string, unknown>): CallingRecord {
  const record: CallingRecord = {
    rev: whole(saved.rev) ? saved.rev : 0,
    xp: rows(saved.xp, (v, id) => whole(v) && callings.some((c) => c.id === id)),
    traits: [],
    regard: rows(saved.regard, (v) => v === 1 || v === -1),
    taken: rows(saved.taken, whole),
  };
  const traits = knownTraits(saved.traits);
  return mayCarry(record, traits) ? { ...record, traits } : record;
}
/** Whether every field that the rules read is there. A work this page does not know may still be given up. */
function isTask(t: Record<string, unknown>) {
  return (
    [t.key, t.work, t.home, t.there].every(text) &&
    [t.near, t.good].every((v) => v === null || text(v)) &&
    [t.km, t.nearKm, t.until, t.leg, t.count].every(whole) &&
    spans.some((s) => s.id === t.span) &&
    Array.isArray(t.crews) &&
    t.crews.every(Number.isSafeInteger) &&
    (t.end === null || t.end === 0 || t.end === 1)
  );
}
/** Checks each part for itself, so that damage to one costs none of the rest. */
export function readSoloCalling(store: SoloStore): SoloCalling {
  let saved: Record<string, unknown> = {};
  try {
    saved = fields(JSON.parse(store.getItem(soloCallingKey) ?? 'null'));
  } catch {
    // Nothing of it can be read.
  }
  const task = fields(saved.task);
  const now = fields(task.now);
  return {
    record: readRecord(fields(saved.record)),
    task: { rev: whole(task.rev) ? task.rev : 0, now: isTask(now) ? (now as unknown as Task) : null },
    ...(text(saved.business) && { business: saved.business }),
  };
}
const readers = new Set<(store: SoloStore, saved: SoloCalling) => void>();
/** Told of every change saved here. Answers with the way to stop listening. */
export function onCalling(reader: (store: SoloStore, saved: SoloCalling) => void) {
  readers.add(reader);
  return () => void readers.delete(reader);
}
export function keepCalling(store: SoloStore, saved: SoloCalling) {
  store.setItem(soloCallingKey, JSON.stringify(saved));
  for (const reader of readers) reader(store, saved);
}
/** What a solo rule just did, for the commission in hand. Online the server reads its own receipts instead. */
export function workMoved(store: SoloStore, deed: Deed, port: string | null) {
  const saved = readSoloCalling(store);
  const task = advance(saved.task, deed, port);
  if (task !== saved.task) keepCalling(store, { ...saved, task });
}
/** Remembers where a captain last did business: a trait is put aside before it, not after (docs/commissions.md#traits). */
export function noteBusiness(store: SoloStore, port: string) {
  const saved = readSoloCalling(store);
  if (saved.business !== port) keepCalling(store, { ...saved, business: port });
}
