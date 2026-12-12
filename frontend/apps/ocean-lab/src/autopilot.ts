import {
  angleDelta,
  clamp,
  sweepsOrdered,
  vectorToHeading,
  wrapAngle,
  type HullDefinition,
  type ShipMotionState,
  type Vec2,
  type WindState,
} from '@aos/contracts';
import {
  currentDraft,
  passageTarget,
  polarFactor,
  shallowest,
  VOYAGE_SCALE,
  squatAt,
  stepShip,
  stoppingDistanceM,
  type SailingConditions,
} from '@aos/sailing-model';

// Allow two seconds of run-in plus the bow, bounded for slow approaches and fast traffic.
export function arrivalRadiusM(hull: HullDefinition, speedMs: number): number {
  return clamp(hull.lengthM / 2 + 2 * VOYAGE_SCALE * speedMs, 35, 75);
}

export { polarNoGoHalfAngle } from '@aos/sailing-model';

/** Best upwind velocity made good, sampled every tenth of a degree once per hull. */
export function bestUpwindAngle(hull: HullDefinition): number {
  let bestAngle = 0;
  let bestVmg = 0;
  for (let tenth = 0; tenth < 900; tenth++) {
    const angle = (tenth * Math.PI) / 1800;
    const vmg = polarFactor(hull, angle) * Math.cos(angle);
    if (vmg > bestVmg) {
      bestAngle = angle;
      bestVmg = vmg;
    }
  }
  return bestAngle;
}

/** A positive offset puts the wind on the port side. */
export function closeHauledCourse(windFromRad: number, closeHauledAngleRad: number, side: -1 | 1): number {
  return wrapAngle(windFromRad + side * closeHauledAngleRad);
}

export function shouldTack(bearingRad: number, windFromRad: number, closeHauledAngleRad: number): boolean {
  return Math.abs(angleDelta(windFromRad, bearingRad)) < closeHauledAngleRad;
}

export interface AutopilotCommand {
  readonly rudder: number;
  /** Heading the autopilot is holding, including on an upwind leg. */
  readonly courseRad: number;
  readonly bearingRad: number;
  readonly distanceM: number;
  readonly arrived: boolean;
  /** True when the direct bearing lies inside the best upwind course. */
  readonly mustTack: boolean;
}

/**
 * Heading-hold assist towards a waypoint. Steering assistance only; it never changes speed rules.
 * Holds the best upwind course on the current tack when the waypoint is closer to the wind.
 */
export function steerToWaypoint(
  pos: Vec2,
  headingRad: number,
  yawRateRadS: number,
  waypoint: Vec2,
  wind: WindState,
  closeHauledAngleRad: number,
  arrivalRadius: number,
): AutopilotCommand {
  const dx = waypoint.x - pos.x;
  const dz = waypoint.z - pos.z;
  const distanceM = Math.hypot(dx, dz);
  const bearingRad = vectorToHeading(dx, dz);
  const mustTack = shouldTack(bearingRad, wind.fromRad, closeHauledAngleRad);
  let courseRad = bearingRad;
  if (mustTack) {
    // Stay on the tack we are on: the side of the wind the bow currently points to.
    const side = angleDelta(wind.fromRad, headingRad) < 0 ? -1 : 1;
    courseRad = closeHauledCourse(wind.fromRad, closeHauledAngleRad, side);
  }
  const rudder = helmRudder(headingRad, yawRateRadS, courseRad);
  return { rudder, courseRad, bearingRad, distanceM, arrived: distanceM < arrivalRadius, mustTack };
}

function helmRudder(heading: number, yaw: number, course: number): number {
  return clamp(angleDelta(heading, course) * 2.2 - yaw * 4, -1, 1);
}

export const MIN_TACK_SEC = 60 / VOYAGE_SCALE;
export const MAX_TACK_SEC = 900 / VOYAGE_SCALE;

function clearAt(ship: ShipMotionState, cond: SailingConditions, draft: number): boolean {
  const { world, hull } = cond;
  if (!world) return true;
  const { x, z } = ship.pos;
  const b = world.bounds;
  const margin = hull.lengthM / 2;
  if (x < b.minX + margin || x > b.maxX - margin || z < b.minZ + margin || z > b.maxZ - margin) return false;
  const { depth } = shallowest(world, hull, ship.pos, ship.headingRad);
  return depth - draft - squatAt(ship.speedMs, depth, draft) >= 0.25;
}

/** Forecast the turning hull and its run-out in open-water motion; sample clearance at each pose. */
function clearCourse(
  ship: ShipMotionState,
  cond: SailingConditions,
  course: number,
  waypoint: Vec2,
  rowing?: boolean,
): boolean {
  if (!cond.world) return true;
  const draft = currentDraft(cond.hull, cond.loadFraction);
  const deep = { ...cond, world: undefined };
  let forecast = ship;
  // A laden hull needs longer to turn. Limit travel between footprint checks to half a beam.
  const dt = Math.min(1, cond.hull.beamM / (2 * VOYAGE_SCALE * Math.max(ship.speedMs, cond.hull.maxSpeedMs)));
  const horizon = 12 + (2 * (1 + 0.27 * cond.loadFraction)) / cond.hull.maxYawRateRadS;
  for (let t = 0; t < horizon; t += dt) {
    forecast = stepShip(
      forecast,
      { rudder: helmRudder(forecast.headingRad, forecast.yawRateRadS, course), sails: ship.sails, rowing },
      deep,
      dt,
    );
    if (!clearAt(forecast, cond, draft)) return false;
    if (
      Math.hypot(forecast.pos.x - waypoint.x, forecast.pos.z - waypoint.z) <
      (rowing === undefined ? arrivalRadiusM(cond.hull, forecast.speedMs) : STOP_RADIUS_M)
    )
      break;
  }
  return true;
}

const STOP_SPEED_MS = 0.05;
const STOP_RADIUS_M = 5;

export interface TackCommand extends AutopilotCommand {
  /** Defined only on the final approach, with sails furled. */
  readonly rowing?: boolean;
  readonly unreachable: boolean;
  readonly tack: -1 | 0 | 1;
}

/** One instance per active waypoint. Decisions use simulation seconds and survive gust changes. */
export class TackPlanner {
  private side: -1 | 0 | 1 = 0;
  private since = 0;
  private checkAt = -Infinity;
  private bestDistance = Infinity;
  private lastProgress = 0;
  private avoidUntil = -Infinity;

  constructor(
    private readonly angle: number,
    private braking = false,
  ) {}

  get onFinalApproach(): boolean {
    return this.braking;
  }

  private stalled(distanceM: number, now: number): boolean {
    if (distanceM < this.bestDistance - 5) {
      this.bestDistance = distanceM;
      this.lastProgress = now;
    }
    return now - this.lastProgress > 2 * MAX_TACK_SEC;
  }

  /** Only fixed final destinations brake. Fly-by stops and moving targets use steer(). */
  steerToStop(ship: ShipMotionState, waypoint: Vec2, cond: SailingConditions, now: number): TackCommand {
    const distanceM = Math.hypot(waypoint.x - ship.pos.x, waypoint.z - ship.pos.z);
    const runOut = stoppingDistanceM(ship, cond, STOP_SPEED_MS);
    if (!this.braking && distanceM > Math.max(STOP_RADIUS_M, runOut)) {
      return this.steer(ship, waypoint, cond, now, 0);
    }

    // Keep steering while coasting, even if the mark is now inside the no-go sector.
    if (!this.braking) {
      this.braking = true;
      this.checkAt = -Infinity;
    }
    const direct = steerToWaypoint(ship.pos, ship.headingRad, ship.yawRateRadS, waypoint, cond.wind, 0, STOP_RADIUS_M);
    const arrived = direct.arrived && ship.speedMs <= STOP_SPEED_MS && !ship.rowing?.deployment;
    // A turn or shoal drag can shorten the run-out. Close the gap under oars, then ship them again.
    const short = distanceM - runOut;
    // Pulling across the bearing can send a laden ship in circles around a close mark.
    const linedUp = Math.abs(angleDelta(ship.headingRad, direct.bearingRad)) < Math.PI / 12;
    const rowing = !direct.arrived && linedUp && short > (sweepsOrdered(ship.rowing) ? 0 : STOP_RADIUS_M);
    const approach = { ...ship, sails: 'furled' as const };
    let unreachable = false;
    if (now >= this.checkAt && !arrived) {
      this.checkAt = now + 1;
      unreachable =
        this.stalled(distanceM, now) ||
        !clearAt({ ...approach, pos: waypoint }, cond, currentDraft(cond.hull, cond.loadFraction)) ||
        !clearCourse(approach, cond, direct.courseRad, waypoint, rowing);
    }
    return { ...direct, arrived, rudder: direct.arrived ? 0 : direct.rudder, tack: 0, unreachable, rowing };
  }

  steer(
    ship: ShipMotionState,
    waypoint: Vec2,
    cond: SailingConditions,
    now: number,
    radius = arrivalRadiusM(cond.hull, ship.speedMs),
  ): TackCommand {
    const { wind } = cond;
    const underOars = ship.sails === 'furled' && sweepsOrdered(ship.rowing);
    if (underOars && now >= this.avoidUntil) this.side = 0;
    const direct = steerToWaypoint(
      ship.pos,
      ship.headingRad,
      ship.yawRateRadS,
      waypoint,
      wind,
      underOars ? 0 : this.angle,
      radius,
    );
    const bearingOffset = angleDelta(wind.fromRad, direct.bearingRad);
    const headingSide = angleDelta(wind.fromRad, ship.headingRad) < 0 ? -1 : 1;
    let unreachable = false;
    const stalled = this.stalled(direct.distanceM, now);
    const tackCourse = (side: number) => wrapAngle(wind.fromRad + side * this.angle);
    const course = () =>
      this.side === 0 || (now >= this.avoidUntil && !direct.mustTack && bearingOffset * this.side > 0)
        ? direct.bearingRad
        : tackCourse(this.side);
    if (now >= this.checkAt && !direct.arrived) {
      this.checkAt = now + 1;
      if (this.side === 0 && direct.mustTack) {
        this.side = headingSide;
        this.since = now;
      }
      if (this.side !== 0) {
        const dwell = now - this.since;
        const target = passageTarget(cond, ship.sails, polarFactor(cond.hull, this.angle));
        const onLayline = bearingOffset * this.side <= -this.angle;
        if (
          (onLayline && dwell >= MIN_TACK_SEC && ship.speedMs >= 0.8 * target) ||
          (dwell >= MAX_TACK_SEC && (direct.mustTack || onLayline))
        ) {
          this.side = this.side === 1 ? -1 : 1;
          this.since = now;
        }
      }
      const endpoint = { ...ship, pos: waypoint, headingRad: direct.bearingRad };
      unreachable = !clearAt(endpoint, cond, currentDraft(cond.hull, cond.loadFraction)) || stalled;
      const preferred = course();
      if (!unreachable && !clearCourse(ship, cond, preferred, waypoint)) {
        // On a direct reach the safer escape may be a small turn on the current tack.
        const first = this.side === 0 ? headingSide : this.side === 1 ? -1 : 1;
        const candidates: readonly (-1 | 1)[] = [first, first === 1 ? -1 : 1];
        const safe = candidates.find((side) => {
          const escape = tackCourse(side);
          return Math.abs(angleDelta(preferred, escape)) > 1e-6 && clearCourse(ship, cond, escape, waypoint);
        });
        if (safe === undefined) unreachable = true;
        else {
          this.side = safe;
          this.since = now;
          this.avoidUntil = now + MIN_TACK_SEC;
        }
      }
    }
    const courseRad = course();
    return {
      ...direct,
      tack: this.side,
      courseRad,
      rudder: helmRudder(ship.headingRad, ship.yawRateRadS, courseRad),
      unreachable,
    };
  }
}
