import { validPortPosition } from './port/paths';
import { readLook, type CaptainLook } from './port/appearance';
import { sweepsOrdered, type HullDefinition, type ShipMotionState, type Vec2, type WorldQuery } from '@aos/contracts';
import type { PilotPropulsion } from './autopilot';
import { anchorRadiusM } from '@aos/sailing-model';
import gear from '@shared/data/sailing/anchor.json';
import { PAUSE_REASONS, readRouteStops, routeCourse, type VoyageRoute } from './route';

export interface PortCheckpoint {
  version: 1;
  region: string;
  portId?: string | null;
  ashore?: Vec2 | null;
  look?: CaptainLook;
}

export interface AppearanceCheckpoint {
  version: 1;
  region: string;
  appearanceOnly: true;
  look: CaptainLook;
}

export function portCheckpoint(raw: unknown, region: string, dock: string | null) {
  const valid = object(raw) && raw.region === region && raw.version === 1 ? raw : null;
  const point = valid?.ashore;
  return {
    look: readLook(valid?.look),
    // Missing or damaged sailing data must still trigger the normal recovery warning.
    appearanceOnly:
      valid?.appearanceOnly === true &&
      object(valid.look) &&
      Object.keys(valid).every((key) => ['version', 'region', 'appearanceOnly', 'look'].includes(key)),
    ashore:
      (dock === 'velastra' || dock === 'torre-grigia') &&
      (valid?.portId ?? 'velastra') === dock &&
      validPortPosition(point)
        ? { x: point.x, z: point.z }
        : null,
  };
}

export interface Voyage extends PortCheckpoint {
  hull: string;
  motion: ShipMotionState;
  waypoint: Vec2 | null;
  braking?: boolean;
  propulsion?: PilotPropulsion;
  rescueSide?: -1 | 1;
  route: VoyageRoute | null;
}

type Json = Record<string, unknown>;
const object = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const between = (n: unknown, min: number, max: number): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;

export function readVoyage(
  raw: unknown,
  region: string,
  hull: HullDefinition,
  world: WorldQuery,
  navigable: (pos: Vec2, heading: number) => boolean,
): (Voyage & { courseCleared?: boolean }) | null {
  const { minX, minZ, maxX, maxZ } = world.bounds;
  const point = (p: unknown): p is Vec2 => object(p) && between(p.x, minX, maxX) && between(p.z, minZ, maxZ);
  if (!object(raw) || raw.version !== 1 || raw.region !== region || raw.hull !== hull.id || !object(raw.motion))
    return null;
  const { pos, headingRad, speedMs, yawRateRadS, sailFill, sails, rowing, anchor, grounded } = raw.motion;
  if (
    !point(pos) ||
    !between(headingRad, -2 * Math.PI, 2 * Math.PI) ||
    !between(speedMs, 0, 12) ||
    !between(yawRateRadS, -1, 1) ||
    !between(sailFill, 0, 1) ||
    typeof grounded !== 'boolean' ||
    (sails !== 'reefed' && sails !== 'full' && sails !== 'furled') ||
    !navigable(pos, headingRad)
  )
    return null;
  const motion: ShipMotionState = {
    pos: { x: pos.x, z: pos.z },
    headingRad,
    speedMs,
    yawRateRadS,
    sailFill,
    sails,
    grounded,
  };
  let sweeps: ShipMotionState['rowing'];
  if (rowing !== undefined) {
    if (!object(rowing) || !between(rowing.deployment, 0, 1)) return null;
    const { phase, deployment } = rowing;
    if (phase !== 'stowed' && phase !== 'shipping' && phase !== 'running-out' && phase !== 'rowing') return null;
    if ((phase === 'stowed' && deployment !== 0) || (phase === 'rowing' && deployment !== 1)) return null;
    sweeps = { phase, deployment };
  }
  let tether: ShipMotionState['anchor'];
  if (anchor !== undefined) {
    if (!object(anchor) || !point(anchor.point) || sails !== 'furled') return null;
    const { phase, point: p, weighRemainingSec } = anchor;
    if (
      (phase !== 'holding' && phase !== 'setting' && phase !== 'weighing') ||
      !between(weighRemainingSec, 0, gear.weighSec)
    )
      return null;
    const radius = anchorRadiusM(hull);
    const depth = -world.elevationAt(p.x, p.z);
    if (
      !between(depth, 0, gear.maxDepthM) ||
      Math.hypot(pos.x - p.x, pos.z - p.z) > radius + 0.01 ||
      (world.distanceToLanding?.(p.x, p.z) ?? Infinity) <= radius + hull.lengthM / 2
    )
      return null;
    tether = { phase, point: { x: p.x, z: p.z }, weighRemainingSec };
  }
  const rescueSide: Voyage['rescueSide'] = raw.rescueSide === -1 || raw.rescueSide === 1 ? raw.rescueSide : undefined;
  // A changed draft can make an old leg unsafe. Keep the ship and any live cast in place.
  const recovered = {
    version: 1 as const,
    region,
    hull: hull.id,
    rescueSide,
    motion: { ...motion, rowing: sweeps, anchor: tether },
  };
  const clearCourse = () => ({
    ...recovered,
    motion: { ...recovered.motion, sails: 'furled' as const },
    route: null,
    waypoint: null,
    courseCleared: true,
  });
  let route: VoyageRoute | null = null;
  const { waypoint, route: r } = raw;
  if (waypoint !== null && (!point(waypoint) || tether || !navigable(waypoint, routeCourse(pos, waypoint))))
    return clearCourse();
  if (r !== null) {
    if (!object(r) || !point(r.origin) || waypoint !== null) return clearCourse();
    let stops;
    try {
      stops = readRouteStops(r.stops);
    } catch {
      return clearCourse();
    }
    const { origin, currentIndex, paused, pauseReason } = r;
    if (
      !stops ||
      !between(currentIndex, 0, stops.length - 1) ||
      !Number.isInteger(currentIndex) ||
      stops.some((p, i) => !point(p) || !navigable(p, routeCourse(stops[i - 1] ?? origin, p)))
    )
      return clearCourse();
    const base = { origin, stops, currentIndex };
    if (paused === false && pauseReason === null && !tether) route = { ...base, paused: false, pauseReason: null };
    else {
      const reason = PAUSE_REASONS.find((value) => value === pauseReason);
      if (paused !== true || !reason) return clearCourse();
      route = { ...base, paused: true, pauseReason: reason };
    }
  }
  const braking =
    raw.braking === true &&
    !tether &&
    sails === 'furled' &&
    (!!waypoint || (!!route && !route.paused && route.currentIndex === route.stops.length - 1));
  let propulsion: PilotPropulsion = 'auto';
  if (!braking && (waypoint || (route && !route.paused))) {
    if (raw.propulsion === 'manual') propulsion = 'manual';
    if (raw.propulsion === 'calm' && sails === 'furled' && sweepsOrdered(sweeps)) propulsion = 'calm';
  }
  return { ...recovered, route, waypoint, braking, propulsion };
}
