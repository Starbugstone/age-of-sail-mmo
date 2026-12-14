import type { Account, ApiResult, SessionAnswer } from '@aos/game-api';

/**
 * What the online build shows after `GET /api/v1/auth/session` (docs/ocean-lab.md#online-mode).
 * That endpoint always answers 200, so any other outcome means the harbour is closed. The online
 * build never falls back to the browser-only demo.
 */
export type BootScreen =
  | { readonly screen: 'game'; readonly user: Account }
  | { readonly screen: 'front-door'; readonly guestPlay: boolean }
  | { readonly screen: 'harbour-closed' };

/** A failed check is closed, never a guest voyage: the server decides whether guests may sail. */
export function bootScreen(result: ApiResult<SessionAnswer>): BootScreen {
  if (!result.ok) return { screen: 'harbour-closed' };
  const { user, guestPlay } = result.value;
  return user ? { screen: 'game', user } : { screen: 'front-door', guestPlay };
}

const FIRST_RETRY_MS = 2000;
const MAX_RETRY_MS = 60_000;

/** Automatic retries while the harbour is closed: 2 s, 4 s, 8 s ... capped at a minute. */
export function retryDelayMs(failures: number): number {
  const n = Math.max(1, Math.floor(failures));
  return Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.min(n - 1, 16));
}
