import { describe, expect, it, vi } from 'vitest';
import { createGameApi, parseRetryAfter } from './client';

const user = {
  id: 7,
  email: 'captain@example.test',
  displayName: 'Ada Rossi',
  emailVerified: true,
  admin: false,
  createdAt: '2026-12-13T09:00:00+00:00',
};

const urlOf = (input: unknown): string =>
  input instanceof URL ? input.href : typeof input === 'string' ? input : 'not a URL';
const bodyOf = (init: RequestInit | undefined): string => (typeof init?.body === 'string' ? init.body : '');

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>;

function fakeFetch(handler: Handler) {
  return vi.fn<typeof globalThis.fetch>(async (input, init = {}) => {
    const url = input instanceof URL ? input : new URL(input instanceof Request ? input.url : input);
    return handler(url, init);
  });
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const error = (status: number, code: string, extra: Record<string, unknown> = {}, headers = {}) =>
  json(status, { error: { code, message: `server says ${code}`, ...extra } }, headers);

describe('createGameApi', () => {
  const sound = { muted: true, volume: 42, ambient: 100, effects: 0, revision: 3 };

  it('reads sound in the private account and writes a guarded mix without naming a captain', async () => {
    const fetch = fakeFetch((url) =>
      url.pathname.endsWith('/sound')
        ? new Response(null, { status: 204 })
        : json(200, { authenticated: true, user: { ...user, sound } }),
    );
    const api = createGameApi({ pageUrl: 'https://game.test/play/', fetch });
    await expect(api.session()).resolves.toMatchObject({ ok: true, value: { user: { sound } } });
    await expect(api.login({ email: user.email, password: 'secret' })).resolves.toMatchObject({
      ok: true,
      value: { sound },
    });
    await expect(api.saveSound(user.id, sound)).resolves.toEqual({ ok: true, value: null });
    const [url, init] = fetch.mock.calls[2] ?? [];
    expect(urlOf(url)).toBe('https://game.test/api/v1/me/sound');
    expect(init).toMatchObject({ method: 'PUT', credentials: 'same-origin', keepalive: true });
    expect(JSON.parse(bodyOf(init))).toEqual({ expectedUserId: user.id, ...sound });
  });

  it.each([{ muted: 1 }, { volume: 0.6 }, { effects: '10' }, { ambient: -1 }, { volume: 101 }, { revision: -1 }])(
    'does not apply an invalid mix or block sign-in for %o',
    async (bad) => {
      const fetch = fakeFetch(() => json(200, { user: { ...user, sound: { ...sound, ...bad } } }));
      const api = createGameApi({ pageUrl: 'https://game.test/', fetch });
      await expect(api.me()).resolves.toEqual({ ok: true, value: user });
    },
  );

  it('reads the signed-in captain from /api/v1/me', async () => {
    const fetch = fakeFetch(() => json(200, { user }));
    const api = createGameApi({ pageUrl: 'https://game.test/', fetch });
    await expect(api.me()).resolves.toEqual({ ok: true, value: user });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(urlOf(url)).toBe('https://game.test/api/v1/me');
    expect(init?.method).toBe('GET');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.body).toBeUndefined();
  });

  it.each([
    ['anonymous', { authenticated: false }, { ok: true, value: { user: null, guestPlay: false } }],
    [
      'anonymous, guests welcome',
      { authenticated: false, guestPlay: true },
      { ok: true, value: { user: null, guestPlay: true } },
    ],
    [
      'guest play not strictly true',
      { authenticated: false, guestPlay: 'yes' },
      { ok: true, value: { user: null, guestPlay: false } },
    ],
    ['signed in', { authenticated: true, user, guestPlay: false }, { ok: true, value: { user, guestPlay: false } }],
    ['signed in without a valid user', { authenticated: true, user: { id: 7 } }, null],
    ['no authenticated flag', { user }, null],
    ['not an object', ['authenticated'], null],
  ])('reads /api/v1/auth/session: %s', async (_name, body, expected) => {
    const fetch = fakeFetch(() => json(200, body));
    const api = createGameApi({ pageUrl: 'https://game.test/', fetch });
    await expect(api.session()).resolves.toEqual(
      expected ?? { ok: false, error: { kind: 'invalid-response', status: 200 } },
    );
    expect(urlOf(fetch.mock.calls[0]?.[0])).toBe('https://game.test/api/v1/auth/session');
  });

  it('does not report an expired session from the session check itself', async () => {
    const api = createGameApi({ pageUrl: 'https://game.test/', fetch: fakeFetch(() => error(401, 'unauthenticated')) });
    const expired = vi.fn();
    api.onSessionExpired(expired);
    await expect(api.session()).resolves.toMatchObject({ ok: false, error: { kind: 'http', status: 401 } });
    expect(expired).not.toHaveBeenCalled();
  });

  it('sends mutations as JSON so the request guard accepts them', async () => {
    const fetch = fakeFetch(() => json(200, { user }));
    const api = createGameApi({ pageUrl: 'https://game.test/play/index.html', fetch });
    await api.login({ email: user.email, password: 'correct horse battery' });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(urlOf(url)).toBe('https://game.test/api/v1/auth/login');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(JSON.parse(bodyOf(init))).toEqual({ email: user.email, password: 'correct horse battery' });
  });

  it('posts an empty JSON object to log out and accepts 204', async () => {
    const fetch = fakeFetch(() => new Response(null, { status: 204 }));
    const api = createGameApi({ pageUrl: 'https://game.test/', fetch });
    await expect(api.logout()).resolves.toEqual({ ok: true, value: null });
    expect(fetch.mock.calls[0]?.[1]?.body).toBe('{}');
  });

  it.each([
    ['register', 'api/v1/auth/register'],
    ['resendVerification', 'api/v1/auth/verification/resend'],
    ['requestPasswordReset', 'api/v1/auth/password-reset'],
  ] as const)('%s accepts 202 at %s', async (method, path) => {
    const fetch = fakeFetch(() => json(202, { status: 'accepted', message: 'ok' }));
    const api = createGameApi({ pageUrl: 'https://game.test/', fetch });
    const result =
      method === 'register'
        ? await api.register({ email: user.email, displayName: 'Ada Rossi', password: 'long enough secret' })
        : await api[method](user.email);
    expect(result).toEqual({ ok: true, value: null });
    expect(urlOf(fetch.mock.calls[0]?.[0])).toBe(`https://game.test/${path}`);
  });

  it('rejects a user body that does not match the contract', async () => {
    const api = createGameApi({
      pageUrl: 'https://game.test/',
      fetch: fakeFetch(() => json(200, { user: { ...user, admin: 'yes' } })),
    });
    await expect(api.me()).resolves.toEqual({ ok: false, error: { kind: 'invalid-response', status: 200 } });
  });

  it('rejects a success that is not JSON', async () => {
    const api = createGameApi({
      pageUrl: 'https://game.test/',
      fetch: fakeFetch(() => new Response('<html></html>', { status: 200 })),
    });
    await expect(api.me()).resolves.toEqual({ ok: false, error: { kind: 'invalid-response', status: 200 } });
  });

  it('returns the error code, message and field errors', async () => {
    const api = createGameApi({
      pageUrl: 'https://game.test/',
      fetch: fakeFetch(() =>
        error(422, 'invalid_input', { fields: { displayName: 'Too short.', password: 'Too short.', bad: 4 } }),
      ),
    });
    const result = await api.register({ email: 'a@b.test', displayName: 'A', password: 'x' });
    expect(result).toEqual({
      ok: false,
      error: {
        kind: 'http',
        status: 422,
        code: 'invalid_input',
        message: 'server says invalid_input',
        fields: { displayName: 'Too short.', password: 'Too short.' },
        retryAfterSec: null,
        retryAfterMs: null,
        captain: null,
      },
    });
  });

  it('falls back to a generic code when the error body is not the documented shape', async () => {
    const api = createGameApi({
      pageUrl: 'https://game.test/',
      fetch: fakeFetch(() => new Response('Bad Gateway', { status: 502 })),
    });
    await expect(api.me()).resolves.toMatchObject({
      ok: false,
      error: { kind: 'http', status: 502, code: 'http_error' },
    });
  });

  it('reads Retry-After on a 429', async () => {
    const api = createGameApi({
      pageUrl: 'https://game.test/',
      fetch: fakeFetch(() => error(429, 'rate_limited', {}, { 'Retry-After': '42' })),
    });
    await expect(api.resendVerification(user.email)).resolves.toMatchObject({
      ok: false,
      error: { code: 'rate_limited', retryAfterSec: 42 },
    });
  });

  it('announces an expired session on 401 from a session request, not from a wrong password', async () => {
    const api = createGameApi({
      pageUrl: 'https://game.test/',
      fetch: fakeFetch((url) =>
        error(401, url.pathname.endsWith('/login') ? 'invalid_credentials' : 'unauthenticated'),
      ),
    });
    const expired = vi.fn();
    const unsubscribe = api.onSessionExpired(expired);

    await api.me();
    expect(expired).toHaveBeenCalledTimes(1);

    await api.login({ email: user.email, password: 'wrong password' });
    expect(expired).toHaveBeenCalledTimes(1);

    unsubscribe();
    await api.me();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('reports a network failure', async () => {
    const api = createGameApi({
      pageUrl: 'https://game.test/',
      fetch: fakeFetch(() => {
        throw new TypeError('Failed to fetch');
      }),
    });
    await expect(api.me()).resolves.toEqual({ ok: false, error: { kind: 'network' } });
  });

  it('aborts a request that outlives the timeout', async () => {
    vi.useFakeTimers();
    try {
      const api = createGameApi({
        pageUrl: 'https://game.test/',
        timeoutMs: 2000,
        fetch: fakeFetch(
          (_url, init) =>
            new Promise((_resolve, reject) =>
              init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))),
            ),
        ),
      });
      const result = api.me();
      await vi.advanceTimersByTimeAsync(2000);
      await expect(result).resolves.toEqual({ ok: false, error: { kind: 'timeout' } });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('parseRetryAfter', () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  it.each([
    [null, null],
    ['30', 30],
    [' 0 ', 0],
    ['Sun, 13 Dec 2026 12:01:30 GMT', 90],
    ['Sun, 13 Dec 2026 11:00:00 GMT', 0],
    ['soon', null],
  ])('%s → %s', (header, seconds) => {
    expect(parseRetryAfter(header, now)).toBe(seconds);
  });
});
