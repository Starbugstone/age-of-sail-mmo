import type { Session } from './account/session';
import type { SyncStatus } from './account/serverAuthority';
import type { CaptainLook } from './port/appearance';
import type { TradeAuthorityFactory } from './trade';

/**
 * Who is sailing in the online build: a signed-in captain, or a guest whose voyage lives in this page
 * only. Code that joins shared services (the multiplayer sea) reads this rather than the session.
 */
export type PlayerIdentity =
  { readonly kind: 'captain'; readonly userId: number; readonly displayName: string } | { readonly kind: 'guest' };

/** The online player as the HUD shows them (online build only). */
export interface OnlineAccount {
  readonly session: Session;
  readonly sync: { readonly status: SyncStatus };
  readonly identity: PlayerIdentity;
}

/** What the online build hands the world: the server's captain, or a guest voyage on demo rules. */
export interface OnlineWorld {
  readonly account: OnlineAccount;
  readonly createTrade: TradeAuthorityFactory<CaptainLook>;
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
