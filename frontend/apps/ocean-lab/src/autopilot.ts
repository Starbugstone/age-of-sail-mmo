import {
  angleDelta,
  clamp,
  sweepsOrdered,
  vectorToHeading,
  wrapAngle,
  type HullDefinition,
  type SailPlan,
  type ShipMotionState,
  type Vec2,
  type WindState,
  type WorldQuery,
} from '@aos/contracts';
import movement from '@shared/data/sailing/movement.json';
import {
  currentDraft,
  cruisingYawRate,
  passageTarget,
  polarFactor,
  shallowest,
  VOYAGE_SCALE,
  squatAt,
  stepShip,
  stoppingDistanceM,
  type SailingConditions,
} from '@aos/sailing-model';
import { galeWind } from './windCues';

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

/** Compare speed along the leg, including the distance lost to the zigzag. */
export function passageSpeeds(
  cond: SailingConditions,
  sails: SailPlan,
  bearing: number,
  closeHauled: number,
  distanceM: number,
) {
  const { hull } = cond;
  const angle = Math.abs(angleDelta(cond.wind.fromRad, bearing));
  const direct = passageTarget(cond, sails, polarFactor(hull, angle));
  let tacking = 0;
  if (angle < closeHauled && distanceM > 0) {
    const speed = passageTarget(cond, sails, polarFactor(hull, closeHauled));
    const turn = (2 * closeHauled) / cruisingYawRate(hull, cond.loadFraction);
    const loss = (turn * speed * VOYAGE_SCALE) / Math.min(distanceM, 2 * movement.tackHalfWidthM);
    tacking = (speed * Math.cos(closeHauled)) / (Math.cos(angle) * (1 + loss));
  }
  const mass = 1 + (clamp(cond.loadFraction, 0, 1) * hull.cargoCapacityKg) / hull.massEmptyKg;
  return {
    sailing: Math.max(direct, tacking),
    tack: tacking > direct,
    rowing: hull.rowingSpeedMs / Math.pow(mass, 0.22),
  };
}

/** Look far enough ahead to shed way before a bend. The swept hull is checked independently. */
export function inChannel(world: Pick<WorldQuery, 'signedDistance'> | undefined, from: Vec2, to: Vec2): boolean {
  if (!world?.signedDistance) return false;
  const dx = to.x - from.x,
    dz = to.z - from.z;
  const distance = Math.hypot(dx, dz);
  const reach = Math.min(movement.channelLookAheadM, distance);
  const count = Math.ceil(reach / movement.channelShoreM);
  for (let i = 0; i <= count; i++) {
    const f = count ? (i * reach) / (count * distance) : 0;
    if (world.signedDistance(from.x + dx * f, from.z + dz * f) > -movement.channelShoreM) return true;
  }
  return false;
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

// Opposed sweeps have purchase only in the same confined waters as stepShip.
// Elsewhere keep pulling so the rudder has steerage.
function pivotFirst(ship: ShipMotionState, cond: SailingConditions, course: number): boolean {
  return (
    Math.abs(angleDelta(ship.headingRad, course)) > (movement.channelTurnDeg * Math.PI) / 180 &&
    (cond.world?.signedDistance?.(ship.pos.x, ship.pos.z) ?? -Infinity) > -movement.channelShoreM
  );
}

/** Forecast the turning hull and its run-out in open-water motion; sample clearance at each pose. */
function clearCourse(
  ship: ShipMotionState,
  cond: SailingConditions,
  course: number,
  waypoint: Vec2,
  rowing?: boolean,
  departing = false,
  pivot = false,
): boolean {
  if (!cond.world) return true;
  const draft = currentDraft(cond.hull, cond.loadFraction);
  const deep = { ...cond, world: undefined };
  let forecast = ship;
  // A laden hull needs longer to turn. Limit travel between footprint checks to half a beam.
  const dt = Math.min(1, cond.hull.beamM / (2 * VOYAGE_SCALE * Math.max(ship.speedMs, cond.hull.maxSpeedMs)));
  const horizon = 12 + (2 * (1 + 0.27 * cond.loadFraction)) / cond.hull.maxYawRateRadS;
  for (let t = 0; t < horizon; t += dt) {
    const turning = pivot && pivotFirst(forecast, cond, course);
    forecast = stepShip(
      forecast,
      {
        rudder: helmRudder(forecast.headingRad, forecast.yawRateRadS, course),
        sails: ship.sails,
        rowing: turning ? false : rowing,
      },
      turning ? { ...deep, backOars: true } : deep,
      dt,
    );
    if (!clearAt(forecast, cond, draft)) return false;
    // Shoal drag can tighten the turn relative to the open-water forecast. Keep room for the beam.
    if (departing && cond.world.distanceToLanding) {
      const gap = cond.world.distanceToLanding(forecast.pos.x, forecast.pos.z);
      if (gap < cond.hull.beamM / 2 + 0.25) return false;
    }
    if (
      Math.hypot(forecast.pos.x - waypoint.x, forecast.pos.z - waypoint.z) <
      (rowing === undefined ? arrivalRadiusM(cond.hull, forecast.speedMs) : STOP_RADIUS_M)
    )
      break;
  }
  return true;
}

const STOP_SPEED_MS = movement.stopSpeedMs;
const STOP_RADIUS_M = movement.stopRadiusM;
const SAIL_CHANGE_SEC = movement.sailChangeSec;

export type PilotPropulsion = 'auto' | 'manual' | 'calm';

export interface TackCommand extends AutopilotCommand {
  readonly sails: SailPlan;
  /** Oars for close manoeuvres, slow passages and the final approach. */
  readonly rowing?: boolean;
  readonly unreachable: boolean;
  readonly tack: -1 | 0 | 1;
}

/** One instance per active waypoint. Decisions use simulation seconds and survive gust changes. */
export class TackPlanner {
  private correction?: number;
  private correctUntil = -Infinity;
  private rowUntil = -Infinity;
  private side: -1 | 0 | 1 = 0;
  private since = 0;
  private checkAt = -Infinity;
  private bestDistance = Infinity;
  private lastProgress = 0;
  private avoidUntil = -Infinity;
  private departure: { heading: number; until: number } | null = null;
  private gale = false;
  private channel = false;
  private pulling = false;
  private sailDirect = false;
  private slowerSince?: number;
  private pending: { sails: SailPlan; since: number } | null = null;

  constructor(
    private readonly angle: number,
    private braking = false,
    public propulsion: PilotPropulsion = 'auto',
  ) {}

  get onFinalApproach(): boolean {
    return this.braking;
  }

  get manualSails(): boolean {
    return this.propulsion === 'manual' && !this.braking;
  }

  resumeAutoSails(): void {
    if (!this.manualSails) return;
    this.propulsion = 'auto';
    // Recheck clearance under the new orders next tick. Keep the tack and progress timers.
    this.checkAt = -Infinity;
    this.pending = null;
    this.pulling = false;
    this.slowerSince = undefined;
    this.channel = false;
    this.rowUntil = -Infinity;
  }

  private stalled(distanceM: number, now: number): boolean {
    if (distanceM < this.bestDistance - 5) {
      this.bestDistance = distanceM;
      this.lastProgress = now;
    }
    return now - this.lastProgress > 2 * MAX_TACK_SEC;
  }

  /** Wait out brief gusts and lulls. A safety reef takes effect immediately. */
  private sustained(sails: SailPlan, now: number): boolean {
    if (this.pending?.sails !== sails) this.pending = { sails, since: now };
    return now - this.pending.since >= SAIL_CHANGE_SEC;
  }

  private passageSails(
    ship: ShipMotionState,
    waypoint: Vec2,
    cond: SailingConditions,
    now: number,
    stopDistance: number,
  ): SailPlan {
    const { hull, world, wind } = cond;
    this.gale = galeWind(wind.speedMs, this.gale);
    const bearing = vectorToHeading(waypoint.x - ship.pos.x, waypoint.z - ship.pos.z);
    const speeds = passageSpeeds(cond, this.gale ? 'reefed' : 'full', bearing, this.angle, stopDistance);
    this.channel = inChannel(world, ship.pos, waypoint);
    if (this.channel) this.rowUntil = now + SAIL_CHANGE_SEC;
    this.sailDirect = !speeds.tack;
    // Ignore brief lulls while sailing. Return to sail as soon as it wins again.
    const bestSpeed = Math.max(...hull.polar.speedFactor) * wind.speedMs;
    const calm = bestSpeed < 0.8 * hull.rowingSpeedMs;
    const slower = !calm && this.propulsion !== 'calm' && speeds.sailing < speeds.rowing;
    this.slowerSince = slower ? (this.slowerSince ?? now) : undefined;
    this.pulling =
      now < this.rowUntil ||
      (this.slowerSince !== undefined &&
        (this.pulling || ship.speedMs < STOP_SPEED_MS || now - this.slowerSince >= SAIL_CHANGE_SEC));
    if (this.pulling) {
      this.pending = null;
      this.avoidUntil = -Infinity;
      return 'furled';
    }
    // Compare the best possible point of sail with the sweeps, independent of heading.
    // Both speeds have the same cargo multiplier. A tack through irons is not a calm.
    if (this.propulsion === 'calm') {
      if (bestSpeed <= 1.2 * hull.rowingSpeedMs) this.pending = null;
      else if (this.sustained('reefed', now)) {
        this.propulsion = 'auto';
        return 'reefed';
      }
      return 'furled';
    }
    if (calm) {
      // When taking over from a rowing crew in a calm, keep them pulling.
      if (sweepsOrdered(ship.rowing) || this.sustained('furled', now)) {
        this.propulsion = 'calm';
        return 'furled';
      }
      return 'reefed';
    }
    const landing = world?.distanceToLanding?.(ship.pos.x, ship.pos.z) ?? Infinity;
    // Use top speed so slowing on the last tack cannot trigger a fresh hoist.
    const runOut = stoppingDistanceM({ ...ship, speedMs: hull.maxSpeedMs }, cond, STOP_SPEED_MS);
    const reefAt = runOut + SAIL_CHANGE_SEC * VOYAGE_SCALE * hull.maxSpeedMs;
    if (this.gale || this.departure || landing < 2 * hull.lengthM || stopDistance <= reefAt) {
      this.pending = null;
      return 'reefed';
    }
    return ship.sails === 'full' || this.sustained('full', now) ? 'full' : 'reefed';
  }

  /** Keep the forecast and tack recovery on the same canvas the helm will actually carry. */
  sailLeg(
    ship: ShipMotionState,
    waypoint: Vec2,
    cond: SailingConditions,
    now: number,
    finalStop: boolean,
  ): TackCommand {
    if (now >= this.checkAt && !this.braking && this.propulsion !== 'manual') {
      const distance = finalStop ? Math.hypot(waypoint.x - ship.pos.x, waypoint.z - ship.pos.z) : Infinity;
      const sails = this.passageSails(ship, waypoint, cond, now, distance);
      if (sails !== ship.sails) ship = { ...ship, sails };
    }
    let rowing: boolean | undefined;
    if (this.propulsion === 'calm' || (this.propulsion === 'auto' && this.pulling && ship.sails === 'furled'))
      rowing = true;
    else if (this.propulsion === 'auto' && sweepsOrdered(ship.rowing)) rowing = false;
    return finalStop
      ? this.steerToStop(ship, waypoint, cond, now, rowing)
      : this.steer(ship, waypoint, cond, now, undefined, rowing);
  }

  /** Try the direct course under oars, then the smallest safe offset. */
  private rowClear(
    ship: ShipMotionState,
    waypoint: Vec2,
    cond: SailingConditions,
    bearing: number,
    now: number,
  ): boolean {
    const approach = { ...ship, sails: 'furled' as const };
    const side = angleDelta(bearing, ship.headingRad) < 0 ? -1 : 1;
    for (const offset of [0, 10, -10, 20, -20, 35, -35, 55, -55]) {
      const heading = wrapAngle(bearing + (offset * side * Math.PI) / 180);
      if (clearCourse(approach, cond, heading, waypoint, true, false, true)) {
        this.correction = heading;
        this.correctUntil = now + SAIL_CHANGE_SEC;
        this.side = 0;
        this.pending = null;
        this.avoidUntil = -Infinity;
        this.pulling = true;
        this.rowUntil = now + SAIL_CHANGE_SEC;
        return true;
      }
    }
    return false;
  }

  /** Only fixed final destinations brake. */
  steerToStop(
    ship: ShipMotionState,
    waypoint: Vec2,
    cond: SailingConditions,
    now: number,
    sweepOrder?: boolean,
  ): TackCommand {
    const distanceM = Math.hypot(waypoint.x - ship.pos.x, waypoint.z - ship.pos.z);
    const runOut = stoppingDistanceM(ship, cond, STOP_SPEED_MS);
    if (!this.braking && distanceM > Math.max(STOP_RADIUS_M, runOut)) {
      return this.steer(ship, waypoint, cond, now, 0, sweepOrder);
    }

    // Keep steering while coasting, even if the mark is now inside the no-go sector.
    if (!this.braking) {
      this.braking = true;
      // The final coast takes priority over an earlier rowing correction.
      this.correction = undefined;
      this.checkAt = -Infinity;
    }
    const direct = steerToWaypoint(ship.pos, ship.headingRad, ship.yawRateRadS, waypoint, cond.wind, 0, STOP_RADIUS_M);
    const arrived = direct.arrived && ship.speedMs <= STOP_SPEED_MS && !ship.rowing?.deployment;
    // A turn or shoal drag can shorten the run-out. Close the gap under oars, then ship them again.
    const short = distanceM - runOut;
    // At rest the sweeps restore steerage. Allow one radian of turn per hull length,
    // narrowing back to 15 degrees near the mark so a laden ship cannot circle it.
    const pulling = sweepsOrdered(ship.rowing);
    const maxTurn =
      ship.speedMs <= STOP_SPEED_MS || pulling
        ? clamp(distanceM / cond.hull.lengthM, Math.PI / 12, Math.PI / 4)
        : Math.PI / 12;
    const linedUp = Math.abs(angleDelta(ship.headingRad, direct.bearingRad)) < maxTurn;
    const rowing = !direct.arrived && linedUp && short > (pulling ? 0 : STOP_RADIUS_M);
    const approach = { ...ship, sails: 'furled' as const };
    let unreachable = false;
    if (now >= this.checkAt && !arrived) {
      this.checkAt = now + 1;
      if (now >= this.correctUntil || direct.arrived) this.correction = undefined;
      const course = this.correction ?? direct.courseRad;
      unreachable =
        this.stalled(distanceM, now) ||
        !clearAt({ ...approach, pos: waypoint, speedMs: 0 }, cond, currentDraft(cond.hull, cond.loadFraction)) ||
        (!clearCourse(
          approach,
          cond,
          course,
          waypoint,
          this.correction === undefined ? rowing : true,
          false,
          this.correction !== undefined,
        ) &&
          !(cond.world?.signedDistance && this.rowClear(ship, waypoint, cond, direct.bearingRad, now)));
    }
    const courseRad = this.correction ?? direct.courseRad;
    return {
      ...direct,
      courseRad,
      arrived,
      rudder: direct.arrived ? 0 : helmRudder(ship.headingRad, ship.yawRateRadS, courseRad),
      tack: 0,
      unreachable,
      sails: 'furled',
      rowing: this.correction === undefined ? rowing : !direct.arrived && !pivotFirst(ship, cond, courseRad),
    };
  }

  steer(
    ship: ShipMotionState,
    waypoint: Vec2,
    cond: SailingConditions,
    now: number,
    radius = arrivalRadiusM(cond.hull, ship.speedMs),
    sweepOrder?: boolean,
  ): TackCommand {
    const { wind } = cond;
    if (this.manualSails && this.departure) {
      this.departure = null;
      this.checkAt = -Infinity;
    }
    if ((now >= this.checkAt && now >= this.correctUntil) || this.manualSails) this.correction = undefined;
    const underOars = ship.sails === 'furled' && (sweepOrder ?? sweepsOrdered(ship.rowing));
    const close = this.channel && !this.manualSails;
    const holdDirect = underOars || (!this.manualSails && this.sailDirect);
    if (holdDirect && now >= this.avoidUntil) this.side = 0;
    const direct = steerToWaypoint(
      ship.pos,
      ship.headingRad,
      ship.yawRateRadS,
      waypoint,
      wind,
      holdDirect ? 0 : this.angle,
      close ? Math.min(radius, movement.channelArriveM) : radius,
    );
    const bearingOffset = angleDelta(wind.fromRad, direct.bearingRad);
    const headingSide = angleDelta(wind.fromRad, ship.headingRad) < 0 ? -1 : 1;
    let unreachable = false;
    let rowing = this.departure ? true : sweepOrder;
    // Turn with opposing sweeps first. Pulling immediately would carry the
    // stern around a wide arc and can wedge a departing ship against its quay.
    if (close && !this.departure && pivotFirst(ship, cond, direct.bearingRad)) rowing = false;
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
      // Judge the waypoint at approach speed. Squat at today's cruising
      // speed need not rule out a charted shoal that is safe under oars.
      const endpoint = {
        ...ship,
        pos: waypoint,
        headingRad: direct.bearingRad,
        speedMs: this.manualSails ? ship.speedMs : 0,
      };
      unreachable = !clearAt(endpoint, cond, currentDraft(cond.hull, cond.loadFraction)) || stalled;
      const preferred = this.correction ?? course();
      const departing = this.departure;
      if (departing) {
        this.departure = null;
        rowing = sweepOrder ?? false;
      }
      const pivot = close || this.correction !== undefined;
      if (!unreachable && !clearCourse(ship, cond, preferred, waypoint, pivot ? true : rowing, !!departing, pivot)) {
        this.correction = undefined;
        // A headwind can leave the ship pivoting in place, swinging its stern into the
        // jetty. The 5.3 m gap to the landing exceeds the coaster's beam.
        const alongside =
          !this.manualSails &&
          ship.speedMs < STOP_SPEED_MS &&
          (ship.sails !== 'furled' || sweepOrder) &&
          (cond.world?.distanceToLanding?.(ship.pos.x, ship.pos.z) ?? Infinity) < Math.max(6, cond.hull.beamM);
        const run = departing ?? (alongside ? { heading: ship.headingRad, until: now + 30 } : null);
        if (run && now < run.until && clearCourse(ship, cond, run.heading, waypoint, true, true)) {
          this.departure = run;
          rowing = true;
        } else {
          // A wide tack can take us away from a nearby mark. Keep rowing
          // in a channel, but try the opposite board first when beating.
          const coastal = !this.manualSails && !!cond.world?.signedDistance;
          const tryOars = () => coastal && this.rowClear(ship, waypoint, cond, direct.bearingRad, now);
          const tryBoard = () => {
            if (coastal && underOars) return false;
            const first = this.side === 0 ? headingSide : this.side === 1 ? -1 : 1;
            const candidates: readonly (-1 | 1)[] = [first, first === 1 ? -1 : 1];
            for (const side of candidates) {
              const escape = tackCourse(side);
              if (Math.abs(angleDelta(preferred, escape)) > 1e-6 && clearCourse(ship, cond, escape, waypoint, rowing)) {
                this.side = side;
                this.since = now;
                this.avoidUntil = now + MIN_TACK_SEC;
                return true;
              }
            }
            return false;
          };
          unreachable = direct.mustTack ? !tryBoard() && !tryOars() : !tryOars() && !tryBoard();
        }
      }
    }
    const courseRad = this.correction ?? this.departure?.heading ?? course();
    if (this.correction !== undefined) {
      rowing = !pivotFirst(ship, cond, courseRad);
      ship = { ...ship, sails: 'furled' };
    }
    return {
      ...direct,
      tack: this.side,
      sails: ship.sails,
      courseRad,
      rudder: helmRudder(ship.headingRad, ship.yawRateRadS, courseRad),
      rowing,
      unreachable,
    };
  }
}
