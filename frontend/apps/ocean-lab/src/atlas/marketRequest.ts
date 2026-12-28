import { newId, type DuelOrder, type KrakenOrder } from '@aos/net-sync';
import { apiRequest } from '../apiRequest';
import type { Board, Manifest, Offer, Order, Receipt } from './markets';
import { passNews } from './captainLog/serverLog';
import type { CallingOrder } from './calling/soloOrders';
import type { CompanyOrder } from './company/soloCompany';
import type { SignalOrder } from './factions';
import type { ProvisionOrder } from './outpostStores';
import type { RepairOrder } from './repairs';
import type { History } from './priceHistory';
import type { Dress } from './story/dress';
import { parseLeads, type LeadBook } from './tradeLeads';

/** A shipyard order: a fixed price, so an exact total rather than a limit. */
type Refit = Omit<Order, 'side' | 'maxTotal' | 'minTotal'> & { side: 'refit'; total: number };

export { newId as newCommandId };

/** A refusal's code and, for `price_changed`, the new quote or what the quay can still fill (docs/api.md#markets). */
export type Refusal = {
  code?: string;
  message: string;
  units?: number;
  total?: number;
  maxTotal?: number;
  minTotal?: number;
  available?: number;
};
/**
 * The server is too busy to answer now (429, 408): the request may be sent again as it is, and a
 * market order keeps its command id, since an earlier attempt may have filled.
 */
export class HarbourBusy extends Error {}
/** Another account signed in from another tab, or the captain is gone. This page cannot get the captain back. */
export const captainLost = 'This tab can no longer act for its captain. Reload the game.';
/**
 * The server did not take this tab for the captain of an order: the session ended (401) or belongs to
 * another account (`captain_unknown`). It says so before it looks for an earlier receipt, so an attempt
 * whose reply was lost may have filled. The order keeps its command id for the next try by hand.
 */
export class SignInNeeded extends Error {
  constructor(
    message: string,
    readonly code: 'unauthenticated' | 'captain_unknown',
  ) {
    super(message);
  }
}
/** The server answered and refused: sending the same request again would be refused again. */
export class OrderRefused extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.message);
  }
  get code() {
    return this.refusal.code;
  }
}
/**
 * The ship as the game has her now. While a berth kept across a new lease is renewed, `moored` tells whether
 * she is docked in the end, and `waited` whether an order waits for that.
 */
export const helm: { epoch?: number; moored?: Promise<boolean>; waited?: boolean } = {};
/**
 * Refusals of an epoch that has ended. The server looks for the receipt first, so the order was not made.
 * The Kraken and the duel check the epoch first, but they drop a waiting order together with its epoch.
 */
const oldHelm = new Set(['superseded', 'helm_required']);
const neverMade =
  'This order did not reach the server before your ship came back. It was not made. You can give it again.';

/** For an order that did not go out now. An earlier try of it may have filled, which the page cannot know. */
export const unconfirmed = 'Your last order was not confirmed. Check your purse and hold.';
/** Waits while a berth is renewed. False if the mooring ended, so that no order may go out. */
export async function berthKept() {
  if (!helm.moored) return true;
  helm.waited = true;
  return helm.moored;
}

/** Whether a refusal, of any request, says that this tab has lost its captain. */
export const losesCaptain = (e: unknown) => e instanceof Error && 'code' in e && e.code === 'captain_unknown';

/**
 * Told of every request made here, then of its reply (nothing when it failed), so the purse on the
 * HUD follows the replies the game asks for anyway (usePurse.ts).
 */
export type ReplyWatch = (path: string, order: boolean, again?: boolean) => (reply?: unknown) => void;
let replies: ReplyWatch | undefined;
export function watchReplies(next: ReplyWatch | undefined) {
  replies = next;
}
/** For an order sent by another module whose reply moves the purse or the hold. */
export const watched: ReplyWatch = (path, order, again) => replies?.(path, order, again) ?? (() => undefined);

export type NoteOrder = { commandId: string; epoch: number } & (
  { recipient: string; port: string; priceMinor: number } | { seller: number; offerId: string }
);
type Outgoing =
  | Order
  | Refit
  | RepairOrder
  | ProvisionOrder
  | SignalOrder
  | KrakenOrder
  | DuelOrder
  | NoteOrder
  | { commandId: string; epoch: number; action: 'pay' | 'refuse'; targetId: number; issuedMs: number }
  | ({ commandId: string; epoch: number } & (CompanyOrder | CallingOrder))
  | { commandId: string; epoch: number; amountMinor: number }
  | { commandId: string; epoch: number; encounter: string; choice: string }
  | { epoch: number; sight: string }
  | { dress: Dress };

export async function read<T>(
  path: string,
  order?: Outgoing,
  signal?: AbortSignal,
  fetchImpl?: typeof fetch,
  again = false,
) {
  const settled = watched(path, !!order, again);
  const reply = await send<T>(path, order, signal, fetchImpl).catch((e: unknown) => {
    settled();
    throw e;
  });
  settled(reply);
  if (order) passNews(reply);
  return reply;
}
/** An order from before a reload or a lost answer: what its receipt says of the purse may be old by now. */
export const readAgain = <T>(path: string, order: Outgoing) => read<T>(path, order, undefined, undefined, true);
async function send<T>(path: string, order?: Outgoing, signal?: AbortSignal, fetchImpl?: typeof fetch): Promise<T> {
  if (order && helm.moored && !(await berthKept())) throw Error('The mooring ended. ' + unconfirmed);
  const { status, ok, body } = await apiRequest(path, {
    method: order ? 'POST' : 'GET',
    body: order,
    signal,
    fetch: fetchImpl,
  });
  if (!ok) {
    const error = (body as { error?: Partial<Refusal> } | null)?.error;
    const lost = error?.code === 'captain_unknown';
    const ended =
      order && 'epoch' in order && helm.epoch && order.epoch !== helm.epoch && oldHelm.has(error?.code ?? '');
    const said = error?.message ?? 'Could not reach the harbour. Try again.';
    const message = lost ? captainLost : ended ? neverMade : said;
    if (status === 429 || status === 408) throw new HarbourBusy(message);
    if (order && status === 401)
      throw new SignInNeeded('Your session has ended. Sign in again, then repeat the same order.', 'unauthenticated');
    if (order && lost) throw new SignInNeeded(message, 'captain_unknown');
    if (status < 500) throw new OrderRefused({ ...error, message });
    throw Error(message);
  }
  if (body === null) throw Error('Could not reach the harbour. Try again.');
  return body as T;
}

function isOffer(value: unknown): value is Offer {
  const band = (v: unknown) => v === 'scarce' || v === 'low' || v === 'plenty';
  return (
    typeof value === 'object' &&
    value !== null &&
    'port' in value &&
    typeof value.port === 'string' &&
    'buy' in value &&
    Number.isSafeInteger(value.buy) &&
    'sell' in value &&
    Number.isSafeInteger(value.sell) &&
    'stockBand' in value &&
    band(value.stockBand) &&
    'roomBand' in value &&
    band(value.roomBand)
  );
}

export async function requestOffers(
  product: string,
  ports: string[] | 'survey',
  signal: AbortSignal,
): Promise<Offer[]> {
  const suffix = ports === 'survey' ? '/survey' : '?' + new URLSearchParams({ ports: ports.join(',') }).toString();
  const body = await read<unknown>('markets/product/' + encodeURIComponent(product) + suffix, undefined, signal);
  if (
    !body ||
    typeof body !== 'object' ||
    !('offers' in body) ||
    !Array.isArray(body.offers) ||
    !body.offers.every(isOffer)
  )
    throw Error('Prices unavailable.');
  return body.offers;
}

/** Price history of one good at one port, or its map average when no port is given. */
export async function requestHistory(product: string, port: string | null, signal: AbortSignal) {
  const query = port ? '?' + new URLSearchParams({ port }).toString() : '';
  const { history } = await read<{ history: History }>(
    'markets/history/' + encodeURIComponent(product) + query,
    undefined,
    signal,
  );
  return history;
}

/** The board and, after a market order, the receipt with what it actually cost or earned. */
export function requestTrade(port: string, order?: Order | Refit | RepairOrder) {
  return read<{ board: Board; receipt?: Receipt | null }>('markets/' + port, order);
}

export async function requestMarket(port: string, order?: Order | Refit): Promise<Board> {
  return (await requestTrade(port, order)).board;
}

/**
 * The best buyers for each good listed at `port` and each stack aboard (docs/api.md#trade-leads).
 * Throws when the server is unreachable or answers something that is not a lead book.
 */
export async function requestLeads(port: string, fetchImpl?: typeof fetch): Promise<LeadBook> {
  const body = await read<unknown>('markets/' + encodeURIComponent(port) + '/leads', undefined, undefined, fetchImpl);
  const book = parseLeads(body);
  if (!book) throw Error('Trade leads unavailable.');
  return book;
}

export function requestInventory() {
  return read<Manifest>('captain/inventory');
}

export function requestSignal(order?: SignalOrder) {
  return read<unknown>('movement/factions', order);
}
