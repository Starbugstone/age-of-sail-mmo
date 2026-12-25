/**
 * Where a solo voyage keeps its position, purse, hold and local market stock. The demo and the dev
 * server use the browser's localStorage; a guest voyage on the online build keeps them in this page
 * only, so a reload or leaving loses them (docs/client.md#online-mode).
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
    return window.localStorage;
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
