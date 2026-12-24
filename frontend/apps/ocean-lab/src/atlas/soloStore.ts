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

/** Changes to several keys that belong together, kept here until each has reached its own key. */
const journalKey = 'maestrale.solo.journal.v1';
function unfinished(store: SoloStore): Record<string, string> {
  try {
    return JSON.parse(store.getItem(journalKey) || '{}') as Record<string, string>;
  } catch {
    return {};
  }
}
/** A page that closed in the middle of `together` left its journal. Reads look through it, and the next write finishes it first. */
function journaled(base: SoloStore): SoloStore {
  return {
    getItem: (key) => unfinished(base)[key] ?? base.getItem(key),
    setItem(key, value) {
      const left = Object.entries(unfinished(base));
      const ownStep = key === journalKey ? !value : left.some(([k, v]) => k === key && v === value);
      if (left.length && !ownStep) {
        for (const [k, v] of left) base.setItem(k, v);
        base.setItem(journalKey, '');
      }
      base.setItem(key, value);
    },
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
  const draft: SoloStore = {
    getItem: (key) => changes.get(key) ?? store.getItem(key),
    setItem: (key, value) => void changes.set(key, value),
  };
  drafts.set(draft, waiting);
  const result = act(draft);
  if (changes.size > 1 && !drafts.has(store)) {
    store.setItem(journalKey, JSON.stringify(Object.fromEntries(changes)));
    try {
      for (const [key, value] of changes) store.setItem(key, value);
      store.setItem(journalKey, '');
    } catch {
      // Storage filled up. The journal holds the changes already, so they are saved.
    }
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
