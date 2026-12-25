import { reactive, readonly } from 'vue';
import type { Account, ApiResult, Credentials, GameApi, Registration, SoundSettings } from '@aos/game-api';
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
  pendingSound: SoundSettings | null;
  soundStatus: 'saved' | 'saving' | 'unsaved' | 'conflict' | 'unavailable';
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
  /** The same account is signed in after a 401. The page goes on, so the ship can too. */
  readonly signedInAgain: () => void;
  readonly now: () => number;
  /** Runs `task` after `ms`; returns the cancel function. */
  readonly schedule: (task: () => void, ms: number) => () => void;
  /** The front-door view to open first, e.g. Register after leaving a guest voyage. */
  readonly initialView?: DoorView;
}

/** Check the session again when the tab returns, at most this often. */
export const SESSION_CHECK_MIN_MS = 60_000;
/** How many refusals within that time may turn out to be about an older session. */
const MAX_TRUSTED = 3;

export type Session = ReturnType<typeof createSession>;

function sameSound(a: SoundSettings, b: SoundSettings): boolean {
  return a.muted === b.muted && a.volume === b.volume && a.ambient === b.ambient && a.effects === b.effects;
}

export function createSession(deps: SessionDeps) {
  const state = reactive<SessionState>({
    phase: 'connecting',
    user: null,
    pendingSound: null,
    soundStatus: 'saved',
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

  let generation = 0;
  let saving: Promise<void> | null = null;
  /** When a 401 last turned out to be about an older session. */
  let trusted: number[] = [];
  let asking = false;
  deps.api.onSessionExpired(() => void doubtSession());

  function resetSound(): void {
    generation++;
    saving = null;
    state.pendingSound = null;
    state.soundStatus = 'saved';
  }

  function accountChanged(): void {
    resetSound();
    state.user = null;
    state.phase = 'connecting';
    deps.restart();
  }

  const show = (view: DoorView): void => {
    state.view = view;
    state.feedback = null;
    state.notice = '';
  };

  const enter = (user: Account): void => {
    resetSound();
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
      enter(next.user);
    } else if (next.screen === 'front-door') {
      failures = 0;
      // The session may have ended between two attempts: nobody is signed in now, so nobody is asked to again.
      resetSound();
      state.user = null;
      state.expired = false;
      state.guestPlay = next.guestPlay;
      state.phase = 'signed-out';
    } else {
      harbourClosed();
    }
  }

  /** The server cannot serve the game now: say so and start again after a wait that grows. */
  function harbourClosed(): void {
    failures += 1;
    const delay = retryDelayMs(failures);
    state.retryInSec = Math.round(delay / 1000);
    state.phase = 'closed';
    cancelRetry = deps.schedule(() => void boot(), delay);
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
    const again = state.expired;
    if (again && state.user && state.user.id !== user.id) {
      accountChanged();
      return;
    }
    enter(user);
    if (again) deps.signedInAgain();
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

  async function signOut(leaveSea?: () => Promise<(() => void) | undefined>): Promise<void> {
    if (state.busy) return;
    state.busy = true;
    state.feedback = null;
    try {
      if (saving) await saving;
      if (state.phase !== 'signed-in') return;
      // Stop authenticated helm polls while we still have a session for the final leave.
      const resume = await leaveSea?.();
      const result = await deps.api.logout();
      if (result.ok || (result.error.kind === 'http' && result.error.status === 401)) {
        resetSound();
        state.user = null;
        state.phase = 'signed-out';
        deps.restart();
        return;
      }
      state.feedback = describeFailure(result.error);
      if (!state.expired) resume?.();
    } finally {
      state.busy = false;
    }
  }

  /** Ask to sign in again over the scene. */
  function markExpired(): void {
    if (state.phase !== 'signed-in' || state.expired) return;
    resetSound();
    state.expired = true;
  }

  /**
   * A request got 401. It may have left before the last sign-in, here or in another tab, which replaced the
   * session. So the server is asked once, and the dialog opens only if nobody is signed in.
   */
  async function doubtSession(): Promise<void> {
    if (state.expired) return;
    // A server that knows the captain here and refuses it elsewhere must not keep this going for ever.
    trusted = trusted.filter((at) => deps.now() - at < SESSION_CHECK_MIN_MS);
    if (trusted.length >= MAX_TRUSTED) return markExpired();
    await askSession();
  }

  async function askSession(): Promise<void> {
    if (state.phase !== 'signed-in' || asking || (state.expired && state.busy)) return;
    asking = true;
    const started = generation;
    const result = await deps.api.session().finally(() => (asking = false));
    // A sign-in that began meanwhile says who plays on, perhaps on another account.
    if (started !== generation || state.phase !== 'signed-in' || !state.user || (state.expired && state.busy)) return;
    const user = result.ok ? result.value.user : null;
    if (!user) return markExpired();
    if (user.id !== state.user.id) return accountChanged();
    trusted.push(deps.now());
    if (state.expired) enter(user);
    deps.signedInAgain();
  }

  /** Leaves the front door for a guest voyage, when the server allows them. Nothing is sent or stored. */
  function sailAsGuest(): void {
    if (state.phase !== 'signed-out' || !state.guestPlay || state.busy) return;
    state.feedback = null;
    state.phase = 'guest';
  }

  /** A bounded check when the tab comes back or on a slow timer: catches an ended session early. */
  async function checkSession(): Promise<void> {
    // The captain may have signed in again in another tab.
    if (state.expired) return askSession();
    if (state.phase !== 'signed-in' || state.busy) return;
    const at = deps.now();
    if (at - lastCheckMs < SESSION_CHECK_MIN_MS) return;
    lastCheckMs = at;
    await refreshSession(generation);
  }

  async function refreshSession(started: number): Promise<void> {
    const result = await deps.api.session();
    if (!result.ok || started !== generation || !state.user) return;
    const user = result.value.user;
    if (!user) return markExpired();
    if (user.id !== state.user.id) return accountChanged();

    const before = state.user.sound;
    const remote = user.sound;
    if (state.soundStatus === 'saving' || (before && (!remote || remote.revision <= before.revision))) {
      state.user = { ...user, sound: before };
      return;
    }
    state.user = user;
    const local = state.pendingSound;
    if (!local || !remote) return;
    // Keep only controls this tab edited. A retry must not revert other devices' levels.
    const merged = {
      muted: before && local.muted !== before.muted ? local.muted : remote.muted,
      volume: before && local.volume !== before.volume ? local.volume : remote.volume,
      ambient: before && local.ambient !== before.ambient ? local.ambient : remote.ambient,
      effects: before && local.effects !== before.effects ? local.effects : remote.effects,
    };
    state.pendingSound = sameSound(merged, remote) ? null : merged;
    state.soundStatus = state.pendingSound ? 'conflict' : 'saved';
  }

  async function saveSound(started: number): Promise<void> {
    while (state.user?.sound && state.pendingSound) {
      const { id, sound } = state.user;
      const next = { ...state.pendingSound, revision: sound.revision };
      const result = await deps.api.saveSound(id, next);
      if (started !== generation) return;
      if (!result.ok) {
        state.soundStatus = 'unsaved';
        const error = result.error;
        if (error.kind !== 'http') return;
        if (error.status === 401) return void doubtSession();
        if (error.code === 'account_changed') return accountChanged();
        if (error.code === 'sound_changed') await refreshSession(started);
        return;
      }
      state.user = { ...state.user, sound: { ...next, revision: next.revision + 1 } };
      if (sameSound(state.pendingSound, next)) state.pendingSound = null;
    }
    state.soundStatus = 'saved';
  }

  async function changeSound(next: SoundSettings): Promise<void> {
    if (state.phase !== 'signed-in' || state.expired || state.busy || !state.user) return;
    if (!state.pendingSound && state.user.sound && sameSound(state.user.sound, next)) return;
    state.pendingSound = next;
    if (!state.user.sound) {
      state.soundStatus = 'unavailable';
      return;
    }
    if (!saving) {
      const started = generation;
      state.soundStatus = 'saving';
      saving = saveSound(started).finally(() => {
        if (started === generation) saving = null;
      });
    }
    await saving;
  }

  return {
    state: readonly(state),
    boot,
    retry: boot,
    harbourClosed,
    show,
    signIn,
    register,
    resendVerification,
    requestPasswordReset,
    signOut,
    changeSound,
    sailAsGuest,
    doubtSession,
    checkSession,
  };
}
