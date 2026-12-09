/**
 * The ship's own company of birds (docs/wildlife.md §9.10): the few gulls or shearwaters that keep
 * her company at sea. Each bird flies: it has a place, a heading and an airspeed, and every step
 * moves it along its own heading. So its body always points where it is going, whatever the ship
 * does, and it never goes faster than its kind can (shared/data/wildlife/flight.json).
 *
 * - Ship stopped or slow: the birds wheel over a spot fixed in the world, near where she lies.
 * - Under way: they work the wake astern and on the quarters, weaving across it and now and then
 *   peeling off wide. A bird cannot fly slower than its minimum, so over a slow ship it overshoots
 *   and comes round again.
 * - Ship faster than a bird can fly: it drops astern and is gone past `leaveRangeM`. When she
 *   slows it comes back in from astern at `rejoinRangeM`.
 * - Company not wanted (the other kind's waters, the wrong hour or weather): the birds fly off
 *   and are gone past the same range; wanted again, they come in from it. They never appear or
 *   vanish close to.
 *
 * This is local and cosmetic: the company is not scheduled and two clients need not agree on it.
 * It keeps state, and steps it from the frame clock in fixed slices, so a stepped lab replays the
 * same flight. Allocation-free after construction.
 */
import flight from '@shared/data/wildlife/flight.json';
import { boilHash } from '../boil';

export interface FlightSpec {
  readonly maxAirspeedMs: number;
  readonly cruiseMs: number;
  readonly minAirspeedMs: number;
  readonly turnRateRadS: number;
  readonly accelMs2: number;
  readonly heightM: readonly number[];
}

export const COMPANY = flight.company;
export function flightSpec(speciesId: string): FlightSpec | undefined {
  return (COMPANY.species as Readonly<Record<string, FlightSpec>>)[speciesId];
}

const TAU = 2 * Math.PI;
const G = 9.81;
/** The longest slice the flight is stepped in, and the longest gap it is stepped through, seconds. */
const SLICE_SEC = 0.1;
const CATCH_UP_SEC = 5;
/** A ship that moves faster than this between two frames was put somewhere else, metres per second. */
const TELEPORT_MS = 45;
const SHIP_SMOOTH_SEC = 0.6;
/** How far the ship may drift from the spot the birds wheel over before they move to her, metres. */
const ANCHOR_SLACK_M = 150;
const wrap = (a: number): number => a - TAU * Math.round(a / TAU);

/** Floats per bird: x, z, height above the sea, heading, speed, pitch, roll, away (0 or 1). */
const STRIDE = 8;
const X = 0,
  Z = 1,
  UP = 2,
  HEADING = 3,
  SPEED = 4,
  PITCH = 5,
  ROLL = 6,
  AWAY = 7;

export class ShipCompany {
  readonly bird: Float32Array;
  /** Whether the birds are following a ship under way (true) or wheeling over a spot (false). */
  following = false;
  private started = false;
  private lastSec = 0;
  private shipX = 0;
  private shipZ = 0;
  private shipHeading = 0;
  private velX = 0;
  private velZ = 0;
  private anchorX = 0;
  private anchorZ = 0;
  private wanted = true;

  constructor(
    readonly count: number,
    readonly spec: FlightSpec,
    private readonly seed: number,
  ) {
    this.bird = new Float32Array(count * STRIDE);
  }

  x(i: number): number {
    return this.bird[i * STRIDE + X]!;
  }
  z(i: number): number {
    return this.bird[i * STRIDE + Z]!;
  }
  heightM(i: number): number {
    return this.bird[i * STRIDE + UP]!;
  }
  headingRad(i: number): number {
    return this.bird[i * STRIDE + HEADING]!;
  }
  speedMs(i: number): number {
    return this.bird[i * STRIDE + SPEED]!;
  }
  pitch(i: number): number {
    return this.bird[i * STRIDE + PITCH]!;
  }
  roll(i: number): number {
    return this.bird[i * STRIDE + ROLL]!;
  }
  /** Out of sight astern of a ship it could not keep up with. */
  away(i: number): boolean {
    return this.bird[i * STRIDE + AWAY]! > 0;
  }
  /** The ship's speed through the world as the company sees it, metres per second. */
  get shipSpeedMs(): number {
    return Math.hypot(this.velX, this.velZ);
  }

  private rand(i: number, n: number): number {
    return boilHash(this.seed, i, n);
  }
  private between(range: readonly number[], share: number): number {
    return range[0]! + (range[1]! - range[0]!) * share;
  }

  /** Where bird `i` wants to be astern of the ship at `timeSec`: on the wake, weaving, sometimes wide. */
  private station(i: number, timeSec: number, out: { x: number; z: number }): void {
    const fx = Math.sin(this.shipHeading),
      fz = Math.cos(this.shipHeading);
    let astern = this.between(COMPANY.asternM, this.rand(i, 1));
    const period = 9 + 8 * this.rand(i, 2);
    let abeam =
      this.between(COMPANY.weaveM, this.rand(i, 3)) * Math.sin((TAU * timeSec) / period + TAU * this.rand(i, 4));
    // Now and then it peels off wide on one quarter and comes back.
    const every = 25 + 20 * this.rand(i, 5);
    const turn = timeSec / every + this.rand(i, 6);
    if ((turn - Math.floor(turn)) * every < 6) {
      abeam += (boilHash(this.seed, i, 16 + 2 * Math.floor(turn)) < 0.5 ? -1 : 1) * 55;
      astern += 40;
    }
    out.x = this.shipX - fx * astern + fz * abeam;
    out.z = this.shipZ - fz * astern - fx * abeam;
  }

  /** Puts every bird where it would be had it been here all along: used at the start and after a jump. */
  private settle(timeSec: number): void {
    const { spec } = this;
    const speed = this.shipSpeedMs;
    this.following = speed > COMPANY.underWayMs;
    this.anchorX = this.shipX;
    this.anchorZ = this.shipZ;
    const spot = { x: 0, z: 0 };
    for (let i = 0; i < this.count; i++) {
      const o = i * STRIDE,
        b = this.bird;
      b[o + UP] = this.between(spec.heightM, this.rand(i, 7));
      b[o + PITCH] = 0;
      b[o + ROLL] = 0;
      b[o + AWAY] = 0;
      if (!this.wanted) b[o + AWAY] = 1;
      else if (this.following) {
        this.station(i, timeSec, spot);
        b[o + X] = spot.x;
        b[o + Z] = spot.z;
        b[o + HEADING] = Math.atan2(this.velX, this.velZ);
        b[o + SPEED] = Math.min(spec.maxAirspeedMs, Math.max(spec.minAirspeedMs, speed));
        if (speed > spec.maxAirspeedMs) b[o + AWAY] = 1;
      } else {
        const radius = this.between(COMPANY.wheelRadiusM, this.rand(i, 8));
        const bearing = TAU * this.rand(i, 9);
        const sense = this.rand(i, 10) < 0.5 ? -1 : 1;
        b[o + X] = this.anchorX + radius * Math.sin(bearing);
        b[o + Z] = this.anchorZ + radius * Math.cos(bearing);
        b[o + HEADING] = bearing + (sense * Math.PI) / 2;
        b[o + SPEED] = spec.cruiseMs;
      }
    }
  }

  /**
   * Advances the flight to `timeSec` with the ship at (x, z) heading `headingRad`. `wanted` is
   * whether this company belongs here now: when it does not, its birds fly off.
   */
  step(timeSec: number, x: number, z: number, headingRad: number, wanted = true): void {
    this.wanted = wanted;
    if (!this.started) {
      this.started = true;
      this.lastSec = timeSec;
      this.shipX = x;
      this.shipZ = z;
      this.shipHeading = headingRad;
      this.velX = this.velZ = 0;
      this.settle(timeSec);
      return;
    }
    const dt = timeSec - this.lastSec;
    if (dt === 0) return;
    const fromX = this.shipX,
      fromZ = this.shipZ,
      fromHeading = this.shipHeading;
    const moved = Math.hypot(x - fromX, z - fromZ);
    this.lastSec = timeSec;
    this.shipX = x;
    this.shipZ = z;
    this.shipHeading = headingRad;
    if (dt < 0 || dt > CATCH_UP_SEC || moved > 40 + TELEPORT_MS * dt) {
      // The clock or the ship jumped: there is no flight to continue. Keep her speed only if it is one.
      const plausible = dt > 0 && moved <= TELEPORT_MS * dt;
      this.velX = plausible ? (x - fromX) / dt : 0;
      this.velZ = plausible ? (z - fromZ) / dt : 0;
      this.settle(timeSec);
      return;
    }
    const keep = Math.exp(-dt / SHIP_SMOOTH_SEC);
    this.velX = this.velX * keep + ((x - fromX) / dt) * (1 - keep);
    this.velZ = this.velZ * keep + ((z - fromZ) / dt) * (1 - keep);
    const speed = this.shipSpeedMs;
    if (this.following && speed < COMPANY.slowShipMs) {
      this.following = false;
      this.anchorX = x;
      this.anchorZ = z;
    } else if (!this.following && speed > COMPANY.underWayMs) this.following = true;
    if (!this.following && Math.hypot(x - this.anchorX, z - this.anchorZ) > ANCHOR_SLACK_M) {
      this.anchorX = x;
      this.anchorZ = z;
    }
    const slices = Math.ceil(dt / SLICE_SEC),
      h = dt / slices;
    const turnBy = wrap(headingRad - fromHeading);
    for (let s = 1; s <= slices; s++) {
      const share = s / slices;
      this.shipX = fromX + (x - fromX) * share;
      this.shipZ = fromZ + (z - fromZ) * share;
      this.shipHeading = fromHeading + turnBy * share;
      this.fly(timeSec - dt + dt * share, h, speed);
    }
  }

  private readonly spot = { x: 0, z: 0 };

  private fly(timeSec: number, h: number, shipSpeed: number): void {
    const { spec, bird: b, spot } = this;
    for (let i = 0; i < this.count; i++) {
      const o = i * STRIDE;
      if (b[o + AWAY]! > 0) {
        if (!this.wanted || shipSpeed > COMPANY.rejoinBelowShare * spec.maxAirspeedMs) continue;
        // She has slowed: the bird comes back in from astern, flying for her.
        const from = this.shipHeading + Math.PI + (this.rand(i, 11) - 0.5) * (this.following ? 1.2 : TAU);
        b[o + X] = this.shipX + COMPANY.rejoinRangeM * Math.sin(from);
        b[o + Z] = this.shipZ + COMPANY.rejoinRangeM * Math.cos(from);
        b[o + HEADING] = from + Math.PI;
        b[o + SPEED] = spec.maxAirspeedMs;
        b[o + ROLL] = 0;
        b[o + AWAY] = 0;
      }
      const px = b[o + X]!,
        pz = b[o + Z]!;
      let wantX: number, wantZ: number, wantSpeed: number;
      if (!this.wanted) {
        // Off, straight away from her, on the wing it has.
        const d = Math.max(0.01, Math.hypot(px - this.shipX, pz - this.shipZ));
        wantX = (px - this.shipX) / d;
        wantZ = (pz - this.shipZ) / d;
        wantSpeed = spec.cruiseMs;
      } else if (this.following) {
        // Fly with the ship, and close on the station at half the gap a second.
        this.station(i, timeSec, spot);
        wantX = this.velX + 0.5 * (spot.x - px);
        wantZ = this.velZ + 0.5 * (spot.z - pz);
        wantSpeed = Math.hypot(wantX, wantZ);
      } else {
        // Round the spot at its own radius: along the tangent, leaning in or out to hold the ring.
        const radius = this.between(COMPANY.wheelRadiusM, this.rand(i, 8));
        const sense = this.rand(i, 10) < 0.5 ? -1 : 1;
        const rx = px - this.anchorX,
          rz = pz - this.anchorZ;
        const d = Math.max(0.01, Math.hypot(rx, rz));
        const lean = Math.max(-1.5, Math.min(1.5, (radius - d) / 20));
        // Clockwise seen from above is (rz, -rx): heading grows clockwise from north.
        wantX = (sense * rz) / d + (lean * rx) / d;
        wantZ = (-sense * rx) / d + (lean * rz) / d;
        wantSpeed = spec.cruiseMs * (0.88 + 0.24 * this.rand(i, 12));
      }
      wantSpeed = Math.min(spec.maxAirspeedMs, Math.max(spec.minAirspeedMs, wantSpeed));
      const heading = b[o + HEADING]!;
      const turn = Math.max(
        -spec.turnRateRadS * h,
        Math.min(spec.turnRateRadS * h, wrap(Math.atan2(wantX, wantZ) - heading)),
      );
      const speed =
        b[o + SPEED]! + Math.max(-spec.accelMs2 * h, Math.min(spec.accelMs2 * h, wantSpeed - b[o + SPEED]!));
      const next = heading + turn;
      b[o + HEADING] = next;
      b[o + SPEED] = speed;
      b[o + X] = px + Math.sin(next) * speed * h;
      b[o + Z] = pz + Math.cos(next) * speed * h;
      // It banks into the turn it is making and eases its height towards a slow swell of its own.
      const bank = Math.atan(((turn / h) * speed) / G);
      b[o + ROLL] = b[o + ROLL]! + (bank - b[o + ROLL]!) * Math.min(1, 4 * h);
      const level =
        this.between(spec.heightM, this.rand(i, 7)) +
        0.2 * (spec.heightM[1]! - spec.heightM[0]!) * Math.sin(timeSec / (4 + 3 * this.rand(i, 13)) + i);
      const climb = Math.max(-1.5, Math.min(1.5, 0.8 * (level - b[o + UP]!)));
      b[o + UP] = b[o + UP]! + climb * h;
      b[o + PITCH] = Math.atan2(climb, speed);
      if (
        (this.following || !this.wanted) &&
        Math.hypot(b[o + X]! - this.shipX, b[o + Z]! - this.shipZ) > COMPANY.leaveRangeM
      )
        b[o + AWAY] = 1;
    }
  }
}

export const FLYING_FISH = flight.flyingFish;
/** The fastest a flying fish glides, metres per second. */
export const FLYING_FISH_MAX_MS = FLYING_FISH.glideMs[1]!;

export interface FishGlide {
  /** False before the fish leaves the water and after it is back in. */
  out: boolean;
  /** Metres east and north of where the burst began. */
  dx: number;
  dz: number;
  headingRad: number;
  /** Metres above the surface, and the pitch of the path. */
  lift: number;
  pitch: number;
}
export const createFishGlide = (): FishGlide => ({ out: false, dx: 0, dz: 0, headingRad: 0, lift: 0, pitch: 0 });

/**
 * Fish `i` of a burst flushed by the bow, `sinceSec` after the burst began where the ship then lay
 * heading `shipHeadingRad`. Each fish leaves the water ahead of the bow and glides straight through
 * the world, fanning away from her track: its nose is along its path and its speed is its own, not
 * the ship's. A pure function of the burst's number, the fish and the time.
 */
export function flyingFishGlide(
  burst: number,
  i: number,
  sinceSec: number,
  shipHeadingRad: number,
  out: FishGlide,
): FishGlide {
  const side = i % 2 === 0 ? 1 : -1;
  const wait = 0.2 * i + 0.15 * boilHash(burst, i, 1);
  const lasts =
    FLYING_FISH.glideSec[0]! + (FLYING_FISH.glideSec[1]! - FLYING_FISH.glideSec[0]!) * boilHash(burst, i, 2);
  const u = sinceSec - wait;
  out.out = u >= 0 && u < lasts;
  const speed = FLYING_FISH.glideMs[0]! + (FLYING_FISH.glideMs[1]! - FLYING_FISH.glideMs[0]!) * boilHash(burst, i, 3);
  const heading =
    shipHeadingRad +
    side * (FLYING_FISH.fanRad[0]! + (FLYING_FISH.fanRad[1]! - FLYING_FISH.fanRad[0]!) * boilHash(burst, i, 4));
  const ahead = FLYING_FISH.aheadM + 5 * i,
    abeam = side * (3 + 4 * boilHash(burst, i, 5));
  const run = speed * Math.max(0, Math.min(lasts, u));
  out.dx = Math.sin(shipHeadingRad) * ahead + Math.cos(shipHeadingRad) * abeam + Math.sin(heading) * run;
  out.dz = Math.cos(shipHeadingRad) * ahead - Math.sin(shipHeadingRad) * abeam + Math.cos(heading) * run;
  out.headingRad = heading;
  const phase = Math.max(0, Math.min(1, u / lasts));
  out.lift = FLYING_FISH.peakM * Math.sin(Math.PI * phase);
  out.pitch = Math.atan2((FLYING_FISH.peakM * Math.PI * Math.cos(Math.PI * phase)) / lasts, speed);
  return out;
}
