import { clamp, type SailPlan, type ShipPose } from '@aos/contracts';

/** What the captain sees of the ship's answer. The movement rules never read any of it. */
export interface HelmMotion {
  /** Rudder from the helm, -1 port to +1 starboard. */
  rudder: number;
  speedMs: number;
  sails: SailPlan;
  windSpeedMs: number;
}

/** Leaning into the first moment of a turn, before the hull settles outward (buoyancy.ts). */
const LEAN_RAD = 0.03;
const LEAN_FULL_MS = 4;
const LEAN_SETTLE_SEC = 1.3;
/** A sail taking or losing the wind rocks the hull once along its length: radians per second. */
const KICK_RAD_S = 0.045;
const KICK_PERIOD_SEC = 2.6;
const KICK_DECAY_SEC = 1.1;
/** The ship draws ahead of the view while she gathers way, and back towards it as she slows. */
const SURGE_SEC = 2.6;
const SURGE_LEAD_SEC = 2.4;
const MAX_SURGE_M = 7;
const CANVAS: Record<SailPlan, number> = { furled: 0, reefed: 0.55, full: 1 };

const GUST_SPACING_SEC = 17;
const GUST_RISE_SEC = 1.2;
const GUST_FALL_SEC = 6.2;
const GUST_WIND_MS = 4;

const settle = (dtSec: number, seconds: number) => -Math.expm1(-dtSec / seconds);
function ease(t: number) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}
/** The same number for the same gust on every screen, 0 to 1. */
function lot(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Strength of the passing gust, 0 to 1. One about every quarter minute, never on a cue. */
export function gustAt(timeSec: number): number {
  const slot = Math.floor(timeSec / GUST_SPACING_SEC);
  const start = (slot + 0.1 + 0.45 * lot(slot)) * GUST_SPACING_SEC;
  const age = timeSec - start;
  if (age <= 0) return 0;
  const swell = ease(age / GUST_RISE_SEC) * (1 - ease((age - GUST_RISE_SEC) / GUST_FALL_SEC));
  return (0.55 + 0.45 * lot(slot + 0.5)) * swell;
}

/**
 * Turns the helm, the sails and the wind into small motions of the hull and the view, on the same
 * frame as the order. Presentation only and the same alone or on the shared sea. Allocation-free.
 */
export class HelmFeel {
  rollRad = 0;
  pitchRad = 0;
  surgeM = 0;
  /** Passing gust, 0 to 1. */
  gust = 0;
  private readonly pose = {} as { -readonly [K in keyof ShipPose]: ShipPose[K] };
  private rudder = 0;
  private wayMs = 0;
  private canvas = 0;
  private rock = 0;
  private rockRate = 0;
  private fresh = true;

  /** How much harder a gust presses on the sails, for the heel and for the canvas and its sound. */
  get heelGain(): number {
    return 1 + 0.6 * this.gust;
  }
  get windGain(): number {
    return 1 + 0.35 * this.gust;
  }

  /** The hull's pose with these motions added. The result is reused by the next call. */
  apply(pose: ShipPose): ShipPose {
    Object.assign(this.pose, pose);
    this.pose.rollRad += this.rollRad;
    this.pose.pitchRad += this.pitchRad;
    return this.pose;
  }

  step(dtSec: number, timeSec: number, ship: HelmMotion, reducedMotion: boolean): void {
    const canvas = CANVAS[ship.sails];
    if (this.fresh || reducedMotion) {
      this.fresh = false;
      this.rudder = ship.rudder;
      this.wayMs = ship.speedMs;
      this.canvas = canvas;
      this.rollRad = this.pitchRad = this.surgeM = this.gust = this.rock = this.rockRate = 0;
      return;
    }
    this.gust = gustAt(timeSec) * clamp((ship.windSpeedMs - 1.5) / GUST_WIND_MS, 0, 1);

    this.rudder += (ship.rudder - this.rudder) * settle(dtSec, LEAN_SETTLE_SEC);
    this.rollRad = LEAN_RAD * (ship.rudder - this.rudder) * clamp(ship.speedMs / LEAN_FULL_MS, 0, 1);

    this.rockRate += KICK_RAD_S * (canvas - this.canvas) * clamp(ship.windSpeedMs / 7, 0.35, 1.4);
    this.canvas = canvas;
    // The exact motion of a damped swing over this frame, so the rock is the same at any frame rate.
    const w = (2 * Math.PI) / KICK_PERIOD_SEC;
    const decay = Math.exp(-dtSec / KICK_DECAY_SEC);
    const cos = Math.cos(w * dtSec) * decay,
      sin = Math.sin(w * dtSec) * decay;
    const drive = (this.rockRate + this.rock / KICK_DECAY_SEC) / w;
    const rock = this.rock * cos + drive * sin;
    this.rockRate = (drive * cos - this.rock * sin) * w - rock / KICK_DECAY_SEC;
    this.rock = rock;
    this.pitchRad = rock;

    this.wayMs += (ship.speedMs - this.wayMs) * settle(dtSec, SURGE_SEC);
    this.surgeM = clamp((ship.speedMs - this.wayMs) * SURGE_LEAD_SEC, -MAX_SURGE_M, MAX_SURGE_M);
  }
}
