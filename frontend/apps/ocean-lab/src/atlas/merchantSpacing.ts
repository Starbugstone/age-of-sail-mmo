import { angleDelta, clamp, hullSeparation, type HullDefinition, type Vec2 } from '@aos/contracts';
import { HULLS } from '@aos/sailing-model';
import type { RemoteSample } from '../multiplayer/remoteFleet';
import type { Coast } from './geography';
import type { Contact } from './traffic';

export type Scheduled = { fairway?: { route: number; elapsed: number; cycle: number; bow?: number } };
type Sample = RemoteSample & Pick<Contact, 'passage'>;
type Water = Pick<Coast, 'clearLeg'>;
type Body = Vec2 & { actorId: number; hull: HullDefinition; h: number };
type Offset = Vec2 & { h: number; origin: Vec2 };
type Pilot = { index: number; lane: Sample; aim: Sample; body: Body; first: boolean };
const limitM = 34;
const shoreM = 30;

// Adjacent ships straddling a bend briefly have crossing headings. Allow for
// the sailing clock wrapping at home. A ship farther ahead may be oncoming.
export function samePassage(a: Scheduled, b: Scheduled) {
  if (!a.fairway || !b.fairway || a.fairway.route !== b.fairway.route) return false;
  const delta = Math.abs(a.fairway.elapsed - b.fairway.elapsed);
  return Math.min(delta, a.fairway.cycle - delta) < 12000;
}

export function isMerchant(s: Sample) {
  return s.kind === 'npc' && !s.duel && !s.patrol && (!s.passage || s.passage.faction === 'Merchants');
}

function contact(a: Body, b: Body) {
  return hullSeparation(
    { id: String(a.actorId), hull: a.hull, state: { pos: a, headingRad: a.h } },
    { id: String(b.actorId), hull: b.hull, state: { pos: b, headingRad: b.h } },
  );
}

// Every correction must be reachable from the original timed position, even
// after a pilot has already changed course for an obstacle.
function move(world: Water, p: Pilot, x: number, z: number) {
  const dx = p.body.x + x - p.lane.x,
    dz = p.body.z + z - p.lane.z;
  const scale = limitM / Math.max(limitM, Math.hypot(dx, dz));
  const to = { x: p.lane.x + dx * scale, z: p.lane.z + dz * scale };
  if (!world.clearLeg(p.lane, to, shoreM)) return false;
  p.body = { ...p.body, ...to };
  return true;
}

function share(world: Water, a: Pilot, b: Pilot, x: number, z: number) {
  const moved = move(world, a, x / 2, z / 2);
  if (move(world, b, moved ? -x / 2 : -x, moved ? -z / 2 : -z)) return true;
  if (moved) move(world, a, x / 2, z / 2);
  return moved;
}

/** A common wind can leave several vessels with no relative motion. Share the
 * clearance among the whole group, using last frame's offsets through the turn.
 * Only the small visible roster participates. */
export class MerchantSpacing {
  private readonly offsets = new Map<number, Offset>();

  offset(s: Sample) {
    const last = this.offsets.get(s.actorId);
    if (last && Math.hypot(s.x - last.origin.x, s.z - last.origin.z) < limitM) return last;
  }
  clear() {
    this.offsets.clear();
  }

  apply<T extends Sample>(world: Water, lanes: readonly T[], samples: T[], fixed: readonly Body[], dt: number) {
    const group: Pilot[] = [];
    for (const [index, lane] of lanes.entries()) {
      if (!isMerchant(lane)) continue;
      const last = this.offset(lane);
      if (!last && !lanes.some((b) => b !== lane && isMerchant(b) && Math.hypot(lane.x - b.x, lane.z - b.z) < 35))
        continue;
      const aim = samples[index]!;
      const body = { actorId: aim.actorId, hull: HULLS[aim.hullId]!, x: aim.x, z: aim.z, h: aim.h };
      const pilot = { index, lane, aim, body, first: !last };
      if (last) {
        const scale = Math.max(0, 1 - (1.6 * dt) / Math.max(0.001, Math.hypot(last.x, last.z)));
        body.h = last.h + clamp(angleDelta(last.h, aim.h), -0.3 * dt, 0.3 * dt);
        move(world, pilot, last.x * scale, last.z * scale);
      }
      group.push(pilot);
    }
    this.clear();
    if (!group.length) return;
    group.sort((a, b) => a.lane.actorId - b.lane.actorId);
    // A dense shared spawn cannot fit abreast. Start alternate ships ahead
    // and astern, once, before the first frame is drawn.
    for (const [rank, p] of group.entries()) {
      if (!p.first) continue;
      const { lane, body } = p;
      const stack = group.filter(({ lane: b }) => Math.hypot(lane.x - b.x, lane.z - b.z) < body.hull.beamM);
      if (stack.length < 5) continue;
      const shift = (body.hull.lengthM + 6) * (rank % 2 ? 0.5 : -0.5);
      move(world, p, Math.sin(body.h) * shift, Math.cos(body.h) * shift);
    }
    const gap = group.length >= 6 ? 5 : 7;
    const passes = group.some((p) => p.first) ? 18 : 6;
    for (let k = 0; k < passes; k++) {
      let moved = false;
      for (let i = 0; i < group.length; i++) {
        const a = group[i]!;
        for (let j = 0; j < i; j++) {
          const b = group[j]!;
          const dx = a.body.x - b.body.x,
            dz = a.body.z - b.body.z;
          if (Math.hypot(dx, dz) >= 40) continue;
          const { penetration, nx, nz } = contact(b.body, a.body);
          const change = penetration + gap;
          if (change < 0.015) continue;
          if (share(world, a, b, nx * change, nz * change)) {
            moved = true;
            continue;
          }
          // Neither side is navigable. Keep station in single file.
          const x = Math.sin(a.lane.h),
            z = Math.cos(a.lane.h);
          const along = dx * x + dz * z;
          const space = (a.body.hull.lengthM + b.body.hull.lengthM) / 2 + 4 - Math.abs(along);
          if (space > 0.015) {
            const d = along < 0 ? -space : space;
            if (share(world, a, b, x * d, z * d)) moved = true;
          }
        }
      }
      for (const a of group) {
        for (const b of fixed) {
          if (Math.hypot(a.body.x - b.x, a.body.z - b.z) > 38) continue;
          const { penetration, nx, nz } = contact(b, a.body);
          const push = penetration + 4;
          if (push > 0.01 && move(world, a, nx * push, nz * push)) moved = true;
        }
      }
      if (!moved) break;
    }
    for (const { lane, index, aim, body } of group) {
      const { x, z, h } = body;
      if (Math.hypot(x - aim.x, z - aim.z) < 0.01 && Math.abs(angleDelta(h, aim.h)) < 0.01) continue;
      this.offsets.set(lane.actorId, { x: x - aim.x, z: z - aim.z, h, origin: lane });
      samples[index] = { ...samples[index]!, x, z, h };
    }
  }
}
