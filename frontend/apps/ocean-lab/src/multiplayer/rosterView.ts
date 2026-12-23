/**
 * Which remote ship models to load and dispose of, from the actors the roster still holds.
 * Pure: the Babylon side (remoteFleet.ts) applies the plan. Recomputing it from the roster each
 * time, rather than replaying spawned/departed events, keeps the scene right after a missed event,
 * a failed model load or a cleared roster.
 */
import type { Vec2 } from '@aos/contracts';

/** Hulls the lab can draw. Another id from the server is drawn with the fallback. */
export const DRAWABLE_HULLS = ['hero-merchant', 'lateen-coaster', 'three-mast-trader'] as const;
export const FALLBACK_HULL = 'hero-merchant';
export const fishingActorBase = 1_000_000_000;
export const VISIBLE_RANGE_M = 6000;

export function drawableHull(hullId: string): string {
  return (DRAWABLE_HULLS as readonly string[]).includes(hullId) ? hullId : FALLBACK_HULL;
}

/** Longest captain name drawn; the rest is cut with an ellipsis. */
export const MAX_LABEL_CHARS = 32;

/** Captain name as drawn: control characters removed, whitespace collapsed, length bounded. */
export function captainLabel(name: string): string {
  const clean = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean === '') return 'Unnamed captain';
  const chars = [...clean];
  return chars.length > MAX_LABEL_CHARS ? `${chars.slice(0, MAX_LABEL_CHARS - 1).join('')}…` : clean;
}

export interface WantedShip {
  readonly actorId: number;
  readonly hullId: string;
}

export interface ViewPlan {
  /** Actors to load a model for, with the hull to load. */
  readonly create: WantedShip[];
  /** Actors whose model must go: gone from the roster, or drawn with the wrong hull. */
  readonly dispose: number[];
}

/**
 * `drawn` maps each actor with a model (loaded or loading) to the hull it was loaded with.
 * A hull change disposes of the old model and creates a new one in the same plan.
 */
export function planViews(drawn: ReadonlyMap<number, string>, wanted: readonly WantedShip[]): ViewPlan {
  const create: WantedShip[] = [];
  const dispose: number[] = [];
  const keep = new Set<number>();
  for (const { actorId, hullId } of wanted) {
    if (keep.has(actorId)) continue;
    keep.add(actorId);
    const hull = drawableHull(hullId);
    const current = drawn.get(actorId);
    if (current === hull) continue;
    if (current !== undefined) dispose.push(actorId);
    create.push({ actorId, hullId: hull });
  }
  for (const actorId of drawn.keys()) if (!keep.has(actorId)) dispose.push(actorId);
  return { create, dispose };
}

/** Opacity steps applied to meshes. Changing mesh visibility every frame for a 0.001 change is waste. */
export function quantizedOpacity(opacity: number): number {
  if (!(opacity > 0)) return 0;
  if (opacity >= 1) return 1;
  return Math.round(opacity * 20) / 20;
}

const DISTANT_M = 700;
const LAB_LENS = Math.tan(0.4);
/**
 * Whether a ship is moved this frame. A distant hull moves less than a pixel between frames, so one
 * in three takes its turn. `fov` counts because a spyglass brings a far ship near.
 */
export function takesTurn(actorId: number, frame: number, rangeM: number, fov: number) {
  return (rangeM * Math.tan(fov / 2)) / LAB_LENS < DISTANT_M || (frame + Math.abs(actorId)) % 3 === 0;
}

/** Farther than any hull reaches. */
const ASIDE_M = 60;
/**
 * Behind the camera or well to one side of the picture, given Babylon's planes near, far, left, right,
 * top and bottom. A ship above or below the picture does not count: she can still show in the water.
 */
export function outOfView(planes: readonly { normal: Vec2; d: number }[], { x, z }: Vec2) {
  return [0, 2, 3].some((i) => {
    const side = planes[i];
    return !!side && side.normal.x * x + side.normal.z * z + side.d < -ASIDE_M;
  });
}
