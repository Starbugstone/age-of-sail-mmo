/**
 * What the ship hears of a tuna boil (docs/wildlife.md §8): which drawn boil is nearest, and when
 * one of its fish falling back in may be played as a splash. Pure, so the gating can be unit-tested
 * without Web Audio; the levels themselves are in levels.ts. All numbers are tuning defaults.
 */

/** A boil as the wildlife view posed it this frame (`BoilState` in @aos/wildlife-view). */
export interface DrawnBoil {
  readonly x: number;
  readonly z: number;
  readonly radiusM: number;
  /** 0 when the slot is unused or nothing is drawn. */
  readonly strength: number;
  readonly entryAgeSec: number;
  readonly entryId: number;
  readonly entrySlash: boolean;
}

export interface BoilHeard {
  /** Metres from the listener to the edge of the nearest drawn boil's churned water; `Infinity` with none. */
  distanceM: number;
  /** That boil's strength, 0–1; 0 with none. */
  strength: number;
  /** Its latest fish to fall back in (see `BoilState`). */
  entryAgeSec: number;
  entryId: number;
  entrySlash: boolean;
}

export function createBoilHeard(): BoilHeard {
  return { distanceM: Infinity, strength: 0, entryAgeSec: Infinity, entryId: 0, entrySlash: false };
}

/**
 * Writes the loudest drawn boil for a listener at (x, z) into `out`: no allocation, for the frame
 * loop. Only slots with a strength above 0 count, so with no boil drawn nothing is heard.
 */
export function hearBoils(boils: readonly DrawnBoil[], x: number, z: number, out: BoilHeard): BoilHeard {
  out.distanceM = Infinity;
  out.strength = 0;
  out.entryAgeSec = Infinity;
  out.entryId = 0;
  out.entrySlash = false;
  let best = 0;
  for (let i = 0; i < boils.length; i++) {
    const boil = boils[i]!;
    if (!(boil.strength > 0)) continue;
    const distance = Math.max(0, Math.hypot(boil.x - x, boil.z - z) - boil.radiusM);
    const level = boilLoudness(distance, boil.strength);
    if (out.strength > 0 && level <= best) continue;
    best = level;
    out.distanceM = distance;
    out.strength = boil.strength;
    out.entryAgeSec = boil.entryAgeSec;
    out.entryId = boil.entryId + i * 1e14;
    out.entrySlash = boil.entrySlash;
  }
  return out;
}

/** The boil is first heard from about this far, and is at its full level this close, metres. */
export const BOIL_HEARD_FROM_M = 750;
export const BOIL_FULL_AT_M = 40;

/** 0 at `BOIL_HEARD_FROM_M` and beyond, 1 at `BOIL_FULL_AT_M` and nearer. */
export function boilNearness(distanceM: number): number {
  if (!(distanceM < BOIL_HEARD_FROM_M)) return 0;
  return Math.min(1, (BOIL_HEARD_FROM_M - distanceM) / (BOIL_HEARD_FROM_M - BOIL_FULL_AT_M));
}

/** 0–1: how loud a boil of `strength` is from `distanceM`. Faint at range, rising fast close by. */
export function boilLoudness(distanceM: number, strength: number): number {
  const near = boilNearness(distanceM);
  return Math.max(0, Math.min(1, strength)) * near * near;
}

export interface SplashGate {
  /**
   * Whether to play the splash of the fall `entryId`, `entryAgeSec` old, at `nowSec` on any steady
   * clock. Each fall is offered every frame it lasts and is played at most once; a fall first seen
   * late (a clock jump) is not played; and after a splash none follows for the gap.
   */
  offer(entryId: number, entryAgeSec: number, nowSec: number): boolean;
}

/**
 * Lets through at most one splash per `minGapSec` plus up to `jitterSec` more, drawn afresh each
 * time so that a dense boil does not tick like a clock.
 */
export function createSplashGate(
  minGapSec = 0.55,
  jitterSec = 0.9,
  freshSec = 0.4,
  random: () => number = Math.random,
): SplashGate {
  let lastId = 0;
  let lastAt = -Infinity;
  let gap = 0;
  return {
    offer(entryId, entryAgeSec, nowSec) {
      if (entryId === lastId) return false;
      lastId = entryId;
      if (!(entryAgeSec >= 0 && entryAgeSec <= freshSec)) return false;
      // A clock that went backwards starts the gap again rather than silencing the boil.
      if (nowSec >= lastAt && nowSec - lastAt < gap) return false;
      lastAt = nowSec;
      gap = minGapSec + jitterSec * random();
      return true;
    },
  };
}
