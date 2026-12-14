/**
 * Clean-up of the island lab's retired online client (docs/decisions.md 2026-12-13). That client
 * cached each account's captain and voyage in localStorage; the Mediterranean game caches neither,
 * so the online build deletes any such keys a browser still holds. The offline demo's save
 * (`aos.tradeLab.v1`) is never read, written or deleted here.
 */
const CAPTAIN_CACHE_PREFIX = 'aos.online.captain.v1.';
const VOYAGE_CACHE_PREFIX = 'aos.online.voyage.v1.';

export type CacheStorage = Pick<Storage, 'removeItem' | 'key' | 'length'>;

/** Removes every account's cached captain and voyage; storage errors are ignored. */
export function forgetCaptains(storage: CacheStorage | null): void {
  if (!storage) return;
  const doomed: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && (key.startsWith(CAPTAIN_CACHE_PREFIX) || key.startsWith(VOYAGE_CACHE_PREFIX))) doomed.push(key);
    }
  } catch {
    // Storage blocked or gone: nothing to clean.
  }
  for (const key of doomed) {
    try {
      storage.removeItem(key);
    } catch {
      // Keep going: the next key may still be removable.
    }
  }
}
