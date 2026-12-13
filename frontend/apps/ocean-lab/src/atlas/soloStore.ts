/**
 * Where a solo voyage keeps its position, purse, hold and local market stock. The demo and the dev
 * server use the browser's localStorage; a guest voyage on the online build keeps them in this page
 * only, so a reload or leaving loses them (docs/ocean-lab.md#online-mode).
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
