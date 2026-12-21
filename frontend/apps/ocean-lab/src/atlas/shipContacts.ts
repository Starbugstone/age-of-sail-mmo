import {
  angleDelta,
  clamp,
  hullSeparation,
  type HullDefinition,
  type ShipMotionState,
  type Vec2,
} from '@aos/contracts';
import { FIXED_STEP_SEC, HULLS, VOYAGE_SCALE } from '@aos/sailing-model';
import type { RemoteSample } from '../multiplayer/remoteFleet';
import type { Coast } from './geography';
import {
  clearOffset,
  isMerchant,
  MerchantSpacing,
  passingSpeedMs,
  samePassage,
  type Scheduled,
} from './merchantSpacing';

type Water = Pick<Coast, 'clearLeg'>;
type Vessel = Vec2 & Scheduled & { actorId: number; h: number; v: number; hull: HullDefinition };
const reachM = 31;
const shoreM = 30;
const lookAheadSec = 14;
const approachM = 10;

function crossingCourse(a: number, b: number) {
  return Math.abs(Math.cos(a - b)) < 0.85;
}

function chartSpeed(ship: RemoteSample) {
  return ship.moving ? ship.v * (ship.kind === 'npc' && !ship.duel ? 1 : VOYAGE_SCALE) : 0;
}
function vessel(ship: RemoteSample & Scheduled): Vessel {
  const { actorId, x, z, h } = ship;
  return { actorId, x, z, h, v: chartSpeed(ship), hull: HULLS[ship.hullId]!, fairway: ship.fairway };
}
function separation(ship: RemoteSample, own: Pick<ShipMotionState, 'pos' | 'headingRad'>, hull: HullDefinition) {
  return hullSeparation(
    { id: 'own', hull, state: own },
    { id: String(ship.actorId), hull: HULLS[ship.hullId]!, state: { pos: ship, headingRad: ship.h } },
  );
}

/** Let opposing oars swing a stopped bow clear even in deep water. */
export function alongside(own: ShipMotionState, ships: readonly RemoteSample[]) {
  return own.speedMs < 0.8 && ships.some((s) => Math.hypot(s.x - own.pos.x, s.z - own.pos.z) <= reachM + 2);
}

/** Solo authority, after the 30 Hz shore step. Only our own closing motion can cost us way. */
export function soloContact(
  world: Water,
  before: ShipMotionState,
  next: ShipMotionState,
  hull: HullDefinition,
  ships: readonly RemoteSample[],
  secondsAgo = 0,
): ShipMotionState {
  if (next.anchor || next.mooredAt || next.grounded) return next;
  let state = next;
  for (const sample of ships) {
    if (Math.abs(sample.x - state.pos.x) > reachM + 2 || Math.abs(sample.z - state.pos.z) > reachM + 2) continue;
    const vx = Math.sin(sample.h) * sample.v;
    const vz = Math.cos(sample.h) * sample.v;
    const ship = { ...sample, x: sample.x - vx * secondsAgo, z: sample.z - vz * secondsAgo };
    const { penetration, nx, nz } = separation(ship, state, hull);
    if (penetration <= 0) continue;
    const prior = { ...ship, x: ship.x - vx * FIXED_STEP_SEC, z: ship.z - vz * FIXED_STEP_SEC };
    if (separation(prior, before, hull).penetration > 0) continue;
    // Both bows can cross the gap in the same tick. Undo at most our share of the motion.
    const old = separation(ship, before, hull).penetration;
    if (old >= penetration - 1e-8) continue;
    const depth = Math.min(penetration + 0.001, penetration - old);
    const pos = { x: state.pos.x - nx * depth, z: state.pos.z - nz * depth };
    const closing = clamp(nx * Math.sin(state.headingRad) + nz * Math.cos(state.headingRad), 0, 1);
    const clear = world.clearLeg(before.pos, pos, shoreM);
    state = {
      ...state,
      pos: clear ? pos : before.pos,
      headingRad: clear ? state.headingRad : before.headingRad,
      speedMs: clear ? state.speedMs * (1 - closing) * 0.92 : 0,
      yawRateRadS: clear ? state.yawRateRadS * 0.6 : 0,
    };
  }
  return state;
}

/** Shared spawns, incoming traffic and late network corrections can already overlap. Move
 * only the drawing of the other vessel, never an anchor, a held ship or a network plan. */
export function fendOff<T extends RemoteSample & Scheduled & { berth?: Vec2 }>(
  world: Water,
  ship: T,
  own: Pick<ShipMotionState, 'pos' | 'headingRad'> & { speedMs?: number },
  hull: HullDefinition,
): T {
  const sx = ship.x - own.pos.x,
    sz = ship.z - own.pos.z;
  if (Math.abs(sx) > reachM + approachM || Math.abs(sz) > reachM + approachM || !HULLS[ship.hullId]) return ship;
  const { penetration, nx, nz } = separation(ship, own, hull);
  // Fairway pilots have already steered around the captain. A second
  // sideways turn here can push a clear hull back into its neighbours.
  if (penetration <= -approachM || (penetration <= 0 && (ship.berth || ship.fairway))) return ship;
  // The minimum-distance normal flips halfway through a crossing. Instead, keep
  // the other hull on the same side of the relative track while the ships pass.
  const speed = (own.speedMs ?? 0) * VOYAGE_SCALE;
  const v = chartSpeed(ship);
  const dx = v * Math.sin(ship.h) - speed * Math.sin(own.headingRad);
  const dz = v * Math.cos(ship.h) - speed * Math.cos(own.headingRad);
  const across = v > 0.1 && crossingCourse(ship.h, own.headingRad);
  if (!across && penetration <= 0) return ship;
  const track = across ? Math.atan2(dx, dz) : own.headingRad;
  const x = Math.cos(track),
    z = -Math.sin(track);
  const offset = sx * x + sz * z;
  const side = Math.abs(offset) > 0.1 ? Math.sign(offset) : ship.actorId % 2 === 0 ? -1 : 1;
  const shifted = (d: number) => ({ ...ship, x: ship.x + side * x * d, z: ship.z + side * z * d });
  if (across) {
    // At right angles the whole beam can enter at once. Start the visual turn
    // just before contact, easing around the projected ends of both hulls.
    const room = (u: number, w: number) =>
      projection(hull, own.headingRad, u, w) + projection(HULLS[ship.hullId]!, ship.h, u, w);
    const ahead = Math.abs(sx * -z + sz * x) - room(-z, x);
    const gap = room(x, z) - Math.abs(offset) + 0.02;
    if (gap <= 0 || ahead >= approachM) return ship;
    const turn = shifted(gap * clamp(1 - ahead / approachM, 0, 1));
    if (world.clearLeg(ship, turn, shoreM)) return turn;
    if (penetration <= 0) return ship;
  }
  let low = 0,
    high = reachM;
  for (let i = 0; i < 9; i++) {
    const mid = (low + high) / 2;
    if (separation(shifted(mid), own, hull).penetration > 0) low = mid;
    else high = mid;
  }
  const clear = shifted(high);
  if (world.clearLeg(ship, clear, shoreM)) return clear;
  const pos = { x: ship.x + nx * (penetration + 0.02), z: ship.z + nz * (penetration + 0.02) };
  return world.clearLeg(ship, pos, shoreM) ? { ...ship, ...pos } : { ...ship, opacity: Math.min(ship.opacity, 0.4) };
}

/** Give live helms first choice of space, then away ships. At an identical saved
 * berth draw one stationary away hull. The roster keeps every captain's real pose. */
export function spaceFleet<T extends RemoteSample>(
  world: Water,
  ships: readonly T[],
  {
    players = [],
    owner,
  }: { players?: readonly RemoteSample[]; owner?: { state: ShipMotionState; hull: HullDefinition } } = {},
): T[] {
  const priority = (a: RemoteSample, b: RemoteSample) =>
    Number(a.away) - Number(b.away) || b.opacity - a.opacity || a.actorId - b.actorId;
  const order = ships.map((_, i) => i).sort((a, b) => priority(ships[a]!, ships[b]!));
  const shown = [...ships];
  const occupied = [...players].sort(priority);
  const moored: RemoteSample[] = [];
  for (const i of order) {
    const start = ships[i]!;
    if (start.away && !start.moving) {
      if (moored.some((p) => Math.abs(p.x - start.x) < 0.5 && Math.abs(p.z - start.z) < 0.5)) {
        shown[i] = { ...start, opacity: 0 };
        continue;
      }
      moored.push(start);
    }
    let s = owner ? fendOff(world, start, owner.state, owner.hull) : start;
    for (const a of occupied) {
      if (
        Math.abs(a.x - s.x) > reachM + approachM ||
        Math.abs(a.z - s.z) > reachM + approachM ||
        a.opacity < 0.5 ||
        !HULLS[a.hullId]
      )
        continue;
      // The pilots have already anticipated the crossing. Applying a second
      // turn to their steered bows throws a clear vessel across its neighbours.
      if (
        isMerchant(s) &&
        isMerchant(a) &&
        separation(s, { pos: a, headingRad: a.h }, HULLS[a.hullId]!).penetration <= 0
      )
        continue;
      s = fendOff(world, s, { pos: a, headingRad: a.h, speedMs: chartSpeed(a) / VOYAGE_SCALE }, HULLS[a.hullId]!);
      if (Math.hypot(s.x - start.x, s.z - start.z) > reachM) {
        s = { ...start, opacity: Math.min(start.opacity, 0.4) };
        break;
      }
    }
    shown[i] = s;
    occupied.push(s);
  }
  return shown;
}

/** Project the relative course onto its perpendicular. Allow for both long axes at the
 * closest approach, so a beam crossing needs more room than a bow-to-bow pass. */
function projection(hull: HullDefinition, h: number, x: number, z: number) {
  const r = hull.physics?.capsuleRadiusM ?? hull.beamM / 2;
  const half = (hull.physics?.capsuleLengthM ?? hull.lengthM) / 2 - r;
  return r + half * Math.abs(x * Math.sin(h) + z * Math.cos(h));
}

function encounter(a: Vessel, b: Vessel) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  if (Math.abs(dx) > 600 || Math.abs(dz) > 600 || dx * Math.sin(a.h) + dz * Math.cos(a.h) < -2) return;
  const vx = a.v * Math.sin(a.h) - b.v * Math.sin(b.h);
  const vz = a.v * Math.cos(a.h) - b.v * Math.cos(b.h);
  const speed = Math.hypot(vx, vz);
  if (speed < 0.1) return;
  const time = (dx * vx + dz * vz) / (speed * speed);
  if (time < 0 || time > lookAheadSec) return;
  const x = vz / speed,
    z = -vx / speed;
  const miss = dx * x + dz * z;
  const room = projection(a.hull, a.h, x, z) + projection(b.hull, b.h, x, z) + 6;
  if (Math.abs(miss) >= room) return;
  // Head-on, both lookouts favour their own starboard. With an existing gap, widen it.
  const side = miss > 0.5 ? -1 : 1;
  // Check for room beside the captain at closest approach. A ship coasting
  // under bare poles can still be making way even when the log reads zero.
  const crossing =
    a.fairway && b.actorId >= 0
      ? { x: b.x + Math.sin(b.h) * b.v * time, z: b.z + Math.cos(b.h) * b.v * time }
      : undefined;
  const parallel = !!crossing && !crossingCourse(a.h, b.h);
  return { x, z, time, miss, room, side, id: b.actorId, crossing, parallel };
}

type Helm = { x: number; z: number; h: number; obstacle?: number; side?: number; berth?: Vec2 };

/** Some fairways end exactly at the player's starting point. Pick a parallel berth
 * on the incoming side of the ship. In a cut, try holding short along the channel. */
function spareBerth(world: Water, a: Vessel, me: Vessel, quay: Vec2) {
  const right = { x: Math.cos(me.h), z: -Math.sin(me.h) };
  const along = { x: -right.z, z: right.x };
  const fairway = { x: Math.sin(a.h), z: Math.cos(a.h) };
  for (const axis of [right, fairway, along]) {
    // At the exact unloading point the incoming heading still tells us which
    // side the return leg will occupy, even for a newly joined spectator.
    const across = (a.x - me.x) * axis.x + (a.z - me.z) * axis.z;
    const outbound = (a.v ? 1 : -1) * (fairway.x * axis.x + fairway.z * axis.z);
    const side = (Math.abs(across) < 0.1 ? outbound : across) < 0 ? -1 : 1;
    for (const metres of axis === right ? [32, 24] : [34]) {
      for (const sign of [side, -side]) {
        const goal = { x: me.x + axis.x * metres * sign, z: me.z + axis.z * metres * sign };
        const x = goal.x - quay.x,
          z = goal.z - quay.z;
        if (Math.hypot(x, z) > 34.001 || !world.clearLeg(quay, goal, shoreM)) continue;
        const now = { x: a.x + x, z: a.z + z };
        if (Math.hypot(now.x - me.x, now.z - me.z) < 24) continue;
        if (world.clearLeg(a, now, shoreM) && world.clearLeg(now, goal, shoreM)) return { x, z };
      }
    }
  }
}

/** Keep a short-lived offset from the timed fairway, in chart metres. The schedule,
 * turnaround, owner, market calls and the poses sent by the server stay untouched. */
export class MerchantPilots {
  private readonly spacing = new MerchantSpacing();
  private readonly helm = new Map<number, Helm | null>();

  constructor(private readonly world: Water) {}

  advance<T extends RemoteSample & Scheduled & { berth?: Vec2 }>(
    lanes: readonly T[],
    owner: ShipMotionState,
    hull: HullDefinition,
    players: readonly RemoteSample[],
    dt: number,
  ): T[] {
    for (const id of this.helm.keys()) if (!lanes.some((s) => s.actorId === id)) this.helm.delete(id);
    if (!lanes.length) {
      this.spacing.clear();
      return [];
    }
    const me: Vessel = {
      x: owner.pos.x,
      z: owner.pos.z,
      actorId: 0,
      h: owner.headingRad,
      v: owner.speedMs * VOYAGE_SCALE,
      hull,
    };
    const traffic = lanes.map(vessel);
    const fixed = [me, ...players.filter((s) => s.opacity > 0.5 && HULLS[s.hullId]).map(vessel)];
    const fleet = [...fixed, ...traffic];
    const passingInFile = new Set<number>();
    const samples = lanes.map((lane, i) => {
      if (lane.duel) {
        this.helm.delete(lane.actorId);
        return lane;
      }
      const a = traffic[i]!;
      const last = this.helm.get(lane.actorId);
      const first = last === undefined;
      if (first) this.helm.set(lane.actorId, null);
      const range = Math.hypot(a.x - me.x, a.z - me.z);
      const quay = lane.berth ?? (first && range < 30 && (!lane.fairway || !a.v) ? owner.pos : undefined);
      const leaving =
        lane.berth && a.v > 0 && (a.x - lane.berth.x) * Math.sin(a.h) + (a.z - lane.berth.z) * Math.cos(a.h) > 14;
      let berth = !leaving && (range < 45 || lane.berth) ? last?.berth : undefined;
      if (
        !berth &&
        (!leaving || (first && range < 30)) &&
        quay &&
        (first || a.v > 0) &&
        me.v < 0.6 &&
        Math.hypot(quay.x - me.x, quay.z - me.z) < 25
      )
        berth = spareBerth(this.world, a, me, quay);
      // A ship held astern by the convoy has not yet passed the captain when
      // its timetable says it has. Keep the chosen side until the hull clears.
      const drift = this.spacing.offset(lane);
      let lookout = a;
      if (drift) {
        const east = Math.sin(a.h),
          north = Math.cos(a.h);
        const along = drift.x * east + drift.z * north;
        lookout = { ...a, x: a.x + along * east, z: a.z + along * north };
      }
      let risk: ReturnType<typeof encounter>;
      if (!berth && a.v > 0)
        for (const b of fleet) {
          if (a.actorId === b.actorId || samePassage(a, b)) continue;
          const hit = encounter(b.actorId < 0 ? a : lookout, b);
          if (hit && (!risk || hit.time < risk.time || (hit.time === risk.time && hit.id < risk.id))) risk = hit;
        }
      const bow = lane.fairway?.bow ?? lane.h;
      const onCourse = bow === lane.h ? lane : { ...lane, h: bow };
      if (!risk && !last && !berth) return onCourse;
      let x = berth?.x ?? 0,
        z = berth?.z ?? 0;
      if (risk) {
        if (risk.parallel) passingInFile.add(a.actorId);
        const across = drift ? drift.x * risk.x + drift.z * risk.z - risk.miss : 0;
        const preferred =
          last?.obstacle === risk.id && last.side ? last.side : Math.abs(across) > 0.5 ? Math.sign(across) : risk.side;
        for (const side of [preferred, -preferred]) {
          const offset = risk.miss + side * risk.room;
          // A fairway may widen before the crossing. Test the route to
          // the passing point, then ease towards it as the banks allow.
          const point = risk.crossing ?? a;
          const lateral = risk.crossing ? side * risk.room : offset;
          const goal = { x: point.x + risk.x * lateral, z: point.z + risk.z * lateral };
          if (Math.abs(offset) > 34 || !this.world.clearLeg(a, goal, shoreM)) continue;
          x = risk.x * offset;
          z = risk.z * offset;
          risk.side = side;
          break;
        }
        // A narrow cut may have no safe passing side. Take way off along the
        // lane while the crossing clears. Never cut the corner across land.
        if (x === 0 && z === 0) {
          const delay = Math.min(34, a.v * Math.max(0, 10 - risk.time));
          x = -Math.sin(a.h) * delay;
          z = -Math.cos(a.h) * delay;
        }
      }
      // On first dispatch, place the model on the chosen passing side.
      // It has no previous position to steer from.
      const placed = first && (berth || risk?.crossing);
      const oldX = last?.x ?? (placed ? x : 0),
        oldZ = last?.z ?? (placed ? z : 0);
      const gap = Math.hypot(x - oldX, z - oldZ);
      const fraction = Math.min(1, ((risk || berth || lane.berth ? passingSpeedMs : 1.8) * dt) / Math.max(gap, 1e-6));
      x = oldX + (x - oldX) * fraction;
      z = oldZ + (z - oldZ) * fraction;
      const safe = clearOffset(this.world, a, x, z);
      x *= safe;
      z *= safe;
      const pos = { x: lane.x + x, z: lane.z + z };
      const perSecond = placed ? 0 : 1 / Math.max(dt, 0.001);
      const vx = Math.sin(a.h) * a.v + (x - oldX) * perSecond;
      const vz = Math.cos(a.h) * a.v + (z - oldZ) * perSecond;
      const v = Math.hypot(vx, vz);
      const previous = last?.h ?? bow;
      const course = v > 0.1 ? bow + angleDelta(a.h, Math.atan2(vx, vz)) : berth && lane.berth ? lane.h + Math.PI : bow;
      const h = previous + clamp(angleDelta(previous, course), -0.3 * dt, 0.3 * dt);
      if (!risk && !berth && gap < 0.01 && Math.abs(angleDelta(h, bow)) < 0.01) {
        this.helm.set(lane.actorId, null);
        return onCourse;
      }
      this.helm.set(lane.actorId, { x, z, h, obstacle: risk?.id, side: risk?.side, berth });
      return { ...lane, ...pos, h, v, moving: v > 0.1 };
    });
    this.spacing.apply(this.world, lanes, samples, fixed, passingInFile, dt);
    return spaceFleet(this.world, samples, { players });
  }
}
