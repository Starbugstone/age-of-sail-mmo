import type { DuelOrder, KrakenOrder } from '@aos/net-sync';
import type { Board, Manifest, Offer, Order, Receipt } from './markets';
import { passNews } from './captainLog/serverLog';
import type { SignalOrder } from './factions';
import type { ProvisionOrder } from './outpostStores';
import type { RepairOrder } from './repairs';
import type { History } from './priceHistory';
import { parseLeads, type LeadBook } from './tradeLeads';

const api = import.meta.env.MODE === 'demo' ? '' : '/api/v1/';
/** A shipyard order: a fixed price, so an exact total rather than a limit. */
type Refit = Omit<Order, 'side' | 'maxTotal' | 'minTotal'> & { side: 'refit'; total: number };

export function newCommandId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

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
/** The server answered and refused: sending the same request again would be refused again. */
export class OrderRefused extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.message);
  }
}

/**
 * Told of every request made here, then of its reply (nothing when it failed), so the purse on the
 * HUD follows the replies the game asks for anyway (usePurse.ts).
 */
export type ReplyWatch = (path: string, order: boolean) => (reply?: unknown) => void;
let replies: ReplyWatch | undefined;
export function watchReplies(next: ReplyWatch | undefined) {
  replies = next;
}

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
  | { commandId: string; epoch: number; amountMinor: number };

export async function read<T>(path: string, order?: Outgoing, signal?: AbortSignal, fetchImpl?: typeof fetch) {
  const settled = replies?.(path, !!order);
  try {
    const reply = await send<T>(path, order, signal, fetchImpl);
    settled?.(reply);
    if (order) passNews(reply);
    return reply;
  } catch (e) {
    settled?.();
    throw e;
  }
}
async function send<T>(
  path: string,
  order?: Outgoing,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const timeout = AbortSignal.timeout(10000);
  const response = await fetchImpl(api + path, {
    method: order ? 'POST' : 'GET',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: order ? JSON.stringify(order) : undefined,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (response.status === 401) window.dispatchEvent(new Event('aos:unauthorized'));
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: Partial<Refusal> } | null;
    const message = body?.error?.message ?? 'Could not reach the harbour. Try again.';
    if (response.status === 429 || response.status === 408) throw new HarbourBusy(message);
    if (response.status < 500) throw new OrderRefused({ ...body?.error, message });
    throw Error(message);
  }
  return response.json() as Promise<T>;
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
