import type { Session } from './account/session';
import type { SyncStatus } from './account/serverAuthority';
import type { CaptainLook } from './port/appearance';
import type { TradeAuthorityFactory } from './trade';

/** The signed-in account as the HUD shows it (online build only). */
export interface OnlineAccount {
  readonly session: Session;
  readonly sync: { readonly status: SyncStatus };
}

/** What the online build hands the world once the server's captain is in hand. */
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
