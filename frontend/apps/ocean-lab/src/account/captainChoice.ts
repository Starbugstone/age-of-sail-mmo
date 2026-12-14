import type { ApiResult, CaptainRoster } from '@aos/game-api';
import { tabCaptain } from './captainPin';

/**
 * What a signed-in player does before the world loads (docs/captains.md#tabs): sail this tab's
 * captain (see tabCaptain), or commission a first one on the captains page, where they choose a
 * name and a home port.
 */
export type CaptainChoice =
  /** `captainId` null: the list could not be read, so requests name no captain (the server uses the default). */
  | { readonly kind: 'sail'; readonly captainId: number | null; readonly name: string }
  | { readonly kind: 'commission'; readonly url: string };

/**
 * An account without captains goes to the captains page. If the list cannot be read, the player
 * sails anyway: the server gives an account without a captain its first one at the chart spawn.
 */
export function captainChoice(
  result: ApiResult<CaptainRoster>,
  accountName: string,
  fromUrl: string | null = null,
  fromTab: string | null = null,
): CaptainChoice {
  if (!result.ok) return { kind: 'sail', captainId: null, name: accountName };
  const roster = result.value;
  if (roster.captains.length === 0) return { kind: 'commission', url: `${roster.captainsUrl}?first=1` };
  const id = tabCaptain(
    roster.captains.map((c) => c.id),
    roster.activeCaptainId,
    fromUrl,
    fromTab,
  );
  const captain = roster.captains.find((c) => c.id === id);
  return { kind: 'sail', captainId: captain?.id ?? null, name: captain?.name ?? accountName };
}
