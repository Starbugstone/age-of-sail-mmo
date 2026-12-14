import { readLook, type CaptainLook } from '../port/appearance';
import type { SoloStore } from './soloStore';
import type { Reading } from './sailing';

export function dockingAdvice(ship: Reading) {
  if (ship.range >= 475) return 'Approach within 475 m of the quay.';
  if (ship.target || ship.voyage?.status === 'sailing') return 'Cancel the pilot or wait for arrival.';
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
    captain?: { look: CaptainLook } | null;
    epoch?: number;
    port?: string;
  };
  if (!res.ok) throw Error(result.error?.message ?? 'Service unavailable. Try again.');
  return result;
}
export async function dock(port: string, epoch: number) {
  const result = await call('movement/dock/' + port, 'POST', { epoch });
  if (result.port !== port || result.epoch !== epoch) throw Error('The helm changed. Try docking again.');
}
export const hail = (actor: number, epoch: number) => call('movement/hail/' + actor, 'POST', { epoch });
const key = 'maestrale.wardrobe.v1';
export async function appearance(online: boolean, store: SoloStore, look?: CaptainLook) {
  if (!online) {
    if (look) store.setItem(key, JSON.stringify(look));
    return readLook(JSON.parse(store.getItem(key) ?? 'null'));
  }
  let { captain } = await call('captain', 'GET');
  if (look) {
    if (!captain) ({ captain } = await call('captain', 'POST', { look }));
    if (!captain || Object.entries(look).some(([k, v]) => captain?.look[k as keyof CaptainLook] !== v))
      ({ captain } = await call('captain/look', 'PUT', { look }));
    if (!captain) throw Error('Could not save your outfit.');
  }
  return readLook(captain?.look);
}
