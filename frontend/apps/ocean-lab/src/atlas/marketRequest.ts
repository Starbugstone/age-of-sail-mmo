import type { Board, Manifest, Offer, Order } from './markets';
import type { SignalOrder } from './factions';
import type { History } from './priceHistory';

const api = import.meta.env.MODE === 'demo' ? '' : '/api/v1/';
type Refit = Omit<Order, 'side'> & { side: 'refit' };

export function newCommandId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export class OrderRefused extends Error {}

async function read<T>(path: string, order?: Order | Refit | SignalOrder, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(10000);
  const response = await fetch(api + path, {
    method: order ? 'POST' : 'GET',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: order ? JSON.stringify(order) : undefined,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (response.status === 401) window.dispatchEvent(new Event('aos:unauthorized'));
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    const message = body?.error?.message ?? 'Could not reach the harbour. Try again.';
    if (response.status < 500) throw new OrderRefused(message);
    throw Error(message);
  }
  return response.json() as Promise<T>;
}

export async function requestOffers(product: string, ports: string[], signal: AbortSignal) {
  const params = new URLSearchParams({ ports: ports.join(',') });
  const { offers } = await read<{ offers: Offer[] }>(
    'markets/product/' + encodeURIComponent(product) + '?' + params.toString(),
    undefined,
    signal,
  );
  return offers;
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

export async function requestMarket(port: string, order?: Order | Refit): Promise<Board> {
  const { board } = await read<{ board: Board }>('markets/' + port, order);
  return board;
}

export function requestInventory() {
  return read<Manifest>('captain/inventory');
}

export function requestSignal(order?: SignalOrder) {
  return read<unknown>('movement/factions', order);
}
