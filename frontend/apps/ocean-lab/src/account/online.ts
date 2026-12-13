import { createApp, watch } from 'vue';
import { createGameApi } from '@aos/game-api';
import type { OnlineWorld, StartWorld } from '../gameBoot';
import AccountGate from './AccountGate.vue';
import { forgetCaptains, type CacheStorage } from './captainCache';
import { DOOR_PARAM, createSession, type DoorView, type Session } from './session';

/** A slow background check while signed in; returning to the tab checks sooner (throttled). */
export const SESSION_POLL_MS = 5 * 60_000;
/** A request outside `@aos/game-api` (the quay market) that got 401 dispatches this on `window`. */
export const UNAUTHORIZED_EVENT = 'aos:unauthorized';

function browserStorage(page: Window): CacheStorage | null {
  try {
    return page.localStorage;
  } catch {
    return null;
  }
}

function watchSession(session: Session, page: Window): void {
  const check = (): void => void session.checkSession();
  page.document.addEventListener('visibilitychange', () => {
    if (page.document.visibilityState === 'visible') check();
  });
  page.setInterval(check, SESSION_POLL_MS);
  page.addEventListener(UNAUTHORIZED_EVENT, () => session.markExpired());
}

function takeDoorView(page: Window): DoorView | undefined {
  const url = new URL(page.location.href);
  const view = url.searchParams.get(DOOR_PARAM);
  if (view === null) return undefined;
  url.searchParams.delete(DOOR_PARAM);
  page.history.replaceState(page.history.state, '', url);
  return view === 'register' || view === 'sign-in' ? view : undefined;
}

/**
 * Online build entry (loaded with import() so the demo bundle has none of it). The front door runs
 * before the world loads; a signed-in captain sails the shared sea, a guest sails solo in this page.
 */
export function startOnline(start: StartWorld, page: Window = window): Session {
  const storage = browserStorage(page);
  const initialView = takeDoorView(page);
  const api = createGameApi({ pageUrl: page.location.href });
  const schedule = (task: () => void, ms: number) => {
    const id = page.setTimeout(task, ms);
    return () => page.clearTimeout(id);
  };

  const session = createSession({
    api,
    // Sign-out or another account: nothing of the previous captain stays in this browser.
    restart: () => {
      forgetCaptains(storage, null);
      page.location.reload();
    },
    now: () => page.performance.now(),
    schedule,
    initialView,
  });

  // Before the HUD: the account layer's own z-indexes decide what covers the game.
  const host = page.document.createElement('div');
  host.id = 'account';
  const hud = page.document.getElementById('hud');
  if (hud) hud.before(host);
  else page.document.body.append(host);
  createApp(AccountGate, { session }).mount(host);

  const world = (identity: OnlineWorld['account']['identity']): OnlineWorld => ({ account: { session, identity } });
  watch(
    () => session.state.phase,
    (phase) => {
      const user = session.state.user;
      if (phase === 'signed-in' && user) {
        // The Mediterranean game caches no captain: clear any the island lab's online client left behind.
        forgetCaptains(storage, null);
        start(world({ kind: 'captain', userId: user.id, displayName: user.displayName }));
      }
      // A guest voyage: solo rules in this page only, nothing stored or sent.
      if (phase === 'guest') start(world({ kind: 'guest' }));
    },
    { immediate: true },
  );
  watchSession(session, page);
  void session.boot();
  return session;
}
