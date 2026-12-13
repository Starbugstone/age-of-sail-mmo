import { createApp, reactive, watch } from 'vue';
import { createGameApi } from '@aos/game-api';
import type { StartWorld } from '../gameBoot';
import type { CaptainLook } from '../port/appearance';
import AccountGate from './AccountGate.vue';
import { createCaptainBoot } from './captainBoot';
import { guestTradeFactory } from './guestTrade';
import { forgetCaptains, type CacheStorage, type CaptainCache } from './captainCache';
import { onlineTradeFactory } from './onlineTrade';
import type { ServerTradeAuthority, SyncStatus } from './serverAuthority';
import { DOOR_PARAM, createSession, type DoorView, type Session } from './session';

/** Injected by vite.config.ts: the rules version the server compares with X-Rules-Version. */
declare const __AOS_RULES_VERSION__: string | undefined;

/** A slow background check while signed in; returning to the tab checks sooner (throttled). */
export const SESSION_POLL_MS = 5 * 60_000;
/** A tab hidden longer than this asks the server for the captain again when it returns. */
export const STALE_AFTER_HIDDEN_MS = 60_000;

function browserStorage(page: Window): CacheStorage | null {
  try {
    return page.localStorage;
  } catch {
    return null;
  }
}

function watchSession(session: Session, page: Window, revalidate: () => void): void {
  const check = (): void => void session.checkSession();
  let hiddenAt = Infinity;
  page.document.addEventListener('visibilitychange', () => {
    if (page.document.visibilityState === 'hidden') {
      hiddenAt = page.performance.now();
      return;
    }
    check();
    if (page.performance.now() - hiddenAt > STALE_AFTER_HIDDEN_MS) revalidate();
    hiddenAt = Infinity;
  });
  page.setInterval(check, SESSION_POLL_MS);
}

function takeDoorView(page: Window): DoorView | undefined {
  const url = new URL(page.location.href);
  const view = url.searchParams.get(DOOR_PARAM);
  if (view === null) return undefined;
  url.searchParams.delete(DOOR_PARAM);
  page.history.replaceState(page.history.state, '', url);
  return view === 'register' || view === 'sign-in' ? view : undefined;
}

/** Online build entry (loaded with import() so the demo bundle has none of it). */
export function startOnline(start: StartWorld, page: Window = window): Session {
  const storage = browserStorage(page);
  const initialView = takeDoorView(page);
  const rulesVersion = typeof __AOS_RULES_VERSION__ === 'string' ? __AOS_RULES_VERSION__ : null;
  const api = createGameApi({ pageUrl: page.location.href, rulesVersion: rulesVersion ?? undefined });
  const schedule = (task: () => void, ms: number) => {
    const id = page.setTimeout(task, ms);
    return () => page.clearTimeout(id);
  };
  const sync = reactive<{ status: SyncStatus }>({ status: 'syncing' });
  let authority: () => ServerTradeAuthority<CaptainLook> | null = () => null;
  let cache: CaptainCache | null = null;

  const session = createSession({
    api,
    // Sign-out or another account: no captain of the previous one stays in this browser.
    restart: () => {
      cache?.close();
      forgetCaptains(storage, null);
      page.location.reload();
    },
    now: () => page.performance.now(),
    schedule,
    initialView,
  });
  const boot = createCaptainBoot({
    api,
    storage,
    rulesVersion,
    schedule,
    onReady(ready) {
      cache = ready.cache;
      const trade = onlineTradeFactory({
        api,
        ...ready,
        onStatus: (status) => {
          sync.status = status;
        },
        onDiverged: () => page.location.reload(),
      });
      authority = trade.authority;
      const user = session.state.user;
      if (!user) return;
      const identity = { kind: 'captain', userId: user.id, displayName: user.displayName } as const;
      start({ account: { session, sync, identity }, createTrade: trade.factory });
    },
  });

  const host = page.document.createElement('div');
  host.id = 'account';
  // Before the HUD: the guest warning (no z-index) stays under opened HUD panels; the door and
  // dialogs set their own z-index and cover everything.
  const hud = page.document.getElementById('hud');
  if (hud) hud.before(host);
  else page.document.body.append(host);
  createApp(AccountGate, { session, boot, sync }).mount(host);
  watch(
    () => session.state.phase,
    (phase) => {
      if (phase === 'signed-in' && session.state.user) boot.enter(session.state.user);
      // A guest voyage: demo rules in memory, no captain fetched, nothing stored or sent.
      if (phase === 'guest')
        start({ account: { session, sync, identity: { kind: 'guest' } }, createTrade: guestTradeFactory });
    },
    { immediate: true },
  );
  // Signed in again over the running scene: fetch the captain before any command goes out.
  watch(
    () => session.state.expired,
    (expired, was) => {
      if (expired || !was) return;
      const trade = authority();
      if (trade) void trade.resume();
      else void boot.retry();
    },
  );
  watchSession(session, page, () => void authority()?.revalidate());
  void session.boot();
  return session;
}
