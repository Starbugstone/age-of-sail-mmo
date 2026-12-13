import { describe, expect, it, vi } from 'vitest';
import { createGameApi } from './client';
import { parseBootstrap, parseCaptain } from './captain';

const captainJson = {
  revision: 3,
  name: 'Ada',
  createdAt: '2026-12-13T10:00:00Z',
  look: { skin: 'Honey', hair: 'Chestnut', coat: 'Admiralty', sash: 'Scarlet', hat: true, beard: true, queue: true },
  guide: { enabled: true, oilUnits: 0, storedOilUnits: 0, profitMinor: 0 },
  purseMinor: 30000,
  ship: { activeHull: 'hero-merchant', owned: ['hero-merchant'], capacityKg: 120000, holdMassKg: 0 },
  hold: {},
  entrepot: {},
  berth: { dockedAt: 'velastra', originId: 'spawn', departedAtMs: 1796652000000, source: 'client-claim' },
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('parseCaptain', () => {
  it('reads the documented shape and drops zero counts', () => {
    const parsed = parseCaptain({ ...captainJson, hold: { 'olive-oil': 40, salt: 0 } });
    expect(parsed).toMatchObject({ revision: 3, purseMinor: 30000, hold: { 'olive-oil': 40 } });
    expect(parsed?.hold).not.toHaveProperty('salt');
    expect(parsed?.berth).toEqual({ dockedAt: 'velastra', originId: 'spawn', departedAtMs: 1796652000000 });
  });

  it.each([
    ['a fractional purse', { purseMinor: 1.5 }],
    ['a negative purse', { purseMinor: -1 }],
    ['a string count', { hold: { salt: '4' } }],
    ['a look object value', { look: { skin: {} } }],
    ['no ship', { ship: null }],
    ['a broken berth', { berth: { dockedAt: 4 } }],
  ])('refuses %s', (_name, patch) => {
    expect(parseCaptain({ ...captainJson, ...patch })).toBeNull();
  });
});

describe('parseBootstrap', () => {
  const full = {
    serverTimeMs: 1,
    user: { id: 7, displayName: 'Ada', admin: false },
    rulesVersion: 'abcdef012345',
    features: { trade: true, fishing: false, odd: 'yes' },
    links: { account: '/account', admin: null },
    captain: null,
  };

  it('reads a bootstrap without a captain; a feature is on only when true', () => {
    expect(parseBootstrap(full)).toEqual({
      unchanged: false,
      serverTimeMs: 1,
      user: full.user,
      rulesVersion: 'abcdef012345',
      features: { trade: true, fishing: false, odd: false },
      captain: null,
    });
  });

  it('reads the unchanged answer', () => {
    expect(parseBootstrap({ serverTimeMs: 2, unchanged: true, revision: 3 })).toEqual({
      unchanged: true,
      serverTimeMs: 2,
      revision: 3,
    });
  });

  it('refuses a malformed captain', () => {
    expect(parseBootstrap({ ...full, captain: { revision: 'x' } })).toBeUndefined();
  });
});

describe('captain and economy calls', () => {
  it('sends the rules version, PUT bodies and the knownRevision query', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => json(200, { captain: captainJson }));
    const api = createGameApi({ pageUrl: 'https://game.test/', fetch, rulesVersion: 'abcdef012345' });
    await expect(api.setGuide(false)).resolves.toMatchObject({ ok: true, value: { revision: 3 } });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect((url as URL).href).toBe('https://game.test/api/v1/captain/guide');
    expect(init?.method).toBe('PUT');
    expect(init?.body).toBe('{"enabled":false}');
    expect(init?.headers).toMatchObject({ 'X-Rules-Version': 'abcdef012345', 'Content-Type': 'application/json' });

    fetch.mockResolvedValueOnce(json(200, { serverTimeMs: 5, unchanged: true, revision: 3 }));
    await expect(api.captain(3)).resolves.toEqual({
      ok: true,
      value: { unchanged: true, serverTimeMs: 5, revision: 3 },
    });
    expect((fetch.mock.calls[1]?.[0] as URL).href).toBe('https://game.test/api/v1/captain?knownRevision=3');
  });

  it('accepts 201 from the commission', async () => {
    const api = createGameApi({
      pageUrl: 'https://game.test/',
      fetch: vi.fn<typeof globalThis.fetch>(async () => json(201, { captain: captainJson })),
    });
    await expect(api.createCaptain(captainJson.look)).resolves.toMatchObject({ ok: true, value: { name: 'Ada' } });
  });

  it('carries the current captain and retryAfterMs on a refusal', async () => {
    const api = createGameApi({
      pageUrl: 'https://game.test/',
      fetch: vi.fn<typeof globalThis.fetch>(async () =>
        json(409, {
          error: { code: 'passage_too_short', message: 'Try again in 3 s.', retryAfterMs: 2500 },
          captain: { ...captainJson, revision: 9 },
        }),
      ),
    });
    const result = await api.berth({ action: 'dock', settlementId: 'velastra' });
    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'http', status: 409, code: 'passage_too_short', retryAfterMs: 2500, captain: { revision: 9 } },
    });
  });

  it('reads Retry-After on a 503 busy', async () => {
    const api = createGameApi({
      pageUrl: 'https://game.test/',
      fetch: vi.fn<typeof globalThis.fetch>(async () =>
        json(503, { error: { code: 'busy', message: 'Busy.' } }, { 'Retry-After': '1' }),
      ),
    });
    const result = await api.trade({
      commandId: 'abcdefghijklmnop',
      settlementId: 'velastra',
      side: 'buy',
      commodityId: 'salt',
      quantity: 1,
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'busy', retryAfterSec: 1 } });
  });

  it('reads a command answer', async () => {
    const api = createGameApi({
      pageUrl: 'https://game.test/',
      fetch: vi.fn<typeof globalThis.fetch>(async () =>
        json(200, { receipt: { kind: 'trade', totalMinor: 180 }, replayed: true, captain: captainJson }),
      ),
    });
    await expect(
      api.transfer({ commandId: 'abcdefghijklmnop', direction: 'deposit', commodityId: 'salt', quantity: 1 }),
    ).resolves.toMatchObject({ ok: true, value: { replayed: true, receipt: { totalMinor: 180 } } });
  });
});
