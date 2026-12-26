import { parse, text } from './soloRead';

/**
 * Where a solo voyage keeps its position, purse, hold and local market stock. The demo and the dev
 * server use the browser's localStorage; a guest voyage on the online build keeps them in this page
 * only, so a reload or leaving loses them (docs/client.md#solo-saves).
 */
export interface SoloStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Lives as long as the page. */
export function memoryStore(): SoloStore {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
  };
}

/** localStorage, or a page-only store where storage is blocked (private browsing). */
export function browserStore(): SoloStore {
  try {
    return journaled(window.localStorage);
  } catch {
    return memoryStore();
  }
}

/**
 * Where the captain's notes to self live: the buyer a cargo was loaded for, the news already told. A
 * solo voyage keeps them beside its save. Nothing of a signed-in captain stays in the browser
 * (docs/client.md#online-mode), so theirs last as long as the page.
 */
export const notesStore = (signedIn: boolean, voyage: SoloStore): SoloStore => (signedIn ? memoryStore() : voyage);

/** For what the page can do without: a full store only forgets it. */
export function keepNote(store: SoloStore, key: string, value: string) {
  try {
    store.setItem(key, value);
  } catch {
    // It holds as long as the page.
  }
}

/** Changes to several keys that belong together, kept here until each has reached its own key. */
export const journalKey = 'maestrale.solo.journal.v1';
/** Undefined when it cannot be read. */
export function readJournal(saved: string | null): Record<string, string> | undefined {
  const left = parse(saved || null) ?? (saved ? undefined : {});
  return left && Object.values(left).every(text) ? (left as Record<string, string>) : undefined;
}
const unfinished = (store: SoloStore) => readJournal(store.getItem(journalKey)) ?? {};
/**
 * Puts every change in its own key. False when storage is too full; the journal then still holds them all.
 * Stops when another tab has finished this journal: those keys may hold that tab's later deeds by now.
 */
function finish(store: SoloStore) {
  const journal = store.getItem(journalKey);
  const mine = () => store.getItem(journalKey) === journal;
  try {
    for (const [key, value] of Object.entries(unfinished(store))) if (mine()) store.setItem(key, value);
    if (journal && mine()) store.setItem(journalKey, '');
    return true;
  } catch {
    return false;
  }
}
/** A page that closed in the middle of `together` left its journal. Reads look through it, and the next write finishes it first. */
function journaled(base: SoloStore): SoloStore {
  return {
    getItem: (key) => unfinished(base)[key] ?? base.getItem(key),
    setItem(key, value) {
      const left = unfinished(base);
      const ownStep = key === journalKey || left[key] === value;
      // While storage is too full to finish it, the journal takes newer values of its own keys. Others go where they belong.
      if (!ownStep && Object.keys(left).length && !finish(base) && key in left)
        base.setItem(journalKey, JSON.stringify({ ...left, [key]: value }));
      else base.setItem(key, value);
    },
  };
}
/** Whether another tab has just saved this record, in its own key or in a journal. */
export const savedElsewhere = (e: StorageEvent, key: string) => e.key === key || (e.key === journalKey && !!e.newValue);
/** Reads through to `base` and keeps every change in this page. */
export function pageOnly(base: SoloStore, changes = new Map<string, string>()): SoloStore {
  return {
    getItem: (key) => changes.get(key) ?? base.getItem(key),
    setItem: (key, value) => void changes.set(key, value),
  };
}

type Told = (saved: SoloStore) => void;
const drafts = new WeakMap<SoloStore, Told[]>();
/**
 * Saves everything `act` writes to its draft, or nothing: when `act` throws, when storage is full and
 * when the page closes halfway. Every solo rule that changes more than one key goes through here.
 * Inside another `together` it joins that one.
 */
export function together<T>(store: SoloStore, act: (draft: SoloStore) => T): T {
  const changes = new Map<string, string>();
  const waiting: Told[] = [];
  const draft = pageOnly(store, changes);
  drafts.set(draft, waiting);
  const result = act(draft);
  if (changes.size > 1 && !drafts.has(store)) {
    finish(store);
    store.setItem(journalKey, JSON.stringify({ ...unfinished(store), ...Object.fromEntries(changes) }));
    // When storage fills up here, the journal holds the changes already, so they are saved.
    finish(store);
  } else for (const [key, value] of changes) store.setItem(key, value);
  for (const tell of waiting) onceSaved(store, tell);
  return result;
}
/** Calls `tell` when the changes to this store are safe: at once, or at the end of the `together` around it. */
export function onceSaved(store: SoloStore, tell: Told) {
  const waiting = drafts.get(store);
  if (waiting) waiting.push(tell);
  else tell(store);
}
