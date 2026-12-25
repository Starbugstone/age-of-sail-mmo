import type { CaptainRoster } from '@aos/game-api';
import { tabCaptain } from './captainPin';

/**
 * What a signed-in player does before the world loads (docs/captains.md#tabs): sail this tab's
 * captain (see tabCaptain), or commission a first one on the captains page, where they choose a
 * name and a home port.
 */
export type CaptainChoice =
  | { readonly kind: 'sail'; readonly captainId: number; readonly name: string }
  | { readonly kind: 'commission'; readonly url: string };

/** An account without captains goes to the captains page. */
export function captainChoice(
  roster: CaptainRoster,
  accountName: string,
  fromUrl: string | null = null,
  fromTab: string | null = null,
): CaptainChoice {
  const [first] = roster.captains;
  if (!first) return { kind: 'commission', url: `${roster.captainsUrl}?first=1` };
  const id = tabCaptain(
    roster.captains.map((c) => c.id),
    roster.activeCaptainId,
    fromUrl,
    fromTab,
  );
  const captain = roster.captains.find((c) => c.id === id) ?? first;
  return { kind: 'sail', captainId: captain.id, name: captain.name ?? accountName };
}
