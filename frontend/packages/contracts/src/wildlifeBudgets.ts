import type { QualityPreset } from './model';

export type WildlifeLodKind = 'bird' | 'swimmer' | 'land';

// The planner compares a non-negative camera distance inclusively, including at the origin.
const DISABLED_MESH_RANGE = -1;

export interface WildlifeBudget {
  /** Animals drawn at once, meshes and impostors together. */
  readonly animals: number;
  /** Wildlife draw calls: one per species mesh in use, one for all impostors, one for spray. */
  readonly drawCalls: number;
  /** Full mesh at or below this distance from the camera, metres. A negative range disables it. */
  readonly full: Readonly<Record<WildlifeLodKind, number>>;
  /** Simplified mesh at or below this distance, metres, after the full mesh band. */
  readonly simple: Readonly<Record<WildlifeLodKind, number>>;
  /** Impostors inside this distance; beyond it nothing is drawn. */
  readonly impostor: number;
  /** CPU wave samples per frame, shared by motion and rendering. */
  readonly waveSamples: number;
  /** The part of `waveSamples` motion leaves for the renderer (water level under splashes and blows). */
  readonly renderSamples: number;
}

export const WILDLIFE_BUDGETS: Readonly<Record<QualityPreset, WildlifeBudget>> = {
  low: {
    animals: 40,
    drawCalls: 6,
    full: { bird: 40, swimmer: 120, land: DISABLED_MESH_RANGE },
    simple: { bird: 0, swimmer: 0, land: DISABLED_MESH_RANGE },
    impostor: 800,
    waveSamples: 16,
    renderSamples: 3,
  },
  medium: {
    animals: 120,
    drawCalls: 12,
    full: { bird: 80, swimmer: 250, land: DISABLED_MESH_RANGE },
    simple: { bird: 300, swimmer: 600, land: 160 },
    impostor: 1500,
    waveSamples: 48,
    renderSamples: 8,
  },
  high: {
    animals: 240,
    drawCalls: 20,
    full: { bird: 120, swimmer: 400, land: 80 },
    simple: { bird: 500, swimmer: 1000, land: 320 },
    impostor: 2500,
    waveSamples: 96,
    renderSamples: 16,
  },
};

/** The largest animal cap of any preset: buffers are sized once for it. */
export const MAX_WILDLIFE_ANIMALS = Math.max(...Object.values(WILDLIFE_BUDGETS).map((budget) => budget.animals));

/** All motion queries, including normals and crest look-ahead, fit in this share of the frame. */
export function wildlifeMotionSamples(quality: QualityPreset): number {
  const budget = WILDLIFE_BUDGETS[quality];
  return budget.waveSamples - budget.renderSamples;
}
