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

/** Lets the answers of the fake API arrive. */
const settled = () => new Promise((done) => setTimeout(done));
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
    saveSound: vi.fn<GameApi['saveSound']>(async () => ok(null)),
    login: vi.fn<GameApi['login']>(async () => ok(ada)),
    logout: vi.fn<GameApi['logout']>(async () => ok(null)),
    register: vi.fn<GameApi['register']>(async () => ok(null)),
    resendVerification: vi.fn<GameApi['resendVerification']>(async () => ok(null)),
    requestPasswordReset: vi.fn<GameApi['requestPasswordReset']>(async () => ok(null)),
    captain: vi.fn<GameApi['captain']>(async () => down),
    createCaptain: vi.fn<GameApi['createCaptain']>(async () => down),
    setLook: vi.fn<GameApi['setLook']>(async () => down),
    setGuide: vi.fn<GameApi['setGuide']>(async () => down),
    captains: vi.fn<GameApi['captains']>(async () => down),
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
  const signedInAgain = vi.fn();
  const scheduled: { task: () => void; ms: number; cancelled: boolean }[] = [];
  let clock = 0;
  const session = createSession({
    api,
    restart,
    signedInAgain,
    now: () => clock,
    schedule: (task, ms) => {
      const entry = { task, ms, cancelled: false };
      scheduled.push(entry);
      return () => (entry.cancelled = true);
    },
  });
  return { session, api, restart, signedInAgain, expire, scheduled, advance: (ms: number) => (clock += ms) };
}

const down: ApiResult<never> = { ok: false, error: { kind: 'network' } };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { resolve, promise };
}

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

describe('a server that answers the session but not the captain list', () => {
  it('closes the harbour, waits longer each time and reads the session again', async () => {
    const { session, scheduled } = setup({ session: vi.fn(async () => as(ada)) });
    await session.boot();
    session.harbourClosed();
    expect(session.state.phase).toBe('closed');
    scheduled[0]?.task();
    await vi.waitFor(() => expect(session.state.phase).toBe('signed-in'));
    session.harbourClosed();
    expect(scheduled.map((s) => s.ms)).toEqual([2000, 4000]);
  });
  it('forgets the captain whose session ended meanwhile, so a guest voyage is not asked to sign in', async () => {
    const answers = [as(ada), as(null, true), as(null, true)];
    const { session, expire, scheduled } = setup({ session: vi.fn(async () => answers.shift() ?? down) });
    await session.boot();
    // The captain list is refused with 401, then the harbour closes.
    expire();
    session.harbourClosed();
    scheduled[0]?.task();
    await vi.waitFor(() => expect(session.state.phase).toBe('signed-out'));
    session.sailAsGuest();
    expect(session.state).toMatchObject({ phase: 'guest', expired: false, user: null });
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
    await guest.session.doubtSession();
    expect(guest.session.state.expired).toBe(false);

    const captain = setup({ session: vi.fn(async () => as(null)).mockResolvedValueOnce(as(ada)) });
    await captain.session.boot();
    await captain.session.doubtSession();
    expect(captain.session.state.expired).toBe(true);
  });

  it('opens the requested front-door view after leaving a guest voyage', () => {
    const { api } = fakeApi();
    const session = createSession({
      api,
      restart: vi.fn(),
      signedInAgain: vi.fn(),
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
    const leave = deferred<() => void>();
    const resume = vi.fn();
    const logout = session.signOut(() => leave.promise);
    await session.signOut();
    expect(api.logout).not.toHaveBeenCalled();
    leave.resolve(resume);
    await logout;
    expect(resume).not.toHaveBeenCalled();
    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(session.state.phase).toBe('signed-out');
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('stays in the game when sign-out cannot reach the server', async () => {
    const { session, restart } = await signedIn({
      logout: vi.fn(async (): Promise<ApiResult<null>> => ({ ok: false, error: { kind: 'timeout' } })),
    });
    const resume = vi.fn();
    await session.signOut(async () => resume);
    expect(resume).toHaveBeenCalledOnce();
    expect(session.state.phase).toBe('signed-in');
    expect(session.state.feedback?.code).toBe('timeout');
    expect(restart).not.toHaveBeenCalled();
  });

  /** Signed in once; every later look finds nobody signed in. */
  const once = () => vi.fn(async () => as(null)).mockResolvedValueOnce(as(ada));

  it('asks to sign in again over the scene when the session expires, keeping the game', async () => {
    const { session, expire, restart, signedInAgain } = await signedIn({ session: once() });
    expect(signedInAgain).not.toHaveBeenCalled();
    expire();
    await settled();
    expect(session.state.expired).toBe(true);
    expect(session.state.phase).toBe('signed-in');
    await session.signIn({ email: ada.email, password: 'secret' });
    expect(session.state.expired).toBe(false);
    expect(restart).not.toHaveBeenCalled();
    expect(signedInAgain).toHaveBeenCalledOnce();
  });

  it('restarts when another captain signs in after expiry', async () => {
    const { session, expire, restart, signedInAgain } = await signedIn({
      session: once(),
      login: vi.fn(async () => ok(bea)),
    });
    expire();
    await settled();
    await session.signIn({ email: bea.email, password: 'secret' });
    expect(restart).toHaveBeenCalledTimes(1);
    expect(signedInAgain).not.toHaveBeenCalled();
  });

  it('goes on when a 401 is about a session that a sign-in here or in another tab replaced', async () => {
    const { session, api, expire, signedInAgain } = await signedIn();
    expire();
    expire();
    await settled();
    expect(session.state.expired).toBe(false);
    expect(api.session, 'asked once for both').toHaveBeenCalledTimes(2);
    expect(signedInAgain, 'the ship takes her helm back').toHaveBeenCalledOnce();
  });

  it('asks to sign in when the server cannot say, or keeps refusing a session that it knows', async () => {
    const silent = await signedIn({
      session: vi.fn(async () => down as ApiResult<SessionAnswer>).mockResolvedValueOnce(as(ada)),
    });
    silent.expire();
    await settled();
    expect(silent.session.state.expired).toBe(true);

    const { session, expire, signedInAgain } = await signedIn();
    for (let refusal = 0; refusal < 4; refusal++) {
      expire();
      await settled();
    }
    expect(signedInAgain).toHaveBeenCalledTimes(3);
    expect(session.state.expired).toBe(true);
  });

  it('closes the dialog when the captain signed in again in another tab', async () => {
    let user: Account | null = ada;
    const { session, expire, signedInAgain } = await signedIn({ session: vi.fn(async () => as(user)) });
    user = null;
    expire();
    await settled();
    await session.checkSession();
    expect(session.state.expired).toBe(true);
    user = ada;
    await session.checkSession();
    expect(session.state.expired).toBe(false);
    expect(signedInAgain).toHaveBeenCalledOnce();
  });

  it('lets a sign-in on another account finish while the server still answers about the first', async () => {
    const late = deferred<ApiResult<SessionAnswer>>();
    const entered = deferred<ApiResult<Account>>();
    const { session, expire, restart, signedInAgain } = await signedIn({
      session: once().mockResolvedValueOnce(as(null)).mockReturnValueOnce(late.promise),
      login: vi.fn(() => entered.promise),
    });
    expire();
    await settled();
    const checking = session.checkSession();
    const signing = session.signIn({ email: bea.email, password: 'secret' });
    late.resolve(as(ada));
    await checking;
    expect(session.state.expired).toBe(true);
    entered.resolve(ok(bea));
    await signing;
    expect(restart).toHaveBeenCalledOnce();
    expect(signedInAgain).not.toHaveBeenCalled();
  });

  it('starts anew when a 401 comes from the sign-in of another account in another tab', async () => {
    const { expire, restart, signedInAgain } = await signedIn({
      session: vi.fn(async () => as(bea)).mockResolvedValueOnce(as(ada)),
    });
    expire();
    await settled();
    expect(restart).toHaveBeenCalledOnce();
    expect(signedInAgain).not.toHaveBeenCalled();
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

describe('account sound', () => {
  const mix = { muted: true, volume: 35, ambient: 80, effects: 0, revision: 3 };
  const user = { ...ada, sound: mix };

  it('restores the mix on login and on a fresh session without writing it back', async () => {
    const first = setup({ login: async () => ok(user) });
    await first.session.boot();
    await first.session.signIn({ email: ada.email, password: 'secret' });
    expect(first.session.state.user?.sound).toEqual(mix);
    expect(first.api.saveSound).not.toHaveBeenCalled();

    const second = setup({ session: async () => as(user) });
    await second.session.boot();
    expect(second.session.state.user?.sound).toEqual(mix);
    expect(second.api.saveSound).not.toHaveBeenCalled();
  });

  it('coalesces newer edits while saving and finishes them before signing out', async () => {
    const first = deferred<ApiResult<null>>();
    const saveSound = vi.fn<GameApi['saveSound']>(async () => ok(null)).mockReturnValueOnce(first.promise);
    const { session, api } = setup({ session: async () => as(user), saveSound });
    await session.boot();
    void session.changeSound({ ...mix, muted: false });
    void session.changeSound({ ...mix, muted: false, volume: 5 });
    void session.changeSound({ ...mix, muted: false, volume: 22 });
    expect(session.state.pendingSound?.volume).toBe(22);
    expect(saveSound).toHaveBeenCalledTimes(1);
    expect(saveSound).toHaveBeenCalledWith(ada.id, { ...mix, muted: false });
    const leaving = session.signOut();
    expect(api.logout).not.toHaveBeenCalled();
    first.resolve(ok(null));
    await leaving;
    expect(saveSound).toHaveBeenCalledTimes(2);
    expect(saveSound).toHaveBeenLastCalledWith(ada.id, { ...mix, muted: false, volume: 22, revision: 4 });
    expect(api.logout).toHaveBeenCalledOnce();
    expect(session.state.pendingSound).toBeNull();
    expect(session.state.user).toBeNull();
  });

  it('ignores a stale session poll and accepts the next newer mix from another device', async () => {
    const newer = { ...mix, volume: 92, revision: 5 };
    const delayed = deferred<ApiResult<SessionAnswer>>();
    const poll = vi
      .fn<GameApi['session']>(async () => as({ ...user, sound: newer }))
      .mockResolvedValueOnce(as(user))
      .mockReturnValueOnce(delayed.promise);
    const { session, advance } = setup({ session: poll });
    await session.boot();
    advance(SESSION_CHECK_MIN_MS);
    const checking = session.checkSession();
    await session.changeSound({ ...mix, volume: 39 });
    delayed.resolve(as(user));
    await checking;
    expect(session.state.user?.sound).toEqual({ ...mix, volume: 39, revision: 4 });
    advance(SESSION_CHECK_MIN_MS);
    await session.checkSession();
    expect(session.state.user?.sound).toEqual(newer);
  });

  it('ignores a late refusal from before reauthentication and discards queued edits', async () => {
    const old = deferred<ApiResult<null>>();
    const saveSound = vi.fn<GameApi['saveSound']>(() => old.promise);
    const fresh = { ...mix, muted: false, revision: 9 };
    const { session, expire } = setup({
      session: async () => as(user),
      login: async () => ok({ ...user, sound: fresh }),
      saveSound,
    });
    await session.boot();
    const saving = session.changeSound({ ...mix, volume: 10 });
    void session.changeSound({ ...mix, volume: 20 });
    expire();
    await session.signIn({ email: ada.email, password: 'secret' });
    old.resolve(httpError(401, 'unauthenticated'));
    await saving;
    expect(saveSound).toHaveBeenCalledOnce();
    expect(session.state.expired).toBe(false);
    expect(session.state.pendingSound).toBeNull();
    expect(session.state.user?.sound).toEqual(fresh);
  });

  it('does not retry the old mix under a changed account', async () => {
    const saveSound = vi.fn<GameApi['saveSound']>(async () => httpError(409, 'account_changed'));
    const { session, restart } = setup({ session: async () => as(user), saveSound });
    await session.boot();
    await session.changeSound({ ...mix, muted: false });
    expect(restart).toHaveBeenCalledOnce();
    expect(session.state.pendingSound).toBeNull();
    expect(saveSound).toHaveBeenCalledOnce();
  });

  it('keeps unsaved controls usable and picks up concurrent changes without silently overwriting them', async () => {
    const newer = { ...mix, effects: 99, revision: 4 };
    const poll = vi.fn<GameApi['session']>(async () => as({ ...user, sound: newer })).mockResolvedValueOnce(as(user));
    const saveSound = vi
      .fn<GameApi['saveSound']>(async () => ok(null))
      .mockResolvedValueOnce(down)
      .mockResolvedValueOnce(httpError(409, 'sound_changed'));
    const { session } = setup({ session: poll, saveSound });
    await session.boot();
    const edit = { ...mix, volume: 91 };
    await session.changeSound(edit);
    expect(session.state.soundStatus).toBe('unsaved');
    expect(session.state.pendingSound?.volume).toBe(91);
    await session.changeSound(edit);
    expect(session.state.soundStatus).toBe('conflict');
    expect(saveSound).toHaveBeenCalledTimes(2);
    expect(session.state.pendingSound).toMatchObject({ volume: 91, effects: 99 });
    await session.changeSound(session.state.pendingSound!);
    expect(saveSound).toHaveBeenLastCalledWith(user.id, { ...newer, volume: 91 });
    expect(session.state.pendingSound).toBeNull();
    expect(session.state.user?.sound).toEqual({ ...newer, volume: 91, revision: 5 });
  });

  it('never sends guest edits or uploads defaults when the server omitted sound', async () => {
    const guest = setup({ session: async () => as(null, true) });
    await guest.session.boot();
    guest.session.sailAsGuest();
    await guest.session.changeSound(mix);
    expect(guest.api.saveSound).not.toHaveBeenCalled();
    const older = setup({ session: async () => as(ada) });
    await older.session.boot();
    await older.session.changeSound(mix);
    expect(older.api.saveSound).not.toHaveBeenCalled();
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
