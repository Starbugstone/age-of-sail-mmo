import type { QualityPreset, Vec2, WaveSampler, WildlifeEvent, WildlifeSystem, WorldQuery } from '@aos/contracts';

/**
 * Internal seam between `motion/` (positions from events, terrain and the wave sampler) and
 * `render/` (meshes, instancing, animation). Allocation-free: motion writes into reused buffers,
 * render reads them every frame.
 */

/** Behaviour state an animation clip is chosen from. Stored as its index in a pose buffer. */
export const POSE_STATES = [
  'swim',
  'surface',
  'leap',
  'dive',
  'fly',
  'glide',
  'plunge',
  'rest',
  'walk',
  'graze',
] as const;
export type PoseState = (typeof POSE_STATES)[number];

/** Contact of a resting bird. Other animals and flight poses use none. */
export const REST_SURFACE = { none: 0, floating: 1, perched: 2 } as const;
export type RestSurface = (typeof REST_SURFACE)[keyof typeof REST_SURFACE];

/**
 * Floats per animal: world x, y, z (metres; y up, +x east, +z north), heading (radians clockwise
 * from north), pitch (bow/head up positive), roll (starboard/right wing down positive),
 * animation phase (0–1, wraps), state index into POSE_STATES.
 *
 * How `render/` reads them:
 * - y is the moving body's centre. For a grounded animal (including a wading heron or a
 *   hauled-out seal) it is the terrain contact height at its x/z; for a floating bird it is
 *   the water height. Render applies the model's footing from that contact. restSurface
 *   distinguishes a perched bird from a floating one.
 * - Phase is progress from 0 to 1 through `surface` and `plunge` (the breath and the folding wings
 *   are timed from it). In every other state it is free: wing beats and tail strokes run on the
 *   renderer's clocks, and splashes follow the body's height above the sea.
 * - A slot keeps its animal from frame to frame while the group is unchanged: size and timing
 *   offsets are derived from the slot index.
 */
export const POSE_STRIDE = 8;

export interface PoseBatch {
  readonly speciesId: string;
  /** Animals written this frame; never more than `capacity`. */
  count: number;
  readonly capacity: number;
  /** Length `capacity * POSE_STRIDE`. */
  readonly data: Float32Array;
  /** One REST_SURFACE value per slot, written alongside the pose each frame. */
  readonly restSurface: Uint8Array;
  /** Height of each swimmer's sampled wave, shared with the renderer and its spray. */
  readonly waterline: Float32Array;
  /** Sperm whales only. Reconstruct the fluke's entry point even on a stepped frame. */
  readonly diveTracks?: WildlifeEvent['track'][];
}

export function createPoseBatch(speciesId: string, capacity: number): PoseBatch {
  return {
    speciesId,
    count: 0,
    capacity,
    data: new Float32Array(capacity * POSE_STRIDE),
    restSurface: new Uint8Array(capacity),
    waterline: new Float32Array(capacity),
    diveTracks: speciesId === 'sperm-whale' ? new Array<WildlifeEvent['track']>(capacity) : undefined,
  };
}

export interface WildlifeMotionOptions {
  readonly sampler: WaveSampler;
  readonly world: WorldQuery;
  readonly quality: QualityPreset;
  readonly ship: () => {
    readonly pos: Vec2;
    readonly headingRad: number;
    readonly speedMs: number;
    /** Hull footprint for cosmetic swimmers that dive beneath the player. */
    readonly hull?: { readonly lengthM: number; readonly beamM: number };
  };
}

/**
 * A feeding shoal as motion posed it this frame (boil.ts): where the churned water is, how strong
 * (0 when the slot is unused, up to 1 through the middle of the bout), and what is showing.
 */
export interface BoilState {
  x: number;
  /** The sea's height at the centre, metres. */
  y: number;
  z: number;
  radiusM: number;
  strength: number;
  /** Fish breaking the surface now. */
  fish: number;
  /** Birds over or on the patch, and those of them in or on the water. */
  birds: number;
  plunging: number;
  /**
   * The drawn fish that last fell back into the water, for whoever plays its splash: seconds since
   * it went in (`Infinity` when no drawn fish is going under now), a number that is different for
   * every such fall, and whether it was a slash along the surface rather than a leap.
   */
  entryAgeSec: number;
  entryId: number;
  entrySlash: boolean;
}

/**
 * The ship's own gulls as motion drew them this frame, for whoever plays their calls: how many are
 * within `COMPANY_GULLS_HEARD_M` of the camera, and the nearest of those. Birds that are not drawn
 * (flown off, out of their hours or weather, cut by the animal cap) are not counted.
 */
export interface CompanyGulls {
  count: number;
  /** Metres from the camera to the nearest counted gull, and where it is; `Infinity` with none. */
  nearestM: number;
  x: number;
  y: number;
  z: number;
}
/**
 * The animal that last came up to breathe near the camera, for whoever plays it: the same object
 * every frame. `distanceM` is `Infinity` when none is breathing now.
 */
export interface BreathState {
  kind: 'whale' | 'dolphin';
  distanceM: number;
  x: number;
  z: number;
  /** The same animal keeps its number while it stays in view. */
  id: number;
}
/** A drawn gull farther than this from the camera is not counted as heard, metres. Tuning default. */
export const COMPANY_GULLS_HEARD_M = 400;

export interface WildlifeMotion extends Pick<WildlifeSystem, 'update' | 'setEvents' | 'setQuality'> {
  readonly batches: readonly PoseBatch[];
  readonly samplesUsed: number;
  /** Maximum samples motion can use after reserving the renderer’s share. */
  readonly sampleBudget: number;
  readonly animals: number;
  /** Feeding shoals in sight this frame: a fixed set of slots, unused ones at strength 0. */
  readonly boils?: readonly Readonly<BoilState>[];
  /** The ship's gulls drawn this frame near the camera: the same object every frame. */
  readonly companyGulls?: Readonly<CompanyGulls>;
}
