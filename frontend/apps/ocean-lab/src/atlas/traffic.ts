import { company, registerName, type Faction } from './fleet';
import { msToKnots, type Vec2 } from '@aos/contracts';
import type { RemoteSample } from '../multiplayer/remoteFleet';
import { VISIBLE_RANGE_M } from '../multiplayer/rosterView';
import data from '@shared/data/world/mediterranean/shipping.json';
import type { MerchantPlan } from '@aos/net-sync';
import { distance, type Coast } from './geography';

export type Contact = Vec2 & {
  passage?: { home: string; from: string; destination: string; goods: string; faction: Faction; role: string };
  id: number;
  name: string;
  kind: 'NPC' | 'Guest' | 'Captain';
  hullId: string;
  away: boolean;
  hailing: boolean;
  speed: number;
  range: number;
};

/** Hailing and following use roster positions even when a crowded berth offsets
 * a drawing, or several away ships share one hull there. */
export function nearbyContacts(
  own: Vec2,
  samples: readonly (RemoteSample & Pick<Contact, 'passage'>)[],
  hailing: (id: number) => boolean,
) {
  const contacts: Contact[] = [];
  for (const c of samples) {
    const range = distance(own, c);
    if (c.opacity <= 0.5 || range >= VISIBLE_RANGE_M) continue;
    contacts.push({
      x: c.x,
      z: c.z,
      range,
      passage: c.passage,
      id: c.actorId,
      name: c.name.replace(/^NPC · /, ''),
      kind: c.kind === 'npc' ? 'NPC' : c.kind === 'guest' ? 'Guest' : 'Captain',
      hullId: c.hullId,
      speed: msToKnots(c.moving ? c.v : 0),
      away: c.away,
      hailing: hailing(c.actorId),
    });
  }
  return contacts.sort((a, b) => Number(a.away) - Number(b.away) || a.range - b.range || a.id - b.id);
}
const routes = data.routes;
const tiles: Record<string, number[]> = data.tiles;
export function validMerchant(plan: MerchantPlan) {
  return plan.slot < (routes[plan.route]?.count ?? 0);
}
// Both ends include a turnaround. Interpolate the timed fairway, never a chord across land.
export function trafficSample(plan: MerchantPlan, origin: Vec2, now: number) {
  const route = routes[plan.route]!;
  const { trip, line } = route;
  const elapsed = Math.max(0, now - plan.startMs) % (2 * trip);
  const back = elapsed >= trip;
  const run = trip - 25000;
  const at = back ? Math.max(0, trip + run - elapsed) : Math.min(run, elapsed);
  let i = 1;
  while (i < line.length - 1 && line[i]![2]! <= at) i++;
  const [ax, az, t] = line[i - 1]! as [number, number, number],
    [bx, bz, end] = line[i]! as [number, number, number];
  const f = (at - t) / Math.max(1, end - t),
    sign = back ? -1 : 1;
  const moving = elapsed % trip < run;
  // Keep the same berth through the 25 s unloading pause and the reversal.
  const endPoint = at <= 14000 ? line[0] : run - at <= 14000 ? line[line.length - 1] : undefined;
  const id = plan.npc?.id ?? plan.route * 128 + plan.slot + 1;
  const { role, faction, hullId } = company(id);
  const sample: RemoteSample = {
    actorId: -id,
    name: 'NPC · ' + (plan.npc?.name ?? registerName(plan.route, plan.slot, route.from)),
    kind: 'npc',
    hullId: plan.npc?.hullId ?? hullId,
    away: false,
    x: ax + (bx - ax) * f - origin.x,
    z: az + (bz - az) * f - origin.z,
    h: Math.atan2((bx - ax) * sign, (bz - az) * sign),
    v: moving ? (1000 * Math.hypot(bx - ax, bz - az)) / Math.max(1, end - t) : 0,
    moving,
    opacity: 1,
  };
  return {
    ...sample,
    berth: endPoint ? { x: endPoint[0]! - origin.x, z: endPoint[1]! - origin.z } : undefined,
    passage: {
      role,
      faction: faction as Faction,
      home: route.from,
      from: back ? route.to : route.from,
      destination: back ? route.from : route.to,
      goods: back ? route.inbound : route.outbound,
    },
  };
}
// Offline only. On the shared sea only the server selects and dispatches ships.
export function soloTraffic(center: Vec2, now: number) {
  const x = Math.floor(center.x / 5000),
    z = Math.floor(center.z / 5000);
  const near = new Set<number>();
  for (let i = x - 1; i <= x + 1; i++)
    for (let j = z - 1; j <= z + 1; j++) for (const id of tiles[i + ',' + j] ?? []) near.add(id);
  const ships: { plan: MerchantPlan; range: number }[] = [];
  for (const route of near) {
    const { trip, count } = routes[route]!;
    for (let slot = 0; slot < count; slot++) {
      const offset = Math.floor((2 * trip * slot) / count) + route * 7919;
      const plan = { route, slot, startMs: now - ((now + offset) % (2 * trip)) };
      const p = trafficSample(plan, center, now);
      const range = Math.hypot(p.x, p.z);
      if (range <= 3200) ships.push({ plan, range });
    }
  }
  return ships
    .sort((a, b) => a.range - b.range)
    .slice(0, 10)
    .map((s) => s.plan);
}
export function escortMark(world: Pick<Coast, 'clearLeg'>, own: Vec2, other: Vec2) {
  const gap = distance(own, other);
  if (gap < 95) return null;
  const mark = { x: other.x + ((own.x - other.x) * 65) / gap, z: other.z + ((own.z - other.z) * 65) / gap };
  return world.clearLeg(own, mark, 31) ? mark : undefined;
}
