import { newId } from '@aos/net-sync';
import { apiRequest } from '../apiRequest';
import { distance } from './geography';
import type { Board } from './markets';
import { readLook, type CaptainLook } from '../port/appearance';
import { captainLost, watched } from './marketRequest';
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

type Reply = {
  error?: { code?: string; message?: string };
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
/** The harbour's words, and its code for a caller that acts on the reason. */
export class HarbourRefusal extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}
async function call(path: string, method: 'GET' | 'POST' | 'PUT', data?: unknown, timeoutMs = 20_000) {
  const { status, ok, body } = await apiRequest(path, { method, body: data, timeoutMs }).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'TimeoutError')
      throw Error('No response from the harbour. Try again.');
    throw error;
  });
  const reply = (body ?? {}) as Reply;
  if (!ok || !body) {
    const { code, message = 'Service unavailable. Try again.' } = reply.error ?? {};
    throw new HarbourRefusal(code === 'captain_unknown' ? captainLost : message, status, code);
  }
  passNews(reply);
  return reply;
}
export async function dock(port: string, epoch: number, timeoutMs?: number) {
  const result = await call('movement/dock/' + port, 'POST', { epoch }, timeoutMs);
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
  const path = 'markets/' + port;
  const settled = watched(path, true);
  const reply = await call(path, 'POST', {
    epoch,
    commandId: newId(),
    side: cast ? 'cast' : 'haul',
    commodity: 'fresh-fish',
    units: 1,
  }).catch((error: unknown) => {
    settled();
    throw error;
  });
  settled(reply);
  const { receipt, board } = reply;
  if (!receipt || !board) throw Error('Check the nets and try again.');
  return { receipt, board };
}
