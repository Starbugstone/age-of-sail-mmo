import { company, phaseMs, registerName, type Faction } from './fleet';
import { angleDelta, msToKnots, type Vec2 } from '@aos/contracts';
import type { RemoteSample } from '../multiplayer/remoteFleet';
import { VISIBLE_RANGE_M } from '../multiplayer/rosterView';
import data from '@shared/data/world/mediterranean/shipping.json';
import type { MerchantPlan } from '@aos/net-sync';
import { distance, type Coast } from './geography';
import { readBadge } from './calling/callingRules';

export type Contact = Vec2 & {
  patrol?: RemoteSample['patrol'];
  passage?: {
    port?: string;
    departedAt?: number;
    home: string;
    from: string;
    destination: string;
    goods: string;
    faction: Faction;
    role: string;
  };
  id: number;
  name: string;
  kind: 'NPC' | 'Guest' | 'Captain';
  /** What a calling has made of her captain. */
  title?: string | undefined;
  hullId: string;
  offlineVoyage?: boolean;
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
      patrol: c.patrol,
      id: c.actorId,
      name: c.name.replace(/^NPC · /, ''),
      kind: c.kind === 'npc' ? 'NPC' : c.kind === 'guest' ? 'Guest' : 'Captain',
      title: readBadge(c.calling)?.title,
      hullId: c.hullId,
      speed: msToKnots(c.moving ? c.v : 0),
      offlineVoyage: c.offlineVoyage ?? false,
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
function station(route: (typeof routes)[number], id: number) {
  const index = Math.floor(((id - 1) % 128) / 4) % route.patrols.length;
  return route.patrols[index]! as [number, number, number];
}

function patrolPose(route: (typeof routes)[number], id: number, ms: number) {
  const [x, z, radius] = station(route, id);
  const period = 1500 * radius;
  const angle = (2 * Math.PI * (ms % period)) / period;
  return {
    x: x + radius * Math.sin(angle),
    z: z + radius * Math.cos(angle),
    h: angle + Math.PI / 2,
    v: (2000 * Math.PI * radius) / period,
    moving: true,
    berth: undefined,
    bow: undefined,
    back: false,
  };
}

// Turn the bow either side of the mark. The centre and velocity still follow
// the surveyed segments, even where the inside of a bend is dry land.
function bend(line: number[][], i: number, at: number, sign: number) {
  const mark = at - line[i - 1]![2]! < line[i]![2]! - at ? i - 1 : i;
  const p = line[mark]!;
  const delta = at - p[2]!;
  if (Math.abs(delta) >= 3000 || !mark || mark === line.length - 1) return;
  const a = line[mark - 1]!;
  const b = line[mark + 1]!;
  const span = Math.min(3000, (p[2]! - a[2]!) / 2, (b[2]! - p[2]!) / 2);
  if (Math.abs(delta) >= span || (a[0] === p[0] && a[1] === p[1]) || (b[0] === p[0] && b[1] === p[1])) return;
  const before = Math.atan2(sign * (p[0]! - a[0]!), sign * (p[1]! - a[1]!));
  const after = Math.atan2(sign * (b[0]! - p[0]!), sign * (b[1]! - p[1]!));
  return before + angleDelta(before, after) * (0.5 + delta / (2 * span));
}

// Both ends include a turnaround. Interpolate the timed fairway, never a chord across land.
function merchantPose(route: (typeof routes)[number], ms: number) {
  const { trip, line } = route;
  const elapsed = ms % (2 * trip);
  const back = !route.stops && elapsed >= trip;
  const run = trip - 25000;
  const at = route.stops ? elapsed : back ? Math.max(0, trip + run - elapsed) : Math.min(run, elapsed);
  let i = 1;
  while (i < line.length - 1 && line[i]![2]! <= at) i++;
  const [ax, az, t] = line[i - 1]! as [number, number, number],
    [bx, bz, end] = line[i]! as [number, number, number];
  const f = (at - t) / Math.max(1, end - t),
    sign = back ? -1 : 1;
  const moving = route.stops ? ax !== bx || az !== bz : elapsed % trip < run;
  const h = Math.atan2((bx - ax) * sign, (bz - az) * sign);
  const bow = !route.stops && !moving ? h + (Math.PI * ((elapsed % trip) - run)) / 25000 : bend(line, i, at, sign);
  // Keep the same berth through the 25 s unloading pause and the reversal.
  const endPoint = route.stops
    ? !moving
      ? line[i]
      : undefined
    : at <= 14000
      ? line[0]
      : run - at <= 14000
        ? line[line.length - 1]
        : undefined;
  return {
    x: ax + (bx - ax) * f,
    z: az + (bz - az) * f,
    h,
    bow,
    v: moving ? (1000 * Math.hypot(bx - ax, bz - az)) / Math.max(1, end - t) : 0,
    moving,
    berth: endPoint,
    back,
  };
}

export function trafficSample(plan: MerchantPlan, origin: Vec2, now: number) {
  const route = routes[plan.route]!;
  const id = plan.npc?.id ?? plan.route * 128 + plan.slot + 1;
  const { role, faction, hullId } = company(id);
  const scheduledMerchant = !plan.npc && faction === 'Merchants';
  const sampleMs = plan.sampleMs ?? now;
  const scale = (plan.pace ?? 100) / 100;
  const ms = Math.max(0, sampleMs - plan.startMs + Math.floor((now - sampleMs) * scale));
  const { x, z, h, v, moving, berth, back, bow } =
    faction === 'Pirates' ? patrolPose(route, id, ms) : merchantPose(route, ms);
  const stops = route.stops;
  const elapsed = ms % (2 * route.trip);
  let leg = 0;
  while (stops?.[leg + 1] && stops[leg + 1]!.departMs <= elapsed) leg++;
  const originStop = stops?.[leg];
  const sample: RemoteSample = {
    actorId: -id,
    name:
      'NPC · ' +
      (plan.npc?.name ??
        registerName(
          route.register?.seed ?? plan.route,
          plan.slot,
          route.register?.home ?? route.from,
          faction as Faction,
        )),
    kind: 'npc',
    hullId: plan.npc?.hullId ?? (scheduledMerchant ? route.hullId : hullId),
    away: false,
    x: x - origin.x,
    z: z - origin.z,
    h,
    v: v * scale,
    moving: moving && scale > 0,
    opacity: 1,
  };
  return {
    ...sample,
    fairway: faction === 'Merchants' ? { route: plan.route, elapsed, cycle: 2 * route.trip, bow } : undefined,
    berth: berth ? { x: berth[0]! - origin.x, z: berth[1]! - origin.z } : undefined,
    passage: {
      role: scheduledMerchant ? (route.role ?? role) : role,
      faction: faction as Faction,
      home: route.from,
      port: originStop?.port ?? (back ? route.b : route.a),
      departedAt: plan.departedAt ?? plan.startMs + (ms - elapsed) + (originStop?.departMs ?? (back ? route.trip : 0)),
      from: originStop?.name ?? (back ? route.to : route.from),
      destination:
        faction === 'Pirates'
          ? 'On patrol'
          : stops
            ? (stops[leg + 1]?.name ?? route.from)
            : back
              ? route.from
              : route.to,
      goods: faction === 'Pirates' ? '' : (originStop?.goods ?? (back ? route.inbound : route.outbound)),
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
      const id = route * 128 + slot + 1;
      const pirate = company(id).faction === 'Pirates';
      const offset = pirate ? id * 7919 : phaseMs(route, slot, routes[route]!);
      const period = pirate ? 1500 * station(routes[route]!, id)[2] : 2 * trip;
      const plan = { route, slot, startMs: now - ((now + offset) % period) };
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
