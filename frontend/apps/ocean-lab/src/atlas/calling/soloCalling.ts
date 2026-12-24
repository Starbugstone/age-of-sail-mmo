import type { Deed } from '../captainLog/logRules';
import { soloCallingKey } from '../company/traits';
import type { SoloStore } from '../soloStore';
import { advance, emptyRecord, noTask, workById, type CallingRecord, type TaskState } from './callingRules';

/** What a solo or guest captain has earned, and the commission in hand. */
export interface SoloCalling {
  readonly record: CallingRecord;
  readonly task: TaskState;
}
export function readSoloCalling(store: SoloStore): SoloCalling {
  try {
    const saved = JSON.parse(store.getItem(soloCallingKey) ?? 'null') as Partial<SoloCalling> | null;
    const task = { ...noTask, ...saved?.task };
    return {
      record: { ...emptyRecord, ...saved?.record },
      task: task.now && workById.has(task.now.work) ? task : { ...task, now: null },
    };
  } catch {
    return { record: emptyRecord, task: noTask };
  }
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
