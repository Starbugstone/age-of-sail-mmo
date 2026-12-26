/**
 * One captain per game tab (docs/captains.md#tabs). An account may sail several captains at once,
 * each in its own tab, so movement, market, market book, market note, bank, wardrobe, inventory,
 * officer, commission, story and chart pin requests name the tab's captain in a header.
 * The server checks that the captain belongs to the signed-in account; the session still decides
 * the account.
 */
export const CAPTAIN_HEADER = 'X-Maestrale-Captain';
/** The page's query parameter the captains page opens the game with (`/?captain=12`). */
export const CAPTAIN_PARAM = 'captain';
/** sessionStorage is per tab and survives a reload of that tab. */
export const CAPTAIN_PIN_KEY = 'aos.online.tabCaptain.v1';

/** API paths that act on a captain: the server reads the header there only. */
const PINNED_PATHS =
  /^\/api\/v1\/(?:(?:movement|markets|outposts)\/|outposts$|market-notes$|market-book$|bank(?:\/|$)|captain\/(?:look|log|company|calling|inventory|story\/(?:choice|finds|dress)|pins(?:\/[a-f0-9]+)?)$)/;

function parseId(value: string | null): number | null {
  if (value === null || !/^[1-9][0-9]{0,9}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

/**
 * The captain this tab should sail: the one the page was opened for, else the one this tab
 * sailed before a reload, else the account's active captain. Only ids the account owns count.
 */
export function tabCaptain(
  owned: readonly number[],
  active: number | null,
  fromUrl: string | null,
  fromTab: string | null,
): number | null {
  for (const candidate of [parseId(fromUrl), parseId(fromTab)]) {
    if (candidate !== null && owned.includes(candidate)) return candidate;
  }
  return active !== null && owned.includes(active) ? active : (owned[0] ?? null);
}

/**
 * Wraps fetch so same-origin requests for one captain carry the tab's selection. Other
 * requests, other origins and requests that already name a captain pass through unchanged.
 * A guest tab names 'guest': after a sign-in in another tab the server refuses it, or it would steer that captain.
 */
export function captainFetch(inner: typeof fetch, captainId: number | 'guest', origin: string): typeof fetch {
  return (input, init) => {
    const href = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input);
    let url: URL;
    try {
      url = new URL(href, origin);
    } catch {
      return inner(input, init);
    }
    if (url.origin !== origin || !PINNED_PATHS.test(url.pathname)) return inner(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has(CAPTAIN_HEADER)) headers.set(CAPTAIN_HEADER, String(captainId));
    return inner(input, { ...init, headers });
  };
}
