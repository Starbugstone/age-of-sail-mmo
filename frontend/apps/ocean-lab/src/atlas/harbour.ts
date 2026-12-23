import { distance } from './geography';
import type { Board } from './markets';
import { readLook, type CaptainLook } from '../port/appearance';
import { passNews } from './captainLog/serverLog';
import type { SoloStore } from './soloStore';
import type { Reading } from './sailing';

/**
 * Alone at sea the pilot's last metres need not hold up the dock: she drifts them at a crawl for a
 * quarter of a minute, and mooring ends the course. Online the server ends the voyage itself.
 */
const easingIn = ({ target, legs, voyage, pos }: Reading) =>
  !voyage && !!target && legs.length < 2 && distance(target, pos) < 40;

/** Why the ship cannot dock at the nearest town or, given its range, at an outpost. */
export function dockingAdvice(ship: Reading, range = ship.range, place = 'the quay') {
  if (ship.anchored) return 'Weigh anchor before docking.';
  if (range >= 475) return `Approach within 475 m of ${place}.`;
  if (ship.recovering) return 'Rowing clear. Wait or cancel to dock.';
  if ((ship.target && !easingIn(ship)) || ship.voyage?.status === 'sailing')
    return 'Cancel the pilot or wait for arrival.';
  if (ship.sails !== 'furled' || ship.rowing) return 'Furl sails and stow oars to dock.';
  if (ship.speed >= 1) return 'Slow below 1 kn to dock.';
  return '';
}

const api = import.meta.env.MODE === 'demo' ? '' : '/api/v1/';
async function call(path: string, method: string, data?: unknown) {
  const res = await fetch(api + path, {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
    body: data ? JSON.stringify(data) : undefined,
  }).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'TimeoutError')
      throw Error('No response from the harbour. Try again.');
    throw error;
  });
  if (res.status === 401) window.dispatchEvent(new Event('aos:unauthorized'));
  const result = (await res.json()) as {
    error?: { message: string };
    look?: CaptainLook | null;
    captain?: { look: CaptainLook } | null;
    anchored?: boolean;
    news?: string;
    departure?: { port: string; observedAt: number };
    bookChange?: string;
    serverTimeMs?: number;
    board?: Board;
    receipt?: { appliedAtMs: number; readyMs: number | null; units: number };
    epoch?: number;
    port?: string;
  };
  if (!res.ok) throw Error(result.error?.message ?? 'Service unavailable. Try again.');
  passNews(result);
  return result;
}
export async function dock(port: string, epoch: number) {
  const result = await call('movement/dock/' + port, 'POST', { epoch });
  if (result.port !== port || result.epoch !== epoch) throw Error('The helm changed. Try docking again.');
  return result.bookChange;
}
export const hail = (actor: number, epoch: number) => call('movement/hail/' + actor, 'POST', { epoch });
const key = 'maestrale.wardrobe.v1';
export async function appearance(online: boolean, store: SoloStore, look?: CaptainLook) {
  if (!online) {
    if (look) store.setItem(key, JSON.stringify(look));
    return readLook(JSON.parse(store.getItem(key) ?? 'null'));
  }
  if (!look) return readLook((await call('captain/look', 'GET')).look);
  const { captain } = await call('captain/look', 'PUT', { look });
  if (!captain?.look || Object.entries(look).some(([k, v]) => captain.look[k as keyof CaptainLook] !== v))
    throw Error('Could not save your outfit.');
  return readLook(captain.look);
}

export async function orderAnchor(down: boolean, epoch: number) {
  const reply = await call('movement/anchor/' + (down ? 'down' : 'up'), 'POST', { epoch });
  if (reply.anchored !== down || !reply.serverTimeMs) throw Error('Check the anchor and try again.');
  return reply.serverTimeMs;
}
export async function fishingOrder(port: string, epoch: number, cast: boolean) {
  const commandId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  const { receipt, board } = await call('markets/' + port, 'POST', {
    epoch,
    commandId,
    side: cast ? 'cast' : 'haul',
    commodity: 'fresh-fish',
    units: 1,
  });
  if (!receipt || !board) throw Error('Check the nets and try again.');
  return { receipt, board };
}
