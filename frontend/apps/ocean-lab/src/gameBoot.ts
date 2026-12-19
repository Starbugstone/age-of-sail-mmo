import type { Session } from './account/session';

/** Entry to an isolated scene can never request a captain's voyage or a guest berth. */
export function practiceKind(search: string) {
  const kind = new URLSearchParams(search).get('practice');
  return kind === 'guns' || kind === 'kraken' || kind === 'sighting' ? kind : null;
}

/**
 * Who is sailing in the online build: a signed-in captain, or a guest whose voyage lives in this page
 * only. Code that joins shared services (the multiplayer sea) reads this rather than the session.
 * A guest's `label` ("Guest 4821") is the server's guest identity (POST /api/v1/auth/guest): with it
 * the guest sails the shared sea, shown to others with a GUEST tag; null when the server could not
 * start one (guest play just closed, the guest cap, no answer) and the guest sails solo.
 */
export type PlayerIdentity =
  | {
      readonly kind: 'captain';
      readonly userId: number;
      /** The captain this tab sails (docs/captains.md#tabs); null when the list could not be read. */
      readonly captainId: number | null;
      readonly displayName: string;
    }
  | { readonly kind: 'guest'; readonly label: string | null };

/** The online player as the game's HUD shows them (online build only). */
export interface OnlineAccount {
  readonly session: Session;
  readonly identity: PlayerIdentity;
}

/** What the online build hands the world once the front door has let the player through. */
export interface OnlineWorld {
  readonly account: OnlineAccount;
}

export type StartWorld = (online: OnlineWorld | null) => void;

export interface OnlineEntry {
  readonly startOnline: (start: StartWorld) => unknown;
}

/**
 * Starts the demo at once, or hands the online build to its front door. `loadOnline` is null in
 * the demo build (main.ts passes `ONLINE ? () => import(...) : null`), so no API code ships there.
 */
export async function bootGame(start: StartWorld, loadOnline: (() => Promise<OnlineEntry>) | null): Promise<void> {
  if (!loadOnline) {
    start(null);
    return;
  }
  const { startOnline } = await loadOnline();
  startOnline(start);
}
