import { describe, expect, it, vi } from 'vitest';
import type { Account, ApiFailure, ApiResult, GameApi, SessionAnswer } from '@aos/game-api';
import { createSession, SESSION_CHECK_MIN_MS } from './session';
import { describeFailure } from './messages';

const ada: Account = {
  id: 7,
  email: 'ada@example.test',
  displayName: 'Ada Rossi',
  emailVerified: true,
  admin: false,
  createdAt: '2026-12-13T09:00:00+00:00',
};
const bea: Account = { ...ada, id: 8, email: 'bea@example.test', displayName: 'Bea Conti' };

const ok = <T>(value: T): ApiResult<T> => ({ ok: true, value });
/** A session answer: the user (or none) and the admin's guest-play switch. */
const as = (user: Account | null, guestPlay = false): ApiResult<SessionAnswer> => ok({ user, guestPlay });
const httpError = (
  status: number,
  code: string,
  extra: Partial<ApiFailure & { kind: 'http' }> = {},
): ApiResult<never> => ({
  ok: false,
  error: {
    kind: 'http',
    status,
    code,
    message: code,
    fields: {},
    retryAfterSec: null,
    retryAfterMs: null,
    captain: null,
    ...extra,
  },
});

function fakeApi(overrides: Partial<GameApi> = {}) {
  const expired = new Set<() => void>();
  const api = {
    session: vi.fn<GameApi['session']>(async () => as(null)),
    me: vi.fn<GameApi['me']>(async () => ok(ada)),
    login: vi.fn<GameApi['login']>(async () => ok(ada)),
    logout: vi.fn<GameApi['logout']>(async () => ok(null)),
    register: vi.fn<GameApi['register']>(async () => ok(null)),
    resendVerification: vi.fn<GameApi['resendVerification']>(async () => ok(null)),
    requestPasswordReset: vi.fn<GameApi['requestPasswordReset']>(async () => ok(null)),
    captain: vi.fn<GameApi['captain']>(async () => down),
    createCaptain: vi.fn<GameApi['createCaptain']>(async () => down),
    setLook: vi.fn<GameApi['setLook']>(async () => down),
    setGuide: vi.fn<GameApi['setGuide']>(async () => down),
    berth: vi.fn<GameApi['berth']>(async () => down),
    trade: vi.fn<GameApi['trade']>(async () => down),
    transfer: vi.fn<GameApi['transfer']>(async () => down),
    yardOrder: vi.fn<GameApi['yardOrder']>(async () => down),
    onSessionExpired(listener: () => void) {
      expired.add(listener);
      return () => expired.delete(listener);
    },
    ...overrides,
  };
  return { api, expire: () => expired.forEach((l) => l()) };
}

function setup(overrides: Partial<GameApi> = {}) {
  const { api, expire } = fakeApi(overrides);
  const restart = vi.fn();
  const scheduled: { task: () => void; ms: number; cancelled: boolean }[] = [];
  let clock = 0;
  const session = createSession({
    api,
    restart,
    now: () => clock,
    schedule: (task, ms) => {
      const entry = { task, ms, cancelled: false };
      scheduled.push(entry);
      return () => (entry.cancelled = true);
    },
  });
  return { session, api, restart, expire, scheduled, advance: (ms: number) => (clock += ms) };
}

const down: ApiResult<never> = { ok: false, error: { kind: 'network' } };

describe('session boot', () => {
  it('goes straight into the game when already signed in', async () => {
    const { session } = setup({ session: vi.fn(async () => as(ada)) });
    await session.boot();
    expect(session.state.phase).toBe('signed-in');
    expect(session.state.user?.displayName).toBe('Ada Rossi');
  });

  it('opens the front door without a session', async () => {
    const { session } = setup();
    await session.boot();
    expect(session.state.phase).toBe('signed-out');
    expect(session.state.view).toBe('sign-in');
  });

  it('closes the harbour and retries with backoff when the server is down', async () => {
    const answers: ApiResult<SessionAnswer>[] = [down, httpError(503, 'http_error'), as(null)];
    const { session, scheduled } = setup({ session: vi.fn(async () => answers.shift() ?? down) });
    await session.boot();
    expect(session.state.phase).toBe('closed');
    expect(scheduled.map((s) => s.ms)).toEqual([2000]);
    scheduled[0]?.task();
    await vi.waitFor(() => expect(scheduled).toHaveLength(2));
    expect(scheduled[1]?.ms).toBe(4000);
    expect(session.state.retryInSec).toBe(4);
    await session.retry();
    expect(scheduled[1]?.cancelled).toBe(true);
    expect(session.state.phase).toBe('signed-out');
  });
});

describe('guest play', () => {
  it('opens a guest voyage only when the server allows guests', async () => {
    const { session, api } = setup({ session: vi.fn(async () => as(null, true)) });
    await session.boot();
    expect(session.state.guestPlay).toBe(true);
    session.sailAsGuest();
    expect(session.state.phase).toBe('guest');
    expect(session.state.user).toBeNull();
    expect(api.login).not.toHaveBeenCalled();
  });

  it('keeps the front door when guest voyages are closed', async () => {
    const { session } = setup();
    await session.boot();
    expect(session.state.guestPlay).toBe(false);
    session.sailAsGuest();
    expect(session.state.phase).toBe('signed-out');
  });

  it('never falls back to a guest voyage when the session check fails', async () => {
    const { session } = setup({ session: vi.fn(async () => down) });
    await session.boot();
    session.sailAsGuest();
    expect(session.state.phase).toBe('closed');
  });

  it('ignores 401 events and skips session checks during a guest voyage', async () => {
    const { session, api, expire, advance } = setup({ session: vi.fn(async () => as(null, true)) });
    await session.boot();
    session.sailAsGuest();
    expire();
    advance(SESSION_CHECK_MIN_MS);
    await session.checkSession();
    expect(session.state.expired).toBe(false);
    expect(api.session).toHaveBeenCalledTimes(1);
  });

  it('asks a captain, never a guest, to sign in again after a 401 from the quay market', async () => {
    const guest = setup({ session: vi.fn(async () => as(null, true)) });
    await guest.session.boot();
    guest.session.sailAsGuest();
    guest.session.markExpired();
    expect(guest.session.state.expired).toBe(false);

    const captain = setup({ session: vi.fn(async () => as(ada)) });
    await captain.session.boot();
    captain.session.markExpired();
    expect(captain.session.state.expired).toBe(true);
  });

  it('opens the requested front-door view after leaving a guest voyage', () => {
    const { api } = fakeApi();
    const session = createSession({
      api,
      restart: vi.fn(),
      now: () => 0,
      schedule: () => () => {},
      initialView: 'register',
    });
    expect(session.state.view).toBe('register');
  });
});

describe('front door', () => {
  it('signs in and trims the email', async () => {
    const { session, api } = setup();
    await session.boot();
    await session.signIn({ email: '  ada@example.test ', password: ' secret with spaces ' });
    expect(api.login).toHaveBeenCalledWith({ email: 'ada@example.test', password: ' secret with spaces ' });
    expect(session.state.phase).toBe('signed-in');
    expect(session.state.feedback).toBeNull();
  });

  it('keeps the front door and explains a rejected sign-in', async () => {
    const { session } = setup({ login: vi.fn(async () => httpError(403, 'email_not_verified')) });
    await session.boot();
    await session.signIn({ email: 'ada@example.test', password: 'x' });
    expect(session.state.phase).toBe('signed-out');
    expect(session.state.feedback?.code).toBe('email_not_verified');
    expect(session.state.email).toBe('ada@example.test');
  });

  it('ends registration at the inbox', async () => {
    const { session } = setup();
    await session.boot();
    session.show('register');
    await session.register({ email: 'ada@example.test', displayName: ' Ada Rossi ', password: 'long enough secret' });
    expect(session.state.view).toBe('inbox');
    expect(session.state.phase).toBe('signed-out');
  });

  it('keeps the registration form with field errors', async () => {
    const { session } = setup({
      register: vi.fn(async () => httpError(422, 'invalid_input', { fields: { password: 'Too short.' } })),
    });
    await session.boot();
    session.show('register');
    await session.register({ email: 'ada@example.test', displayName: 'Ada', password: 'short' });
    expect(session.state.view).toBe('register');
    expect(session.state.feedback?.fields).toEqual({ password: 'Too short.' });
  });

  it('confirms resend and reset requests without saying whether the address exists', async () => {
    const { session } = setup();
    await session.boot();
    await session.resendVerification('ada@example.test');
    expect(session.state.notice).toMatch(/If that address/);
    await session.requestPasswordReset('ada@example.test');
    expect(session.state.notice).toMatch(/If that address/);
  });
});

describe('in game', () => {
  async function signedIn(overrides: Partial<GameApi> = {}) {
    const ctx = setup({ session: vi.fn(async () => as(ada)), ...overrides });
    await ctx.session.boot();
    return ctx;
  }

  it('signs out and restarts into the front door', async () => {
    const { session, api, restart } = await signedIn();
    await session.signOut();
    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(session.state.phase).toBe('signed-out');
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('stays in the game when sign-out cannot reach the server', async () => {
    const { session, restart } = await signedIn({
      logout: vi.fn(async (): Promise<ApiResult<null>> => ({ ok: false, error: { kind: 'timeout' } })),
    });
    await session.signOut();
    expect(session.state.phase).toBe('signed-in');
    expect(session.state.feedback?.code).toBe('timeout');
    expect(restart).not.toHaveBeenCalled();
  });

  it('asks to sign in again over the scene when the session expires, keeping the game', async () => {
    const { session, expire, restart } = await signedIn();
    expire();
    expect(session.state.expired).toBe(true);
    expect(session.state.phase).toBe('signed-in');
    await session.signIn({ email: ada.email, password: 'secret' });
    expect(session.state.expired).toBe(false);
    expect(restart).not.toHaveBeenCalled();
  });

  it('restarts when another captain signs in after expiry', async () => {
    const { session, expire, restart } = await signedIn({ login: vi.fn(async () => ok(bea)) });
    expire();
    await session.signIn({ email: bea.email, password: 'secret' });
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('ignores 401 events before sign-in', async () => {
    const { session, expire } = setup();
    await session.boot();
    expire();
    expect(session.state.expired).toBe(false);
  });

  it('checks the session at most once a minute', async () => {
    const { session, api, advance } = await signedIn();
    expect(api.session).toHaveBeenCalledTimes(1);
    await session.checkSession();
    expect(api.session).toHaveBeenCalledTimes(1);
    advance(SESSION_CHECK_MIN_MS);
    await session.checkSession();
    expect(api.session).toHaveBeenCalledTimes(2);
    expect(session.state.expired).toBe(false);
  });

  it('asks to sign in again when the check finds the session gone', async () => {
    const answers: ApiResult<SessionAnswer>[] = [as(ada), as(null)];
    const { session, advance } = await signedIn({ session: vi.fn(async () => answers.shift() ?? as(null)) });
    advance(SESSION_CHECK_MIN_MS);
    await session.checkSession();
    expect(session.state.expired).toBe(true);
    expect(session.state.phase).toBe('signed-in');
  });

  it('keeps playing when a session check cannot reach the server', async () => {
    const answers: ApiResult<SessionAnswer>[] = [as(ada), down];
    const { session, advance } = await signedIn({ session: vi.fn(async () => answers.shift() ?? down) });
    advance(SESSION_CHECK_MIN_MS);
    await session.checkSession();
    expect(session.state.expired).toBe(false);
  });
});

describe('describeFailure', () => {
  it.each([
    ['invalid_credentials', 401, /do not match/],
    ['email_not_verified', 403, /Confirm your email/],
    ['account_suspended', 403, /suspended/],
    ['too_many_attempts', 429, /Wait a minute/],
    ['display_name_taken', 409, /already sails/],
    ['invalid_input', 422, /highlighted/],
    ['rate_limited', 429, /Try again later/],
    ['server_error', 500, /server had a problem/],
  ])('%s', (code, status, text) => {
    const result = httpError(status, code);
    if (result.ok) throw new Error('unreachable');
    expect(describeFailure(result.error).message).toMatch(text);
  });

  it('marks a taken captain name on its field', () => {
    const result = httpError(409, 'display_name_taken');
    if (result.ok) throw new Error('unreachable');
    expect(describeFailure(result.error).fields.displayName).toMatch(/Taken/);
  });

  it('gives the Retry-After wait', () => {
    const result = httpError(429, 'rate_limited', { retryAfterSec: 30 });
    if (result.ok) throw new Error('unreachable');
    expect(describeFailure(result.error).message).toBe('Too many requests. Try again in 30 s.');
  });
});
