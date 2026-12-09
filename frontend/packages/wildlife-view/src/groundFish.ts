/**
 * Fish on a fishing ground (docs/wildlife.md §9.9): what a crew sees in the water when the ship is
 * on the ground, at any hour and whether or not anyone is fishing. A shoal ground holds pods of big
 * fish cruising a few metres down, each showing a flank near the surface now and then; a reef
 * ground holds small schools milling in place, glinting, and now and then touching the surface.
 *
 * Everything here is a pure function of the ground's id, an index and UTC, so two clients see the
 * same fish, a paused lab shows the same as a running one, and nothing is stored. Nothing leaves
 * the ground's charted circle: `GROUND_REACH` and `groundSpreadM` add up to less than its radius.
 * Cosmetic: the catch does not read any of it. Every number is a tuning default.
 */
import type { QualityPreset, SeaStateId } from '@aos/contracts';
import { boilHash } from './boil';

const TAU = 2 * Math.PI;

/** How a ground's fish are drawn: single big fish in pods, or schools of small ones. */
export type GroundFishForm = 'pelagic' | 'school';

export interface FishGround {
  readonly id: string;
  /** The catalogue species the fish are (shared/data/wildlife/species.json). */
  readonly speciesId: string;
  readonly form: GroundFishForm;
  readonly centre: { readonly x: number; readonly z: number };
  readonly radiusM: number;
}

/** Pods and fish to a pod on a shoal ground, schools on a reef, per preset. */
export const GROUND_FISH: Readonly<
  Record<QualityPreset, { readonly pods: number; readonly perPod: number; readonly schools: number }>
> = {
  low: { pods: 2, perPod: 4, schools: 3 },
  medium: { pods: 3, perPod: 6, schools: 4 },
  high: { pods: 4, perPod: 8, schools: 6 },
};
/** Fish are drawn while the camera is within this of them, metres. */
export const GROUND_FISH_RANGE_M = 420;
/** A school's centre stays within this share of the radius on each axis: 0.877 of it at a corner. */
export const GROUND_REACH = 0.62;
/** Glints over one reef school. */
export const SCHOOL_GLINTS = 3;

/** Cruising speeds, metres per second. */
const POD_MS = 1.6,
  SCHOOL_MS = 0.3;
/** Under reduced motion the clock runs at this rate: a slow drift. */
export const REDUCED_RATE = 0.25;
/** A fish shows its flank for this long, once in each period. */
export const FLASH_SEC = 0.9;
const FLASH_MIN_SEC = 7,
  FLASH_SPAN_SEC = 9;
/** A reef school touches the surface for this long, once in each period. */
export const TOUCH_SEC = 3;
const TOUCH_MIN_SEC = 9,
  TOUCH_SPAN_SEC = 8;
/** How deep a cruising fish swims, metres. */
export const CRUISE_MIN_M = 1.2,
  CRUISE_MAX_M = 4;

/** The ground's own number: every hash below starts from it. */
export function groundSeed(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h | 0;
}

/** How far a fish may be from its school's centre, metres: with `GROUND_REACH` it stays on the ground. */
export function groundSpreadM(radiusM: number): number {
  return Math.min(12, 0.09 * radiusM);
}

/** The clock the fish move on: UTC, slowed under reduced motion. */
export function groundClock(utcSec: number, reducedMotion: boolean): number {
  return reducedMotion ? utcSec * REDUCED_RATE : utcSec;
}

export interface Wander {
  /** Metres east and north of the ground's centre. */
  dx: number;
  dz: number;
  headingRad: number;
}
export const createWander = (): Wander => ({ dx: 0, dz: 0, headingRad: 0 });

/**
 * Where school `s` of a ground is at `clockSec`: two slow sines on each axis, so it quarters the
 * ground without repeating soon and turns smoothly. Never beyond `GROUND_REACH` of the radius on
 * either axis.
 */
export function wander(
  seed: number,
  s: number,
  clockSec: number,
  radiusM: number,
  speedMs: number,
  out: Wander,
): Wander {
  const reach = GROUND_REACH * radiusM;
  const w = speedMs / Math.max(1, reach);
  const a = w * clockSec;
  const p1 = TAU * boilHash(seed, s, 11),
    p2 = TAU * boilHash(seed, s, 12),
    p3 = TAU * boilHash(seed, s, 13),
    p4 = TAU * boilHash(seed, s, 14);
  out.dx = reach * (0.6 * Math.sin(a + p1) + 0.4 * Math.sin(1.7 * a + p2));
  out.dz = reach * (0.6 * Math.cos(0.83 * a + p3) + 0.4 * Math.sin(1.31 * a + p4));
  const vx = 0.6 * Math.cos(a + p1) + 0.68 * Math.cos(1.7 * a + p2),
    vz = -0.498 * Math.sin(0.83 * a + p3) + 0.524 * Math.cos(1.31 * a + p4);
  out.headingRad = Math.atan2(vx, vz);
  return out;
}

export interface GroundFishPose extends Wander {
  /** Metres under the surface. */
  depthM: number;
  /** 0–1: how much of its flank the fish is showing now. */
  flash: number;
}
export const createGroundFishPose = (): GroundFishPose => ({ dx: 0, dz: 0, headingRad: 0, depthM: 0, flash: 0 });

/**
 * Fish `i` of pod `p` on a shoal ground. It follows the pod's own path a little behind the lead
 * fish and to one side, so a pod bends through its turns. Now and then it comes up and rolls: its
 * flank flashes. Under reduced motion it keeps its depth and does not flash.
 */
export function podFish(
  seed: number,
  p: number,
  i: number,
  utcSec: number,
  radiusM: number,
  reducedMotion: boolean,
  out: GroundFishPose,
): GroundFishPose {
  const spread = groundSpreadM(radiusM);
  const key = p * 64 + i;
  const behind = spread * 0.9 * boilHash(seed, key, 21),
    abeam = spread * 0.42 * (2 * boilHash(seed, key, 22) - 1);
  wander(seed, p, groundClock(utcSec, reducedMotion) - behind / POD_MS, radiusM, POD_MS, out);
  out.dx += Math.cos(out.headingRad) * abeam;
  out.dz -= Math.sin(out.headingRad) * abeam;
  const base = CRUISE_MIN_M + (CRUISE_MAX_M - CRUISE_MIN_M) * boilHash(seed, key, 23);
  out.depthM = base + 0.5 * Math.sin(utcSec / (5 + 4 * boilHash(seed, key, 24)) + key);
  out.flash = 0;
  if (!reducedMotion) {
    const period = FLASH_MIN_SEC + FLASH_SPAN_SEC * boilHash(seed, key, 25);
    const turn = utcSec / period + boilHash(seed, key, 26);
    const into = (turn - Math.floor(turn)) * period;
    if (into < FLASH_SEC) {
      out.flash = Math.sin((Math.PI * into) / FLASH_SEC);
      out.depthM += (0.35 - out.depthM) * out.flash;
    }
  }
  return out;
}

export interface ReefSchool extends Wander {
  /** Metres across the school, from its centre. */
  radiusM: number;
  /** 0 while the school keeps down; 0–1 through a touch at the surface. */
  touch: number;
}
export const createReefSchool = (): ReefSchool => ({ dx: 0, dz: 0, headingRad: 0, radiusM: 0, touch: 0 });

/** School `s` on a reef ground: it mills about a slowly moving centre and touches the surface now and then. */
export function reefSchool(
  seed: number,
  s: number,
  utcSec: number,
  radiusM: number,
  reducedMotion: boolean,
  out: ReefSchool,
): ReefSchool {
  wander(seed, s, groundClock(utcSec, reducedMotion), radiusM, SCHOOL_MS, out);
  out.radiusM = Math.min(groundSpreadM(radiusM), 3 + 2.2 * boilHash(seed, s, 31));
  out.touch = 0;
  if (!reducedMotion) {
    const period = TOUCH_MIN_SEC + TOUCH_SPAN_SEC * boilHash(seed, s, 32);
    const turn = utcSec / period + boilHash(seed, s, 33);
    const into = (turn - Math.floor(turn)) * period;
    if (into < TOUCH_SEC) out.touch = Math.max(0.001, into / TOUCH_SEC);
  }
  return out;
}

export interface Glint {
  dx: number;
  dz: number;
  /** 0–1. */
  brightness: number;
}
export const createGlint = (): Glint => ({ dx: 0, dz: 0, brightness: 0 });

/**
 * Glint `k` over a reef school of `schoolRadiusM`: a fish turning its side to the light somewhere
 * new in the school every 0.8 s, brighter while the school is at the surface. Under reduced motion
 * it stays where it is at a steady half brightness.
 */
export function schoolGlint(
  seed: number,
  s: number,
  k: number,
  utcSec: number,
  schoolRadiusM: number,
  touch: number,
  reducedMotion: boolean,
  out: Glint,
): Glint {
  const key = s * 8 + k;
  const clock = reducedMotion ? 0 : utcSec / 0.8 + boilHash(seed, key, 41);
  const turn = Math.floor(clock);
  const reach = 0.85 * schoolRadiusM * Math.sqrt(boilHash(seed, key, 2 * turn + 50)),
    bearing = TAU * boilHash(seed, key, 2 * turn + 51);
  out.dx = reach * Math.sin(bearing);
  out.dz = reach * Math.cos(bearing);
  out.brightness = reducedMotion ? 0.5 : Math.sin(Math.PI * (clock - turn)) * (0.55 + 0.45 * Math.min(1, touch * 4));
  return out;
}

const SEA_CLARITY: Readonly<Record<SeaStateId, number>> = { calm: 1, breeze: 0.8, rough: 0.45, storm: 0.2 };
/** By moonlight the fish are fainter, never gone. */
export const NIGHT_VISIBILITY = 0.3;

/**
 * How well fish under the surface show, 0–1: best under a high sun on a calm sea, less in broken
 * water, least at night. The sun is up from 6 h to 18 h here; the layer's shader adds the fall-off
 * with distance and with a low line of sight.
 */
export function groundFishVisibility(seaState: SeaStateId, timeOfDayHours: number): number {
  const sun = Math.sin((Math.PI * (timeOfDayHours - 6)) / 12);
  const lit = Math.max(0, Math.min(1, sun / 0.5));
  const light = NIGHT_VISIBILITY + (1 - NIGHT_VISIBILITY) * lit * lit * (3 - 2 * lit);
  return SEA_CLARITY[seaState] * light;
}
