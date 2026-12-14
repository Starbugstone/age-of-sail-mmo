import { reactive, readonly } from 'vue';
import type { Account, ApiResult, Credentials, GameApi, Registration } from '@aos/game-api';
import { bootScreen, retryDelayMs } from './bootDecision';
import { describeFailure, type Feedback } from './messages';

/**
 * connecting: asking the server for the session. closed: the server cannot serve the game
 * (retrying with backoff). signed-out: the front door. signed-in: the game. guest: a guest voyage
 * on demo rules in this page only, offered when the server's `guestPlay` is true.
 */
export type SessionPhase = 'connecting' | 'closed' | 'signed-out' | 'signed-in' | 'guest';
export type DoorView = 'sign-in' | 'register' | 'forgot' | 'resend' | 'inbox';

/** `?door=register` or `?door=sign-in` (the guest banner's links) opens that front-door view, once. */
export const DOOR_PARAM = 'door';

export interface SessionState {
  phase: SessionPhase;
  user: Account | null;
  /** The session ended while signed in: ask again over the running scene. */
  expired: boolean;
  busy: boolean;
  view: DoorView;
  /** Email the last form used, offered again on the next view. */
  email: string;
  feedback: Feedback | null;
  /** A neutral confirmation, e.g. after a reset request. */
  notice: string;
  /** Seconds until the next automatic try while closed. */
  retryInSec: number;
  /** The admin's switch from the last session answer; false unless the server said true. */
  guestPlay: boolean;
}

export interface SessionDeps {
  readonly api: GameApi;
  /** A fresh start for another captain (or none): the page reloads into the front door. */
  readonly restart: () => void;
  readonly now: () => number;
  /** Runs `task` after `ms`; returns the cancel function. */
  readonly schedule: (task: () => void, ms: number) => () => void;
  /** The front-door view to open first, e.g. Register after leaving a guest voyage. */
  readonly initialView?: DoorView;
}

/** Check the session again when the tab returns, at most this often. */
export const SESSION_CHECK_MIN_MS = 60_000;

export type Session = ReturnType<typeof createSession>;

export function createSession(deps: SessionDeps) {
  const state = reactive<SessionState>({
    phase: 'connecting',
    user: null,
    expired: false,
    busy: false,
    view: deps.initialView ?? 'sign-in',
    email: '',
    feedback: null,
    notice: '',
    retryInSec: 0,
    guestPlay: false,
  });
  let lastCheckMs = -Infinity;
  let failures = 0;
  let cancelRetry: (() => void) | null = null;

  deps.api.onSessionExpired(() => {
    if (state.phase === 'signed-in') state.expired = true;
  });

  const show = (view: DoorView): void => {
    state.view = view;
    state.feedback = null;
    state.notice = '';
  };

  const enter = (user: Account): void => {
    state.user = user;
    state.expired = false;
    state.phase = 'signed-in';
    lastCheckMs = deps.now();
  };

  async function boot(): Promise<void> {
    if (state.busy) return;
    cancelRetry?.();
    cancelRetry = null;
    state.phase = 'connecting';
    state.busy = true;
    let next;
    try {
      next = bootScreen(await deps.api.session());
    } finally {
      state.busy = false;
    }
    if (next.screen === 'game') {
      failures = 0;
      enter(next.user);
    } else if (next.screen === 'front-door') {
      failures = 0;
      state.guestPlay = next.guestPlay;
      state.phase = 'signed-out';
    } else {
      failures += 1;
      const delay = retryDelayMs(failures);
      state.retryInSec = Math.round(delay / 1000);
      state.phase = 'closed';
      cancelRetry = deps.schedule(() => void boot(), delay);
    }
  }

  async function attempt<T>(email: string, request: () => Promise<ApiResult<T>>): Promise<T | undefined> {
    if (state.busy) return undefined;
    state.busy = true;
    state.email = email.trim();
    state.feedback = null;
    state.notice = '';
    try {
      const result = await request();
      if (result.ok) return result.value;
      state.feedback = describeFailure(result.error);
      return undefined;
    } finally {
      state.busy = false;
    }
  }

  async function signIn(credentials: Credentials): Promise<void> {
    const user = await attempt(credentials.email, () =>
      deps.api.login({ email: credentials.email.trim(), password: credentials.password }),
    );
    if (!user) return;
    if (state.expired && state.user && state.user.id !== user.id) {
      deps.restart();
      return;
    }
    enter(user);
  }

  async function register(registration: Registration): Promise<void> {
    const done = await attempt(registration.email, () =>
      deps.api.register({
        email: registration.email.trim(),
        displayName: registration.displayName.trim(),
        password: registration.password,
      }),
    );
    if (done === null) show('inbox');
  }

  async function resendVerification(email: string): Promise<void> {
    const done = await attempt(email, () => deps.api.resendVerification(email.trim()));
    if (done === null)
      state.notice = 'If that address has an unconfirmed account, a new confirmation email is on its way.';
  }

  async function requestPasswordReset(email: string): Promise<void> {
    const done = await attempt(email, () => deps.api.requestPasswordReset(email.trim()));
    if (done === null) state.notice = 'If that address has an account, a link to choose a new password is on its way.';
  }

  async function signOut(): Promise<void> {
    if (state.busy) return;
    state.busy = true;
    state.feedback = null;
    try {
      const result = await deps.api.logout();
      if (result.ok || (result.error.kind === 'http' && result.error.status === 401)) {
        state.user = null;
        state.phase = 'signed-out';
        deps.restart();
        return;
      }
      state.feedback = describeFailure(result.error);
    } finally {
      state.busy = false;
    }
  }

  /** A request outside `@aos/game-api` (the quay market) got 401: ask to sign in again over the scene. */
  function markExpired(): void {
    if (state.phase === 'signed-in') state.expired = true;
  }

  /** Leaves the front door for a guest voyage, when the server allows them. Nothing is sent or stored. */
  function sailAsGuest(): void {
    if (state.phase !== 'signed-out' || !state.guestPlay || state.busy) return;
    state.feedback = null;
    state.phase = 'guest';
  }

  /** A bounded check when the tab comes back or on a slow timer: catches an ended session early. */
  async function checkSession(): Promise<void> {
    if (state.phase !== 'signed-in' || state.expired || state.busy) return;
    const at = deps.now();
    if (at - lastCheckMs < SESSION_CHECK_MIN_MS) return;
    lastCheckMs = at;
    const result = await deps.api.session();
    if (!result.ok || state.phase !== 'signed-in' || state.expired) return;
    const user = result.value.user;
    if (user === null) state.expired = true;
    else if (state.user && user.id !== state.user.id) deps.restart();
    else state.user = user;
  }

  return {
    state: readonly(state),
    boot,
    retry: boot,
    show,
    signIn,
    register,
    resendVerification,
    requestPasswordReset,
    signOut,
    sailAsGuest,
    markExpired,
    checkSession,
  };
}
