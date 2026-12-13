import { describe, expect, it, vi, type Mock } from 'vitest';
import type { ApiFailure, ApiResult, CommandAnswer, GameApi, ServerCaptain } from '@aos/game-api';
import { loadLabSettlementControl, loadLabTradeData, type LabResult, type ShipReading } from '@aos/trade-lab';
import { readLook, starterLook, type CaptainLook } from '../port/appearance';
import type { CachedCaptain, CachedVoyage, CaptainCache } from './captainCache';
import { MESSAGES, RETRY_BUDGET_MS, ServerTradeAuthority, onlineFeatures, type SyncStatus } from './serverAuthority';

const data = loadLabTradeData();
const velastra = data.settlement('velastra')!;
const ID = /^cmd-\d+$/;

const captain = (patch: Partial<ServerCaptain> = {}): ServerCaptain => ({
  revision: 4,
  name: 'Ada',
  createdAt: '2026-12-13T10:00:00Z',
  look: { ...starterLook },
  guide: { enabled: true, oilUnits: 0, storedOilUnits: 0, profitMinor: 0 },
  purseMinor: 30000,
  ship: { activeHull: 'hero-merchant', owned: ['hero-merchant'], capacityKg: 120000, holdMassKg: 0 },
  hold: {},
  entrepot: {},
  berth: { dockedAt: 'velastra', originId: 'spawn', departedAtMs: 1 },
  ...patch,
});

const ok = <T>(value: T): ApiResult<T> => ({ ok: true, value });
const http = (status: number, code: string, extra: Partial<ApiFailure & { kind: 'http' }> = {}): ApiResult<never> => ({
  ok: false,
  error: {
    kind: 'http',
    status,
    code,
    message: `server: ${code}`,
    fields: {},
    retryAfterSec: null,
    retryAfterMs: null,
    captain: null,
    ...extra,
  },
});
const network: ApiResult<never> = { ok: false, error: { kind: 'network' } };
const answer = (c: ServerCaptain, receipt: Record<string, unknown> = {}): ApiResult<CommandAnswer> =>
  ok({ receipt, replayed: false, captain: c });

/** A promise the test resolves by hand, to look at the authority while a command is in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const failing = async (): Promise<ApiResult<never>> => network;

type MockedApi = { [K in keyof GameApi]: K extends 'onSessionExpired' ? GameApi[K] : Mock<GameApi[K]> };

function setup(
  options: {
    captain?: ServerCaptain;
    synced?: boolean;
    features?: Record<string, boolean>;
    ship?: Partial<ShipReading>;
    api?: Partial<MockedApi>;
  } = {},
) {
  const api = {
    session: vi.fn(failing),
    me: vi.fn(failing),
    login: vi.fn(failing),
    logout: vi.fn(failing),
    register: vi.fn(failing),
    resendVerification: vi.fn(failing),
    requestPasswordReset: vi.fn(failing),
    captain: vi.fn<GameApi['captain']>(async (known) => ok({ unchanged: true, serverTimeMs: 1, revision: known ?? 0 })),
    createCaptain: vi.fn<GameApi['createCaptain']>(failing),
    setLook: vi.fn<GameApi['setLook']>(failing),
    setGuide: vi.fn<GameApi['setGuide']>(failing),
    berth: vi.fn<GameApi['berth']>(failing),
    trade: vi.fn<GameApi['trade']>(failing),
    transfer: vi.fn<GameApi['transfer']>(failing),
    yardOrder: vi.fn<GameApi['yardOrder']>(failing),
    onSessionExpired: () => () => true,
    ...options.api,
  };
  const written: CachedCaptain[] = [];
  const voyages: CachedVoyage[] = [];
  const cache: CaptainCache = {
    read: () => written.at(-1) ?? null,
    write: (entry) => written.push(entry),
    readVoyage: () => voyages.at(-1) ?? null,
    writeVoyage: (entry) => voyages.push(entry),
    close: () => undefined,
  };
  const statuses: SyncStatus[] = [];
  const sleeps: number[] = [];
  let clock = 0;
  let ids = 0;
  const diverged = vi.fn();
  const ship: ShipReading = {
    pos: { x: velastra.harbour.x, z: velastra.harbour.z },
    headingRad: 0,
    speedMs: 0,
    anchored: false,
    ...options.ship,
  };
  const trade = new ServerTradeAuthority<CaptainLook>({
    api,
    data,
    control: loadLabSettlementControl(data),
    probe: {
      reading: () => ship,
      simTimeSec: () => 100,
      capacityKg: () => 120000,
      calendar: () => ({ hour: 10, season: 'summer', weather: 'breeze' }) as never,
      feedingBout: () => false,
      checkpoint: () => ({ version: 1, region: data.regionId, look: starterLook, portId: null }),
    },
    captain: options.captain ?? captain(),
    features: options.features ?? { trade: true, entrepot: true, shipyard: true, fishing: false },
    synced: options.synced ?? true,
    cache,
    voyage: null,
    lookOf: (c) => readLook(c.look),
    lookJson: (look) => ({ ...look }),
    newCommandId: () => `cmd-${++ids}`,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    nowMs: () => clock,
    onStatus: (s) => statuses.push(s),
    onDiverged: diverged,
  });
  return { trade, api, written, voyages, statuses, sleeps, diverged, ship };
}

const bodyOf = <T>(mock: { mock: { calls: T[][] } }, i = 0): T => mock.mock.calls[i]![0]!;

describe('ServerTradeAuthority: money and cargo are pessimistic', () => {
  it('marks the command pending, refuses a second one, then replaces the mirror from the server', async () => {
    const reply = deferred<ApiResult<CommandAnswer>>();
    const { trade, api, written, statuses } = setup({ api: { trade: vi.fn(() => reply.promise) } });

    const command = trade.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 100 });
    expect(command).toBeInstanceOf(Promise);
    expect(trade.snapshot().pending).toBe(true);
    expect(trade.snapshot().authority).toBe('server');
    // Pessimistic: nothing moves before the server answers.
    expect(trade.state().purseMinor).toBe(30000);
    expect(trade.state().hold).toEqual({});
    expect(statuses.at(-1)).toBe('confirming');
    expect(trade.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 1 })).toEqual({
      ok: false,
      reason: MESSAGES.waiting,
    });

    const sent = bodyOf(api.trade);
    expect(sent).toEqual({
      commandId: 'cmd-1',
      settlementId: 'velastra',
      side: 'buy',
      commodityId: 'olive-oil',
      quantity: 100,
      limitTotalMinor: 18000,
    });
    // The server's numbers win, even where they differ from the local prediction.
    const server = captain({ revision: 5, purseMinor: 11111, hold: { 'olive-oil': 100 } });
    reply.resolve(answer(server, { quantity: 100, totalMinor: 18000, unitPriceMinor: 180 }));
    const result = (await command) as LabResult<{ purseAfterMinor: number; text: string }>;
    expect(result).toMatchObject({
      ok: true,
      receipt: { purseAfterMinor: 11111, text: 'Bought 100 jars of olive oil for 180.00 silver at Velastra.' },
    });
    expect(trade.state().purseMinor).toBe(11111);
    expect(trade.state().hold).toEqual({ 'olive-oil': 100 });
    expect(trade.snapshot().pending).toBe(false);
    expect(written.at(-1)?.captain.revision).toBe(5);
    expect(statuses.at(-1)).toBe('synced');
  });

  it('refuses at once from the local rules without asking the server', () => {
    const { trade, api } = setup({
      captain: captain({ berth: { dockedAt: null, originId: 'spawn', departedAtMs: 1 } }),
    });
    expect(trade.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 1 })).toEqual({
      ok: false,
      reason: 'Dock at a settlement to trade.',
    });
    expect(trade.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 1 })).not.toBeInstanceOf(Promise);
    expect(api.trade).not.toHaveBeenCalled();
  });

  it('shows the server refusal and replaces the mirror from the captain it carries', async () => {
    const server = captain({ revision: 6, purseMinor: 50 });
    const { trade, diverged } = setup({
      api: {
        trade: vi.fn(async () => http(409, 'insufficient_funds', { message: 'Not enough silver.', captain: server })),
      },
    });
    await expect(trade.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 10 })).resolves.toEqual({
      ok: false,
      reason: 'Not enough silver.',
    });
    expect(trade.state().purseMinor).toBe(50);
    expect(trade.snapshot().lastMessage).toBe('Not enough silver.');
    expect(diverged).not.toHaveBeenCalled();
  });

  it('asks for a reload when a refusal shows the berth moved under the scene', async () => {
    const elsewhere = captain({ revision: 9, berth: { dockedAt: null, originId: 'velastra', departedAtMs: 2 } });
    const { trade, diverged } = setup({
      api: { trade: vi.fn(async () => http(409, 'not_docked', { captain: elsewhere })) },
    });
    await trade.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 1 });
    expect(diverged).toHaveBeenCalledOnce();
    expect(trade.state().dockedAt).toBeNull();
  });

  it('never goes back to an older revision', async () => {
    const { trade } = setup({
      captain: captain({ revision: 10 }),
      api: { trade: vi.fn(async () => answer(captain({ revision: 8, purseMinor: 1 }))) },
    });
    await trade.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 1 });
    expect(trade.state().purseMinor).toBe(30000);
  });
});

describe('ServerTradeAuthority: retries', () => {
  it('retries a lost answer with the same commandId and body, honouring Retry-After', async () => {
    const replies: ApiResult<CommandAnswer>[] = [
      network,
      http(503, 'busy', { retryAfterSec: 1 }),
      http(429, 'rate_limited', { retryAfterSec: 5 }),
      answer(captain({ revision: 5, purseMinor: 29820, hold: { salt: 1 } })),
    ];
    const { trade, api, sleeps, statuses } = setup({
      api: { trade: vi.fn(async () => replies.shift()!) },
    });
    const result = await trade.trade({ side: 'buy', commodityId: 'salt', quantity: 1 });
    expect(result.ok).toBe(true);
    expect(api.trade).toHaveBeenCalledTimes(4);
    const bodies = api.trade.mock.calls.map(([body]) => body);
    expect(new Set(bodies.map((b) => b.commandId))).toEqual(new Set(['cmd-1']));
    expect(bodies.every((b) => JSON.stringify(b) === JSON.stringify(bodies[0]))).toBe(true);
    expect(bodies[0]!.commandId).toMatch(ID);
    expect(sleeps).toEqual([1000, 2000, 5000]);
    expect(statuses).toContain('retrying');
    expect(statuses.at(-1)).toBe('synced');
  });

  it('gives up after the retry budget, refetches the captain and says it was not confirmed', async () => {
    const fresh = captain({ revision: 7, purseMinor: 12000, hold: { 'olive-oil': 100 } });
    const { trade, api, sleeps } = setup({
      api: {
        trade: vi.fn(async () => network),
        captain: vi.fn(async () =>
          ok({
            unchanged: false as const,
            serverTimeMs: 1,
            user: { id: 1, displayName: 'Ada', admin: false },
            rulesVersion: 'x',
            features: { trade: true },
            captain: fresh,
          }),
        ),
      },
    });
    await expect(trade.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 100 })).resolves.toEqual({
      ok: false,
      reason: MESSAGES.notConfirmed,
    });
    expect(sleeps.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(RETRY_BUDGET_MS);
    expect(api.captain).toHaveBeenCalledExactlyOnceWith(4);
    // The command may have gone through: the server's state is shown, never a guess.
    expect(trade.state().purseMinor).toBe(12000);
    expect(trade.state().hold).toEqual({ 'olive-oil': 100 });
  });
});

describe('ServerTradeAuthority: session and version', () => {
  it('stops on 401, shows signed out, and resumes after a new sign-in', async () => {
    const { trade, api, statuses } = setup({ api: { trade: vi.fn(async () => http(401, 'unauthenticated')) } });
    await expect(trade.trade({ side: 'buy', commodityId: 'salt', quantity: 1 })).resolves.toEqual({
      ok: false,
      reason: MESSAGES.signedOut,
    });
    expect(statuses.at(-1)).toBe('signed-out');
    expect(trade.trade({ side: 'buy', commodityId: 'salt', quantity: 1 })).toEqual({
      ok: false,
      reason: MESSAGES.signedOut,
    });
    expect(api.trade).toHaveBeenCalledTimes(1);

    api.trade.mockResolvedValue(answer(captain({ revision: 5, purseMinor: 29820, hold: { salt: 1 } })));
    await expect(trade.resume()).resolves.toBe(true);
    expect(api.captain).toHaveBeenCalledWith(4);
    expect(statuses.at(-1)).toBe('synced');
    await expect(trade.trade({ side: 'buy', commodityId: 'salt', quantity: 1 })).resolves.toMatchObject({ ok: true });
  });

  it('blocks every command behind the reload banner on rules_changed', async () => {
    const { trade, api, statuses } = setup({ api: { berth: vi.fn(async () => http(409, 'rules_changed')) } });
    await expect(trade.undock()).resolves.toEqual({ ok: false, reason: MESSAGES.reload });
    expect(statuses.at(-1)).toBe('reload');
    expect(trade.trade({ side: 'sell', commodityId: 'salt', quantity: 1 })).toEqual({
      ok: false,
      reason: MESSAGES.reload,
    });
    expect(api.trade).not.toHaveBeenCalled();
  });

  it('starts blocked when the bootstrap reported other rules', () => {
    const { trade, api } = setup();
    const blocked = new ServerTradeAuthority({
      ...(trade as unknown as { deps: ConstructorParameters<typeof ServerTradeAuthority>[0] }).deps,
      rulesChanged: true,
    });
    expect(blocked.undock()).toEqual({ ok: false, reason: MESSAGES.reload });
    expect(api.berth).not.toHaveBeenCalled();
  });
});

describe('ServerTradeAuthority: cache first paint', () => {
  it('revalidates a cached captain before the first command goes out', async () => {
    const order: string[] = [];
    const fresh = captain({ revision: 5, purseMinor: 100 });
    const { trade, api } = setup({
      synced: false,
      api: {
        captain: vi.fn(async (known?: number) => {
          order.push(`captain?knownRevision=${known}`);
          return ok({
            unchanged: false as const,
            serverTimeMs: 1,
            user: { id: 1, displayName: 'Ada', admin: false },
            rulesVersion: 'x',
            features: { trade: true },
            captain: fresh,
          });
        }),
        trade: vi.fn(async () => {
          order.push('trade');
          return http(409, 'insufficient_funds', { captain: fresh });
        }),
      },
    });
    expect(trade.snapshot().wallet.minor).toBe(30000);
    const result = await trade.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 1 });
    // The revalidated purse (1.00 silver) fails the local precheck for 1.80: the request never leaves.
    expect(order).toEqual(['captain?knownRevision=4']);
    expect(result).toEqual({ ok: false, reason: 'Not enough silver: 1.80 silver needed.' });
    expect(api.trade).not.toHaveBeenCalled();
  });
});

describe('ServerTradeAuthority: dock, look and guide', () => {
  it('docks through the berth endpoint and shows the passage refusal', async () => {
    const atSea = captain({ berth: { dockedAt: null, originId: 'spawn', departedAtMs: 1 } });
    const { trade, api } = setup({
      captain: atSea,
      api: {
        berth: vi.fn(async () =>
          http(409, 'passage_too_short', {
            message: 'The harbour master has not seen you arrive yet. Try again in 12 s.',
            retryAfterMs: 11500,
            captain: atSea,
          }),
        ),
      },
    });
    await expect(trade.dock()).resolves.toEqual({
      ok: false,
      reason: 'The harbour master has not seen you arrive yet. Try again in 12 s.',
    });
    expect(bodyOf(api.berth)).toEqual({ action: 'dock', settlementId: 'velastra' });
    expect(trade.state().dockedAt).toBeNull();

    api.berth.mockResolvedValueOnce(ok(captain({ revision: 5 })));
    await expect(trade.dock()).resolves.toEqual({
      ok: true,
      message: 'Docked at Velastra.',
      receipt: { settlementId: 'velastra' },
    });
    expect(trade.state().dockedAt).toBe('velastra');
  });

  it('refuses to dock out of reach without asking the server', () => {
    const { trade, api } = setup({
      captain: captain({ berth: null }),
      ship: { pos: { x: 0, z: -1470 } },
    });
    expect(trade.dock()).toMatchObject({ ok: false });
    expect(api.berth).not.toHaveBeenCalled();
  });

  it('shows the guide at once and puts it back on refusal', async () => {
    const reply = deferred<ApiResult<ServerCaptain>>();
    const { trade } = setup({ api: { setGuide: vi.fn(() => reply.promise) } });
    const command = trade.showGuide(false);
    expect(trade.state().captain.guide).toBe(false);
    reply.resolve(http(422, 'invalid_input'));
    await expect(command).resolves.toMatchObject({ ok: false });
    expect(trade.state().captain.guide).toBe(true);
  });

  it('saves a look and reports a refusal so the scene can roll it back', async () => {
    const { trade, api } = setup({ api: { setLook: vi.fn(async () => http(422, 'invalid_input')) } });
    const look = { ...starterLook, coat: 'Bordeaux' as const };
    await expect(trade.setLook(look)).resolves.toMatchObject({ ok: false });
    expect(bodyOf(api.setLook)).toEqual(look);
    api.setLook.mockResolvedValueOnce(ok(captain({ revision: 5, look })));
    await expect(trade.setLook(look)).resolves.toMatchObject({ ok: true, message: 'Appearance saved.' });
  });

  it('auto-undocks on the server when the ship has left the harbour', async () => {
    const { trade, api, ship } = setup({
      api: { berth: vi.fn(async () => ok(captain({ revision: 5, berth: null }))) },
    });
    trade.observe();
    expect(api.berth).not.toHaveBeenCalled();
    Object.assign(ship.pos, { x: velastra.harbour.x + velastra.dockRadiusM + 10 });
    trade.observe();
    trade.observe();
    expect(api.berth).toHaveBeenCalledExactlyOnceWith({ action: 'undock' });
  });
});

describe('ServerTradeAuthority: features', () => {
  it('turns on only what both the server and this client run', () => {
    expect(
      onlineFeatures({ trade: true, entrepot: true, shipyard: false, fishing: true, pve: true, piracy: true }),
    ).toEqual({
      trade: true,
      entrepot: true,
      shipyard: false,
      fishing: false,
      contracts: false,
      patrol: false,
      piracy: false,
      repair: false,
    });
  });

  it('refuses offline-only commands and closed services without a request', () => {
    const { trade, api } = setup({ features: { trade: false } });
    expect(trade.cast()).toEqual({ ok: false, reason: MESSAGES.offlineOnly });
    expect(trade.contract()).toEqual({ ok: false, reason: MESSAGES.offlineOnly });
    expect(trade.repair()).toEqual({ ok: false, reason: MESSAGES.offlineOnly });
    expect(trade.trade({ side: 'buy', commodityId: 'salt', quantity: 1 })).toEqual({
      ok: false,
      reason: MESSAGES.closed,
    });
    expect(trade.snapshot().features.fishing).toBe(false);
    expect(api.trade).not.toHaveBeenCalled();
  });

  it('keeps the voyage checkpoint local and never resets the server captain', () => {
    const { trade, voyages, api } = setup();
    trade.persist();
    expect(voyages.at(-1)).toMatchObject({ clockSec: 100, voyage: { region: data.regionId } });
    trade.resetSave();
    expect(trade.snapshot().lastMessage).toBe(MESSAGES.reset);
    expect(trade.state().purseMinor).toBe(30000);
    expect(Object.values(api).filter((f) => vi.isMockFunction(f) && f.mock.calls.length > 0)).toEqual([]);
  });
});

describe('ServerTradeAuthority: a command never rejects', () => {
  it('turns a thrown error into a refusal and frees the lane', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { trade } = setup({
      api: {
        trade: vi.fn(() => {
          throw new Error('boom');
        }),
      },
    });
    await expect(trade.trade({ side: 'buy', commodityId: 'salt', quantity: 1 })).resolves.toEqual({
      ok: false,
      reason: MESSAGES.unreachable,
    });
    expect(error).toHaveBeenCalledOnce();
    expect(trade.snapshot().pending).toBe(false);
    error.mockRestore();
  });
});
