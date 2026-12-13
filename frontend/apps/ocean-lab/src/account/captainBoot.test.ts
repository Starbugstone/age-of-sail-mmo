import { describe, expect, it, vi } from 'vitest';
import type { Account, ApiResult, Bootstrap, GameApi, ServerCaptain } from '@aos/game-api';
import { createCaptainBoot, type ReadyCaptain } from './captainBoot';
import { captainCache, type CacheStorage } from './captainCache';

const ada: Account = {
  id: 7,
  email: 'ada@example.test',
  displayName: 'Ada Rossi',
  emailVerified: true,
  admin: false,
  createdAt: '2026-12-13T09:00:00+00:00',
};

const captain: ServerCaptain = {
  revision: 1,
  name: 'Ada Rossi',
  createdAt: '2026-12-13T10:00:00Z',
  look: { skin: 'Honey' },
  guide: { enabled: true, oilUnits: 0, storedOilUnits: 0, profitMinor: 0 },
  purseMinor: 30000,
  ship: { activeHull: 'hero-merchant', owned: ['hero-merchant'], capacityKg: 120000, holdMassKg: 0 },
  hold: {},
  entrepot: {},
  berth: { dockedAt: null, originId: 'spawn', departedAtMs: 1 },
};

const bootstrap = (c: ServerCaptain | null, rulesVersion = 'aaaaaaaaaaaa'): ApiResult<Bootstrap> => ({
  ok: true,
  value: {
    unchanged: false,
    serverTimeMs: 1,
    user: { id: 7, displayName: 'Ada Rossi', admin: false },
    rulesVersion,
    features: { trade: true },
    captain: c,
  },
});

function memory(): CacheStorage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

function setup(api: Partial<GameApi>, storage = memory()) {
  const ready = vi.fn<(r: ReadyCaptain) => void>();
  const scheduled: { task: () => void; ms: number }[] = [];
  const boot = createCaptainBoot({
    api: api as GameApi,
    storage,
    rulesVersion: 'aaaaaaaaaaaa',
    schedule: (task, ms) => {
      scheduled.push({ task, ms });
      return () => undefined;
    },
    onReady: ready,
  });
  return { boot, ready, scheduled, storage };
}

describe('captain boot', () => {
  it('asks for the commission when the account has no captain, then starts with the created one', async () => {
    const createCaptain = vi.fn<GameApi['createCaptain']>(async () => ({ ok: true, value: captain }));
    const { boot, ready, storage } = setup({ captain: vi.fn(async () => bootstrap(null)), createCaptain });
    boot.enter(ada);
    await vi.waitFor(() => expect(boot.state.phase).toBe('commission'));
    expect(boot.state.name).toBe('Ada Rossi');

    const look = { skin: 'Bronze', hair: 'Ink', coat: 'Juniper', sash: 'Gold', hat: false, beard: true, queue: false };
    const first = boot.commission(look);
    void boot.commission(look);
    await first;
    expect(createCaptain).toHaveBeenCalledExactlyOnceWith(look);
    expect(ready).toHaveBeenCalledOnce();
    expect(ready.mock.calls[0]![0]).toMatchObject({ captain, synced: true, rulesChanged: false });
    expect(captainCache(storage, 7).read()?.captain).toEqual(captain);
  });

  it('keeps the commission screen with the server message when it fails', async () => {
    const { boot, ready } = setup({
      captain: vi.fn(async () => bootstrap(null)),
      createCaptain: vi.fn(async () => ({ ok: false as const, error: { kind: 'network' as const } })),
    });
    boot.enter(ada);
    await vi.waitFor(() => expect(boot.state.phase).toBe('commission'));
    await boot.commission({});
    expect(boot.state.phase).toBe('commission');
    expect(boot.state.feedback?.code).toBe('network');
    expect(ready).not.toHaveBeenCalled();
  });

  it('paints from the cache at once, unsynced, without waiting for the server', () => {
    const storage = memory();
    captainCache(storage, 7).write({ captain, features: { trade: true } });
    const api = { captain: vi.fn() };
    const { boot, ready } = setup(api, storage);
    boot.enter(ada);
    expect(boot.state.phase).toBe('ready');
    expect(ready.mock.calls[0]![0]).toMatchObject({ captain, synced: false });
    expect(api.captain).not.toHaveBeenCalled();
  });

  it('forgets another account’s cache on entry', () => {
    const storage = memory();
    captainCache(storage, 99).write({ captain, features: {} });
    const { boot } = setup({ captain: vi.fn(async () => bootstrap(captain)) }, storage);
    boot.enter(ada);
    expect(captainCache(storage, 99).read()).toBeNull();
  });

  it('flags other rules and retries with backoff while the server is down', async () => {
    const replies: ApiResult<Bootstrap>[] = [
      { ok: false, error: { kind: 'network' } },
      bootstrap(captain, 'bbbbbbbbbbbb'),
    ];
    const { boot, ready, scheduled } = setup({ captain: vi.fn(async () => replies.shift()!) });
    boot.enter(ada);
    await vi.waitFor(() => expect(boot.state.phase).toBe('closed'));
    expect(scheduled[0]?.ms).toBe(2000);
    scheduled[0]!.task();
    await vi.waitFor(() => expect(boot.state.phase).toBe('ready'));
    expect(ready.mock.calls[0]![0]).toMatchObject({ synced: true, rulesChanged: true });
  });
});
