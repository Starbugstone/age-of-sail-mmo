import { createApp, watch } from 'vue';
import { createGameApi } from '@aos/game-api';
import { practiceKind, type OnlineWorld, type StartWorld } from '../gameBoot';
import AccountGate from './AccountGate.vue';
import { captainChoice } from './captainChoice';
import { CAPTAIN_PARAM, CAPTAIN_PIN_KEY, captainFetch } from './captainPin';
import { forgetCaptains, type CacheStorage } from './forgetCaptains';
import { startGuestVoyage } from './guestSea';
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

/**
 * A guest voyage asks the server for a guest identity, so the ship sails the shared sea with a
 * GUEST tag (docs/movement-sync.md#guests). Refused (guest play just closed, the guest cap, no
 * answer), the voyage sails solo: the label is null.
 */
async function guestLabel(page: Window): Promise<string | null> {
  const started = await startGuestVoyage(page.fetch.bind(page));
  if (started.ok) return started.guest.label;
  console.warn(`[guest] sailing solo: ${started.code} ${started.message}`);
  return null;
}

/** Reads and removes a query parameter, so a reload or a shared link does not repeat it. */
function takeParam(page: Window, name: string): string | null {
  const url = new URL(page.location.href);
  const value = url.searchParams.get(name);
  if (value === null) return null;
  url.searchParams.delete(name);
  page.history.replaceState(page.history.state, '', url);
  return value;
}

/** This tab's captain across reloads (sessionStorage is per tab); storage errors are ignored. */
function tabPin(page: Window): { get(): string | null; set(value: string): void } {
  return {
    get() {
      try {
        return page.sessionStorage.getItem(CAPTAIN_PIN_KEY);
      } catch {
        return null;
      }
    },
    set(value) {
      try {
        page.sessionStorage.setItem(CAPTAIN_PIN_KEY, value);
      } catch {
        // Without storage a reload sails the account's active captain.
      }
    },
  };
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
 * before the world loads; a signed-in captain sails the shared sea, and so does a guest the server admits
 * (its market and purse stay in this page).
 */
export function startOnline(start: StartWorld, page: Window = window): Session {
  const practice = practiceKind(page.location.search);
  const storage = browserStorage(page);
  const initialView = takeDoorView(page);
  const urlCaptain = takeParam(page, CAPTAIN_PARAM);
  const tabStorage = tabPin(page);
  const api = createGameApi({ pageUrl: page.location.href });
  const schedule = (task: () => void, ms: number) => {
    const id = page.setTimeout(task, ms);
    return () => page.clearTimeout(id);
  };

  const session = createSession({
    api,
    // Sign-out or another account: nothing of the previous captain stays in this browser.
    restart: () => {
      forgetCaptains(storage);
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
  if (hud) {
    // The front door takes over from the splash screen.
    hud.replaceChildren();
    hud.before(host);
  } else page.document.body.append(host);
  createApp(AccountGate, { session }).mount(host);

  const world = (identity: OnlineWorld['account']['identity']): OnlineWorld => ({ account: { session, identity } });
  watch(
    () => session.state.phase,
    (phase) => {
      const user = session.state.user;
      // Respect the same front door as a voyage. These local scenes need the
      // account's sound settings only, so never claim a ship or request a guest.
      if (practice) {
        if (phase === 'signed-in' && user)
          start(world({ kind: 'captain', userId: user.id, captainId: null, displayName: user.displayName }));
        if (phase === 'guest') start(world({ kind: 'guest', label: null }));
        return;
      }
      if (phase === 'signed-in' && user) {
        // The Mediterranean game caches no captain: clear any the island lab's retired online client left behind.
        forgetCaptains(storage);
        // Sail this tab's captain; an account without one first commissions a captain (name and
        // home port) on the captains page (docs/captains.md#tabs).
        void api.captains().then((result) => {
          // Without the list this tab could not name its captain, and would follow a changed default.
          if (!result.ok) return session.harbourClosed();
          const choice = captainChoice(result.value, user.displayName, urlCaptain, tabStorage.get());
          if (choice.kind === 'commission') {
            page.location.assign(choice.url);
            return;
          }
          tabStorage.set(String(choice.captainId));
          // Movement (net-sync transport) and quay-market requests read the global fetch when
          // they are made: from here on they name this tab's captain.
          page.fetch = captainFetch(page.fetch.bind(page), choice.captainId, page.location.origin);
          start(world({ kind: 'captain', userId: user.id, captainId: choice.captainId, displayName: choice.name }));
        });
      }
      // A guest voyage: solo rules in this page only, nothing stored; the ship joins the shared sea
      // when the server gives it a guest identity.
      if (phase === 'guest') {
        page.fetch = captainFetch(page.fetch.bind(page), 'guest', page.location.origin);
        void guestLabel(page).then((label) => start(world({ kind: 'guest', label })));
      }
    },
    { immediate: true },
  );
  watchSession(session, page);
  void session.boot();
  return session;
}
