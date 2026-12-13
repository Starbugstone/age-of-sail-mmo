import type { Session } from './account/session';

export type StartWorld = (account: Session | null) => void;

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
