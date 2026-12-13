import { isRecord, parseCaptain, type ServerCaptain, type ServerFeatures } from '@aos/game-api';

/**
 * The online build's browser cache (docs/ocean-lab.md#online-mode). One key per account, so another
 * captain signing in on the same browser never sees it. A fast first paint only: the server stays the
 * source of truth and the game revalidates before any command. The offline demo's save
 * (`aos.tradeLab.v1`) is never read, written or deleted here.
 */
export const CAPTAIN_CACHE_PREFIX = 'aos.online.captain.v1.';
/** The client-side voyage checkpoint (position, route, ashore spot). Never sent to the server. */
export const VOYAGE_CACHE_PREFIX = 'aos.online.voyage.v1.';
/** Set once the player has seen that offline demo progress stays on this device. Not per account. */
export const DEMO_NOTICE_KEY = 'aos.online.demoNotice.v1';

export type CacheStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export interface CachedCaptain {
  readonly captain: ServerCaptain;
  readonly features: ServerFeatures;
}

export interface CachedVoyage {
  readonly clockSec: number;
  readonly voyage: unknown;
}

export interface CaptainCache {
  read(): CachedCaptain | null;
  write(entry: CachedCaptain): void;
  readVoyage(): CachedVoyage | null;
  writeVoyage(entry: CachedVoyage): void;
  /** Signing out: later writes (a last save on pagehide) are dropped. */
  close(): void;
}

function attempt<T>(task: () => T, fallback: T): T {
  try {
    return task();
  } catch {
    return fallback;
  }
}

function parseJson(text: string | null): unknown {
  if (text === null) return null;
  return attempt(() => JSON.parse(text) as unknown, null);
}

export function captainCache(storage: CacheStorage | null, userId: number): CaptainCache {
  const captainKey = CAPTAIN_CACHE_PREFIX + userId;
  const voyageKey = VOYAGE_CACHE_PREFIX + userId;
  let open = true;
  const get = (key: string) => (storage ? attempt(() => storage.getItem(key), null) : null);
  const set = (key: string, value: unknown) => {
    if (storage && open) attempt(() => storage.setItem(key, JSON.stringify(value)), undefined);
  };
  return {
    read() {
      const raw = parseJson(get(captainKey));
      if (!isRecord(raw) || raw.v !== 1 || !isRecord(raw.features)) return null;
      const captain = parseCaptain(raw.captain);
      if (!captain) return null;
      const features: Record<string, boolean> = {};
      for (const [name, on] of Object.entries(raw.features)) features[name] = on === true;
      return { captain, features };
    },
    write({ captain, features }) {
      set(captainKey, { v: 1, captain, features });
    },
    readVoyage() {
      const raw = parseJson(get(voyageKey));
      if (!isRecord(raw) || raw.v !== 1 || typeof raw.clockSec !== 'number' || !Number.isFinite(raw.clockSec))
        return null;
      return { clockSec: Math.max(0, raw.clockSec), voyage: raw.voyage };
    },
    writeVoyage({ clockSec, voyage }) {
      set(voyageKey, { v: 1, clockSec, voyage });
    },
    close() {
      open = false;
    },
  };
}

/** Removes every account's cached captain and voyage except `keepUserId`'s (all of them for null). */
export function forgetCaptains(storage: CacheStorage | null, keepUserId: number | null): void {
  if (!storage) return;
  const keep = keepUserId === null ? [] : [CAPTAIN_CACHE_PREFIX + keepUserId, VOYAGE_CACHE_PREFIX + keepUserId];
  const doomed: string[] = [];
  attempt(() => {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && (key.startsWith(CAPTAIN_CACHE_PREFIX) || key.startsWith(VOYAGE_CACHE_PREFIX)) && !keep.includes(key))
        doomed.push(key);
    }
  }, undefined);
  for (const key of doomed) attempt(() => storage.removeItem(key), undefined);
}

/** True the first time only: the caller shows the notice that demo progress stays on this device. */
export function takeDemoNotice(storage: CacheStorage | null): boolean {
  if (!storage) return false;
  return attempt(() => {
    if (storage.getItem(DEMO_NOTICE_KEY) !== null) return false;
    storage.setItem(DEMO_NOTICE_KEY, '1');
    return true;
  }, false);
}
