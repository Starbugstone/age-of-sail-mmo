import type { Vec2 } from '@aos/contracts';
import type { NetReading } from '@aos/ships';
import type { FishGround } from '@aos/wildlife-view';
import banks from '@shared/data/world/mediterranean/banks.json';
import { fishing } from '@shared/data/economy/lab-trade.json';
import { distance } from './geography';
export const FISHING_RADIUS_M = 100;
export type Bank = Vec2 & { port: string };
let day = -1,
  grounds: Bank[] = [];
export function fishingGrounds(ms: number) {
  const today = Math.floor(ms / 86400000);
  if (today !== day) {
    day = today;
    grounds = Object.entries(banks).map(([port, points]) => ({ ...points[day % points.length]!, port }));
  }
  return grounds;
}
export function nearbyFishGrounds(origin: Vec2, ms: number, rangeM = 10000): FishGround[] {
  const today = Math.floor(ms / 86400000);
  const local: FishGround[] = [];
  for (const bank of fishingGrounds(ms)) {
    if (distance(bank, origin) > rangeM) continue;
    local.push({
      id: `${bank.port}:${today}`,
      speciesId: 'bluefin-tuna',
      form: 'pelagic',
      centre: { x: bank.x - origin.x, z: bank.z - origin.z },
      radiusM: FISHING_RADIUS_M,
    });
  }
  return local;
}
export function nearestBank(pos: Vec2, ms: number) {
  const all = fishingGrounds(ms);
  let bank = all[0]!,
    range = Infinity;
  for (const p of all) {
    const d = (pos.x - p.x) ** 2 + (pos.z - p.z) ** 2;
    if (d < range) {
      bank = p;
      range = d;
    }
  }
  return { ...bank, range: distance(bank, pos) };
}
export function netState(cast: number | null, ready: number | null, ms: number): NetReading {
  if (cast === null) return { kind: ready && ms < ready ? 'cooldown' : 'idle' };
  const elapsedSec = Math.max(0, (ms - cast) / 1000);
  return {
    kind: 'out',
    id: cast,
    elapsedSec,
    readyInSec: Math.max(0, fishing.minCastSec - elapsedSec),
    fullInSec: Math.max(0, fishing.maxCastSec - elapsedSec),
    bout: false,
  };
}
export function catchSize(elapsedSec: number) {
  const { minCastSec, maxCastSec } = fishing;
  return elapsedSec < minCastSec
    ? 0
    : Math.min(4, 2 + Math.floor((2 * (elapsedSec - minCastSec)) / (maxCastSec - minCastSec)));
}
export const dryingMs = fishing.cooldownSec * 1000;
