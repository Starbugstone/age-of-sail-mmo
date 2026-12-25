import type { Deed } from '../captainLog/logRules';
import { soloCallingKey } from '../company/traits';
import { amount, orNull, parse, record, sift, text, type Found } from '../soloRead';
import { onceSaved, type SoloStore } from '../soloStore';
import {
  advance,
  callings,
  emptyRecord,
  mayCarry,
  noTask,
  spans,
  workById,
  type CallingRecord,
  type Task,
  type TaskState,
} from './callingRules';

/** What a solo or guest captain has earned, and the commission in hand. */
export interface SoloCalling {
  readonly record: CallingRecord;
  readonly task: TaskState;
  /** The town of the last trade, hire or other business (App\Captain\CaptainStore::lastBusinessPort). */
  readonly business?: string;
}

const time = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;
/**
 * Whether the rules can read every field, and the work has all it needs. The page may not know the work
 * or a name on the paper: a later release brought them, and the paper can still be given up.
 */
function paper(t: unknown): t is Task {
  if (!record(t) || ![t.key, t.work, t.home, t.there].every(text) || ![t.near, t.good].every(orNull(text)))
    return false;
  if (![t.km, t.nearKm, t.leg, t.count].every(amount) || !time(t.until) || !spans.some((s) => s.id === t.span))
    return false;
  if (!Array.isArray(t.crews) || !t.crews.every(Number.isSafeInteger) || ![null, 0, 1].includes(t.end as null))
    return false;
  const work = workById.get(t.work as string);
  if (!work) return true;
  const { legs, ends } = work;
  const near = legs.includes('near') || ends.some((e) => e.to === 'near');
  return (t.leg as number) <= legs.length && !(near && t.near === null) && !(legs.includes('sell') && t.good === null);
}
/** What can be read of the callings, and the names of what cannot. Damage to the paper in hand costs that paper alone. */
export function inspectCalling(saved: string | null): Found<SoloCalling> {
  const whole = parse(saved);
  const all = sift({ record: {}, task: {}, ...whole });
  if (whole === undefined) all.lost.add('your callings');
  const name = 'part of your callings';
  const part = (key: string) => {
    if (record(all.save[key])) return all.save[key];
    all.lost.add(name);
    return {};
  };
  all.one('business', text, name);

  const book = sift({ ...emptyRecord, ...part('record') });
  book.one('rev', amount, name);
  book.rows('xp', (value, id) => amount(value) && callings.some((c) => c.id === id), name);
  book.rows('regard', (value) => value === 1 || value === -1, name);
  book.rows('taken', time, name);
  // Those that can be carried together with the ones before them, by the experience that is left.
  const carried: string[] = [];
  const earned = { ...emptyRecord, ...book.save };
  book.list(
    'traits',
    (id) => mayCarry(earned, [...carried, id as string]) && !!carried.push(id as string),
    'your traits',
  );
  const hand = sift({ ...noTask, ...part('task') });
  hand.one('rev', amount, name);
  hand.one('now', orNull(paper), 'the commission in hand');

  return {
    save: { ...all.save, record: { ...emptyRecord, ...book.save }, task: { ...noTask, ...hand.save } },
    lost: [...new Set([...all.lost, ...book.lost, ...hand.lost])],
  };
}
export const readSoloCalling = (store: SoloStore) => inspectCalling(store.getItem(soloCallingKey)).save;

const readers = new Set<(store: SoloStore, saved: SoloCalling) => void>();
/** Told of every change once it is saved. Answers with the way to stop listening. */
export function onCalling(reader: (store: SoloStore, saved: SoloCalling) => void) {
  readers.add(reader);
  return () => void readers.delete(reader);
}
export function keepCalling(store: SoloStore, saved: SoloCalling) {
  store.setItem(soloCallingKey, JSON.stringify(saved));
  onceSaved(store, (safe) => readers.forEach((reader) => reader(safe, saved)));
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
