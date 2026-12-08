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

/**
 * Floats per animal: world x, y, z (metres; y up, +x east, +z north), heading (radians clockwise
 * from north), pitch (bow/head up positive), roll (starboard/right wing down positive),
 * animation phase (0–1, wraps), state index into POSE_STATES.
 */
export const POSE_STRIDE = 8;

export interface PoseBatch {
  readonly speciesId: string;
  /** Animals written this frame; never more than `capacity`. */
  count: number;
  readonly capacity: number;
  /** Length `capacity * POSE_STRIDE`. */
  readonly data: Float32Array;
}

export function createPoseBatch(speciesId: string, capacity: number): PoseBatch {
  return { speciesId, count: 0, capacity, data: new Float32Array(capacity * POSE_STRIDE) };
}
