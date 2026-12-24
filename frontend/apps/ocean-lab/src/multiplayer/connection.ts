/**
 * What the connection badge says for each SyncClient state. Text first: the colour only repeats it.
 */
import type { SyncState } from '@aos/net-sync';

export type BadgeTone = 'live' | 'pending' | 'warning' | 'off';

export interface ConnectionBadge {
  readonly text: string;
  readonly tone: BadgeTone;
  /** Longer explanation for the title and the screen reader. */
  readonly detail: string;
}

export function connectionBadge(
  state: SyncState,
  lastError: string | null = null,
  code: string | null = null,
): ConnectionBadge {
  switch (state) {
    case 'idle':
    case 'joining':
      return { text: 'Joining…', tone: 'pending', detail: 'Joining the shared sea.' };
    case 'catching_up':
      return { text: 'Catching up…', tone: 'pending', detail: 'Updating the voyage while you were away.' };
    case 'live':
      return { text: 'Live', tone: 'live', detail: 'Sailing on the shared sea.' };
    case 'reconnecting':
      if (code === 'guest_capacity')
        return {
          text: 'The sea is full',
          tone: 'warning',
          detail: 'Too many guests are at sea. The game keeps trying to bring you back to your ship.',
        };
      return {
        text: 'Reconnecting…',
        tone: 'warning',
        detail: 'Lost touch with the server. Confirmed voyages continue while reconnecting.',
      };
    case 'superseded':
      return {
        text: 'Controlled in another tab',
        tone: 'off',
        detail: 'Another tab took the helm of this ship. Reload this tab to take it back.',
      };
    case 'signed_out':
      return { text: 'Signed out', tone: 'off', detail: 'Sign in to sail on the shared sea.' };
    case 'stopped':
      return { text: 'Offline', tone: 'off', detail: lastError ?? 'Left the shared sea.' };
  }
}

/** The owner's simulator follows its server plan only while the session holds the helm. */
export function reconcilesOwner(state: SyncState): boolean {
  return state === 'live' || state === 'reconnecting';
}
