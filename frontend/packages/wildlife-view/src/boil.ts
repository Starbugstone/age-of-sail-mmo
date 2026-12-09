/**
 * A tuna boil (docs/wildlife.md §4 and §8): the shoal drives bait to the surface, fish break through
 * it, and shearwaters and gulls wheel low over the patch and drop on it. Everything here is a pure
 * function of the scheduled event and the clock, so every tab draws the same boil, a paused or
 * stepped lab shows the same frame, and nothing is remembered between frames.
 *
 * `motion/` writes the poses; `render/` reads the same shapes back to raise the splashes without
 * sampling the sea again. All numbers are tuning defaults. Cosmetic only: the catch bonus comes
 * from the schedule, not from anything drawn.
 */
import type { WildlifeBudget, WildlifeEvent } from '@aos/contracts';

const TAU = 2 * Math.PI;

/** Boils motion poses at once; the ocean keeps as many patches of churned water. */
export const BOIL_SLOTS = 4;
/** The boil gathers over its first seconds and breaks up over its last. */
export const BOIL_FADE_SEC = 8;
/** The centre wanders this far from the event's own position, metres. */
export const BOIL_DRIFT_M = 35;
/** Most the churned patch ever measures across, in metres from its centre. */
export const BOIL_MAX_RADIUS_M = 22;

/** One break of the surface lasts this long, from the nose coming out to the tail going under. */
export const BREAK_SEC = 1.3;
/** The fish comes up through the first part of a break, is out until `BREAK_AIR`, and goes down after. */
export const BREAK_RISE = 0.1;
export const BREAK_AIR = 0.75;
/** How far under a break starts and ends, as a fraction of its peak. */
const BREAK_UNDER = 0.6;
/** A leap carries the body's centre this high and this far, metres. */
export const LEAP_PEAK_M = 0.95;
export const LEAP_TRAVEL_M = 3.2;
/** A slash runs along the surface on its side: half the body shows. */
export const SLASH_PEAK_M = 0.2;
export const SLASH_TRAVEL_M = 4;
/** Between breaks, and under reduced motion, the body's centre runs this far under. */
export const BREAK_BASE_M = 0.1;
/** Under reduced motion a fish only rolls its back out, slowly: from this far under, up by this much. */
export const ROLL_SEC = 3;
export const ROLL_DEPTH_M = 0.45;
export const ROLL_PEAK_M = 0.35;
export const ROLL_TRAVEL_M = 1.5;

/** A plunging bird reaches the water at this part of its plunge; the rest is the splash. */
export const PLUNGE_ENTRY = 0.75;
/** A drop: the bird closes on the fish, plunges, sits, then climbs and works back out to its circle. */
const APPROACH_SEC = 2.5;
const PLUNGE_SEC = 1.6;
const SIT_SEC = 1.4;
const RISE_SEC = 1.4;
const OUT_SEC = 3;
const DROP_SEC = APPROACH_SEC + PLUNGE_SEC + SIT_SEC + OUT_SEC;
/** While the boil gathers or breaks up the birds stand off: this much higher, and on a wider circle. */
const STAND_OFF_UP_M = 25;
const STAND_OFF_WIDE = 0.6;

/**
 * How high the birds wheel above the sea at the boil's centre, metres. Rather more than half work
 * low, from `WHEEL_MIN_M` to `WHEEL_LOW_M`, and drop on the fish; the rest tower over them up to
 * `WHEEL_MAX_M`, where a lookout sees them against the sky from a long way off.
 */
export const WHEEL_MIN_M = 3;
export const WHEEL_LOW_M = 10;
export const WHEEL_MAX_M = 32;
const LOW_SHARE = 0.55;

const smooth = (t: number): number => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

/** A number in [0, 1) from three integers: which fish, which leap, which draw. */
export function boilHash(seed: number, a: number, b: number): number {
  let h = Math.imul(seed ^ Math.imul(a + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15) ^ Math.imul(b + 1, 0xc2b2ae35), 0x27d4eb2f);
  h ^= h >>> 13;
  h = Math.imul(h, 0x165667b1);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/** How far across the churned water is, metres from its centre, for a shoal of `count`. */
export function boilRadiusM(count: number): number {
  return Math.min(BOIL_MAX_RADIUS_M, 10 + 0.15 * count);
}

/** 0 outside the bout, 1 through its middle, eased over `BOIL_FADE_SEC` at both ends. */
export function boilStrength(event: WildlifeEvent, utcSec: number): number {
  if (utcSec < event.startUtcSec || utcSec >= event.endUtcSec) return 0;
  return smooth((utcSec - event.startUtcSec) / BOIL_FADE_SEC) * smooth((event.endUtcSec - utcSec) / BOIL_FADE_SEC);
}

/** Fish that may break at once and birds over the boil, for a shoal of `count` under a preset. */
export function boilFish(count: number, budget: WildlifeBudget): number {
  return Math.max(0, Math.min(Math.round(count / 4), Math.floor(budget.animals / 5)));
}
export function boilBirds(count: number, budget: WildlifeBudget): number {
  return Math.max(0, Math.min(Math.max(6, Math.round(count / 3.5)), Math.floor(budget.animals / 4)));
}

/** Where the boil's centre has wandered to from the event's position: a slow figure inside `BOIL_DRIFT_M`. */
export function boilDrift(seed: number, utcSec: number, out: { x: number; z: number }): void {
  const a = TAU * boilHash(seed, 0, 1),
    b = TAU * boilHash(seed, 0, 2);
  out.x += BOIL_DRIFT_M * 0.7 * Math.sin(utcSec / 97 + a);
  out.z += BOIL_DRIFT_M * 0.7 * Math.sin(utcSec / 131 + b);
}

/**
 * Height of a breaking fish's centre above the water at 0–1 through its break, as a fraction of the
 * peak: up and over while it is out, then down under as the tail follows.
 */
export function breakLift(phase: number): number {
  if (phase < BREAK_RISE) return -BREAK_UNDER * (1 - phase / BREAK_RISE);
  return phase < BREAK_AIR
    ? Math.sin((Math.PI * (phase - BREAK_RISE)) / (BREAK_AIR - BREAK_RISE))
    : (-BREAK_UNDER * (phase - BREAK_AIR)) / (1 - BREAK_AIR);
}
/** The rate `breakLift` changes at, per unit of phase. */
function breakClimb(phase: number): number {
  if (phase < BREAK_RISE) return BREAK_UNDER / BREAK_RISE;
  const air = BREAK_AIR - BREAK_RISE;
  return phase < BREAK_AIR
    ? (Math.PI / air) * Math.cos((Math.PI * (phase - BREAK_RISE)) / air)
    : -BREAK_UNDER / (1 - BREAK_AIR);
}

export const FISH_HIDDEN = 0;
export const FISH_LEAP = 1;
export const FISH_SLASH = 2;
export const FISH_ROLL = 3;

export interface FishBreak {
  kind: number;
  /** Metres east and north of the boil's centre. */
  dx: number;
  dz: number;
  /** Metres above the local water surface, for the body's centre. */
  lift: number;
  headingRad: number;
  pitch: number;
  roll: number;
  /** 0–1 through the break. */
  phase: number;
  /** Which of this fish's breaks it is: a whole number that goes up by one with each. */
  cycle: number;
}

export function createFishBreak(): FishBreak {
  return { kind: FISH_HIDDEN, dx: 0, dz: 0, lift: 0, headingRad: 0, pitch: 0, roll: 0, phase: 0, cycle: 0 };
}

/**
 * Fish `i` of the boil at `utcSec`. Each fish breaks on its own period, somewhere new inside the
 * patch each time. `kind` is `FISH_HIDDEN` while it is under. Under reduced motion nothing leaps:
 * a back rolls slowly out and under.
 */
export function fishBreak(
  seed: number,
  i: number,
  utcSec: number,
  radiusM: number,
  reducedMotion: boolean,
  out: FishBreak,
): FishBreak {
  const period = (reducedMotion ? 7 : 2.4) + (reducedMotion ? 5 : 2.4) * boilHash(seed, i, 3);
  const clock = utcSec / period + boilHash(seed, i, 4);
  const cycle = Math.floor(clock);
  const local = (clock - cycle) * period;
  const lasts = reducedMotion ? ROLL_SEC : BREAK_SEC;
  out.cycle = cycle;
  if (local >= lasts) {
    out.kind = FISH_HIDDEN;
    return out;
  }
  const phase = local / lasts;
  // A fresh place and course for every break of every fish.
  const draw = cycle * 8 + 16;
  const reach = radiusM * 0.85 * Math.sqrt(boilHash(seed, i, draw));
  const bearing = TAU * boilHash(seed, i, draw + 1);
  const heading = TAU * boilHash(seed, i, draw + 2);
  let travel: number, peak: number;
  if (reducedMotion) {
    out.kind = FISH_ROLL;
    travel = ROLL_TRAVEL_M;
    peak = ROLL_PEAK_M;
    out.lift = -ROLL_DEPTH_M + peak * Math.sin(Math.PI * phase);
    out.pitch = 0;
    out.roll = 0;
  } else {
    const slash = boilHash(seed, i, draw + 3) < 0.4;
    out.kind = slash ? FISH_SLASH : FISH_LEAP;
    travel = slash ? SLASH_TRAVEL_M : LEAP_TRAVEL_M;
    peak = slash ? SLASH_PEAK_M : LEAP_PEAK_M;
    out.lift = breakHeightM(out.kind, phase);
    // The nose follows the path: up at the start, over at the top, down into the water.
    out.pitch = Math.atan2(peak * breakClimb(phase), travel);
    // A slashing fish lies over on its side, one way or the other, and shows its flank.
    out.roll = slash
      ? (boilHash(seed, i, draw + 4) < 0.5 ? -1.1 : 1.1) * Math.sin(Math.PI * Math.min(1, phase / BREAK_AIR))
      : 0;
  }
  const along = travel * (phase - 0.5);
  out.dx = reach * Math.sin(bearing) + along * Math.sin(heading);
  out.dz = reach * Math.cos(bearing) + along * Math.cos(heading);
  out.headingRad = heading;
  out.phase = phase;
  return out;
}

/**
 * Seconds since a leaping or slashing fish fell back into the water, or -1 while it is still out,
 * under, or only rolling. What a splash is heard from (`BoilState.entryAgeSec`).
 */
export function entryAgeSec(fish: Readonly<FishBreak>): number {
  if ((fish.kind !== FISH_LEAP && fish.kind !== FISH_SLASH) || fish.phase < BREAK_AIR) return -1;
  return (fish.phase - BREAK_AIR) * BREAK_SEC;
}

/** Height of the body's centre above the water for a leap or a slash at `phase`: the renderer's inverse. */
export function breakHeightM(kind: number, phase: number): number {
  return (kind === FISH_SLASH ? SLASH_PEAK_M : LEAP_PEAK_M) * breakLift(phase) - BREAK_BASE_M;
}

export const BIRD_WHEEL = 0;
export const BIRD_PLUNGE = 1;
export const BIRD_SIT = 2;
export const BIRD_RISE = 3;

export interface BoilBird {
  act: number;
  /** Metres east and north of the boil's centre. */
  dx: number;
  dz: number;
  /** Metres above the water; 0 for a bird sitting on it. */
  heightM: number;
  headingRad: number;
  pitch: number;
  roll: number;
  /** 0–1 through a plunge (the water is reached at `PLUNGE_ENTRY`); a free wing clock otherwise. */
  phase: number;
}

export function createBoilBird(): BoilBird {
  return { act: BIRD_WHEEL, dx: 0, dz: 0, heightM: 0, headingRad: 0, pitch: 0, roll: 0, phase: 0 };
}

/**
 * Bird `i` over the boil at `utcSec`. It wheels round the patch at its own radius and height, and
 * on its own period closes on the fish, drops, sits a moment and climbs back out to its circle.
 * Only the birds working low drop; those towering over them keep to their circles.
 * `ageSec` and `leftSec` are the bout's time since its start and until its end: the birds stand
 * off, high and wide, while the boil gathers and as it breaks up, and a bird drops only when its
 * whole drop fits inside the settled boil. On a turn when it does not drop it hangs on the wind
 * for that moment instead.
 * Under reduced motion the birds wheel at half speed and none plunges.
 */
export function boilBird(
  seed: number,
  i: number,
  utcSec: number,
  radiusM: number,
  speedMs: number,
  ageSec: number,
  leftSec: number,
  reducedMotion: boolean,
  out: BoilBird,
): BoilBird {
  const b = i + 101;
  const ring = radiusM * (0.3 + 0.8 * boilHash(seed, b, 0)) + 3;
  // Three birds in four turn the same way: a wheel, with a few crossing it.
  const way = boilHash(seed, b, 2) < 0.75 === boilHash(seed, 0, 5) < 0.5 ? 1 : -1;
  const turnRate = ((reducedMotion ? 0.5 : 1) * speedMs) / ring;
  const period = DROP_SEC + 1.5 + 8 * boilHash(seed, b, 3);
  const clock = utcSec / period + boilHash(seed, b, 4);
  const cycle = Math.floor(clock);
  const local = (clock - cycle) * period;
  const standOff = 1 - smooth(ageSec / BOIL_FADE_SEC) * smooth(leftSec / BOIL_FADE_SEC);
  const descent = PLUNGE_SEC * PLUNGE_ENTRY;
  const enters = APPROACH_SEC + descent,
    sits = APPROACH_SEC + PLUNGE_SEC,
    rises = sits + SIT_SEC,
    back = rises + OUT_SEC;
  // The whole drop of this turn fits inside the settled boil, or the bird does not drop this turn.
  const level = boilHash(seed, b, 1);
  const low = level < LOW_SHARE;
  const drops = low && !reducedMotion && ageSec - local >= BOIL_FADE_SEC && leftSec + local - DROP_SEC >= BOIL_FADE_SEC;
  // Time on the wing: it stops while the bird is in or on the water.
  const winged = reducedMotion
    ? utcSec
    : cycle * (period - (rises - enters)) + Math.min(local, enters) + Math.max(0, local - rises);
  const angle = TAU * boilHash(seed, b, 5) + way * turnRate * winged;
  const wheel =
    (low
      ? WHEEL_MIN_M + ((WHEEL_LOW_M - WHEEL_MIN_M) * level) / LOW_SHARE
      : WHEEL_LOW_M + ((WHEEL_MAX_M - WHEEL_LOW_M) * (level - LOW_SHARE)) / (1 - LOW_SHARE)) +
    STAND_OFF_UP_M * standOff +
    0.5 * Math.sin(utcSec * 0.7 + b);
  let reach = ring * (1 + STAND_OFF_WIDE * standOff),
    inward = 0;
  out.act = BIRD_WHEEL;
  out.heightM = wheel;
  out.pitch = 0;
  out.roll = reducedMotion ? 0 : way * 0.3;
  out.phase = clock - cycle;
  if (drops && local < back) {
    // The point it drops on: inside the patch, a little in from its own circle.
    const target = Math.max(0, Math.min(ring, radiusM * 0.85) - 3 * boilHash(seed, b, cycle * 4 + 16));
    const close = ring - target;
    if (local < APPROACH_SEC) {
      const s = local / APPROACH_SEC;
      reach = ring - close * smooth(s);
      inward = (close * 6 * s * (1 - s)) / APPROACH_SEC;
    } else if (local < rises) {
      reach = target;
      out.roll = 0;
      if (local < enters) {
        // Down onto the fish: slowly over, then fast.
        const s = (local - APPROACH_SEC) / descent;
        out.act = BIRD_PLUNGE;
        out.heightM = wheel * (1 - s * s);
        out.pitch = -Math.min(1.25, Math.atan2((2 * wheel * s) / descent, speedMs));
        out.phase = PLUNGE_ENTRY * s;
      } else if (local < sits) {
        out.act = BIRD_PLUNGE;
        out.heightM = -0.08;
        out.pitch = -0.6;
        out.phase = PLUNGE_ENTRY + ((1 - PLUNGE_ENTRY) * (local - enters)) / (sits - enters);
      } else {
        out.act = BIRD_SIT;
        out.heightM = 0;
      }
    } else {
      const u = (local - rises) / OUT_SEC,
        climb = Math.min(1, (local - rises) / RISE_SEC);
      reach = target + close * smooth(u);
      inward = (-close * 6 * u * (1 - u)) / OUT_SEC;
      if (climb < 1) {
        out.act = BIRD_RISE;
        out.heightM = 0.15 + (wheel - 0.15) * smooth(climb);
        out.pitch = 0.35 * Math.sin(Math.PI * climb);
        out.roll *= climb;
      }
    }
  }
  const sin = Math.sin(angle),
    cos = Math.cos(angle);
  out.dx = reach * sin;
  out.dz = reach * cos;
  // Course: round the ring, turned inward while it closes on the fish and outward as it leaves.
  const round = way * turnRate * reach;
  out.headingRad = Math.atan2(round * cos - inward * sin, -round * sin - inward * cos);
  return out;
}
