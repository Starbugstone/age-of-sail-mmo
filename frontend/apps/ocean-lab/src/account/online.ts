import { createApp, watch } from 'vue';
import { createGameApi } from '@aos/game-api';
import type { StartWorld } from '../gameBoot';
import AccountGate from './AccountGate.vue';
import { createSession, type Session } from './session';

/** A slow background check while signed in; returning to the tab checks sooner (throttled). */
export const SESSION_POLL_MS = 5 * 60_000;

function watchSession(session: Session, page: Window): void {
  const check = (): void => void session.checkSession();
  page.document.addEventListener('visibilitychange', () => {
    if (page.document.visibilityState === 'visible') check();
  });
  page.setInterval(check, SESSION_POLL_MS);
}

/** Online build entry (loaded with import() so the demo bundle has none of it). */
export function startOnline(start: StartWorld, page: Window = window): Session {
  const session = createSession({
    api: createGameApi({ pageUrl: page.location.href }),
    restart: () => page.location.reload(),
    now: () => page.performance.now(),
    schedule: (task, ms) => {
      const id = page.setTimeout(task, ms);
      return () => page.clearTimeout(id);
    },
  });
  const host = page.document.createElement('div');
  host.id = 'account';
  page.document.body.append(host);
  createApp(AccountGate, { session }).mount(host);
  watch(
    () => session.state.phase,
    (phase) => {
      if (phase === 'signed-in') start(session);
    },
    { immediate: true },
  );
  watchSession(session, page);
  void session.boot();
  return session;
}
