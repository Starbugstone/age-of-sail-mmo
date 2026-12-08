/**
 * Per-preset wildlife budgets (docs/wildlife.md §9.2, review gate R6) and the planner that enforces
 * them every frame. The caps are code, not guidance: the planner keeps at most `animals` animals and
 * `drawCalls` draws, choosing by species priority, then distance, then arrival order, so the same
 * scene always resolves the same way. Nothing here allocates after construction.
 * Every number is a tuning default to validate by profiling.
 */
import type { QualityPreset } from '@aos/contracts';

export type AnimalKind = 'bird' | 'swimmer';

export interface WildlifeBudget {
  /** Animals drawn at once, meshes and impostors together. */
  readonly animals: number;
  /** Wildlife draw calls: one per species mesh in use, one for all impostors, one for spray. */
  readonly drawCalls: number;
  /** Full mesh inside this distance from the camera, metres. */
  readonly full: Readonly<Record<AnimalKind, number>>;
  /** Simplified mesh inside this distance; 0 means the preset goes straight to impostors. */
  readonly simple: Readonly<Record<AnimalKind, number>>;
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
    full: { bird: 40, swimmer: 120 },
    simple: { bird: 0, swimmer: 0 },
    impostor: 800,
    waveSamples: 16,
    renderSamples: 3,
  },
  medium: {
    animals: 120,
    drawCalls: 12,
    full: { bird: 80, swimmer: 250 },
    simple: { bird: 300, swimmer: 600 },
    impostor: 1500,
    waveSamples: 48,
    renderSamples: 8,
  },
  high: {
    animals: 240,
    drawCalls: 20,
    full: { bird: 120, swimmer: 400 },
    simple: { bird: 500, swimmer: 1000 },
    impostor: 2500,
    waveSamples: 96,
    renderSamples: 16,
  },
};

/** The largest animal cap of any preset: buffers are sized once for it. */
export const MAX_ANIMALS = 240;

export const LEVEL_FULL = 0;
export const LEVEL_SIMPLE = 1;
export const LEVEL_IMPOSTOR = 2;

/** Which level an animal at `distanceM` is drawn at, or -1 when it is out of range. */
export function levelFor(budget: WildlifeBudget, kind: AnimalKind, distanceM: number): number {
  if (distanceM <= budget.full[kind]) return LEVEL_FULL;
  if (distanceM <= budget.simple[kind]) return LEVEL_SIMPLE;
  return distanceM <= budget.impostor ? LEVEL_IMPOSTOR : -1;
}

/**
 * One frame's decision. Offer every animal in range with `add`, call `resolve`, then read `order`
 * (the first `kept` entries are the animals to draw) with `level` and `species` for each.
 */
export class DrawPlan {
  /** Candidates offered this frame. */
  count = 0;
  /** Animals to draw: the first `kept` entries of `order`. */
  kept = 0;
  /** Draw calls the plan uses, including the impostor and spray draws. */
  drawCalls = 0;
  sprayAllowed = false;
  /** Offers refused because the candidate pool was full. */
  overflow = 0;
  readonly order: Uint16Array;
  readonly species: Uint8Array;
  readonly source: Uint8Array;
  readonly slot: Uint16Array;
  readonly distance: Float32Array;
  /** Final level per candidate, after draw-call arbitration. */
  readonly level: Uint8Array;
  private readonly key: Float64Array;
  private readonly wanted: Uint16Array;
  private readonly nearest: Float32Array;
  private readonly ranked: Uint8Array;
  private readonly keep: Uint8Array;

  constructor(
    readonly capacity: number,
    private readonly speciesCount: number,
  ) {
    this.order = new Uint16Array(capacity);
    this.species = new Uint8Array(capacity);
    this.source = new Uint8Array(capacity);
    this.slot = new Uint16Array(capacity);
    this.distance = new Float32Array(capacity);
    this.level = new Uint8Array(capacity);
    this.key = new Float64Array(capacity);
    this.wanted = new Uint16Array(speciesCount * 2);
    this.nearest = new Float32Array(speciesCount * 2);
    this.ranked = new Uint8Array(speciesCount * 2);
    this.keep = new Uint8Array(speciesCount * 2);
  }

  reset(): void {
    this.count = 0;
    this.kept = 0;
    this.drawCalls = 0;
    this.overflow = 0;
    this.sprayAllowed = false;
  }

  /** `priority` 0 is kept first. `level` comes from `levelFor`; pass only animals in range. */
  add(species: number, source: number, slot: number, distanceM: number, priority: number, level: number): void {
    if (this.count >= this.capacity) {
      this.overflow++;
      return;
    }
    const i = this.count++;
    this.species[i] = species;
    this.source[i] = source;
    this.slot[i] = slot;
    this.distance[i] = distanceM;
    this.level[i] = level;
    this.key[i] = priority * 1e7 + Math.min(distanceM, 9e6);
    this.order[i] = i;
  }

  resolve(budget: WildlifeBudget, sprayWanted: boolean): void {
    const { order, key, level, species, wanted, nearest, ranked, keep } = this;
    const n = this.count;
    if (n > budget.animals) {
      // Shell sort by (key, arrival): in place, no comparator closure, deterministic on ties.
      for (let gap = n >> 1; gap > 0; gap >>= 1)
        for (let i = gap; i < n; i++) {
          const moved = order[i]!;
          let j = i;
          while (j >= gap) {
            const other = order[j - gap]!;
            if (key[other]! < key[moved]! || (key[other] === key[moved] && other < moved)) break;
            order[j] = other;
            j -= gap;
          }
          order[j] = moved;
        }
    }
    this.kept = Math.min(n, budget.animals);

    wanted.fill(0);
    nearest.fill(Infinity);
    let impostors = 0;
    for (let k = 0; k < this.kept; k++) {
      const i = order[k]!;
      if (level[i] === LEVEL_IMPOSTOR) {
        impostors++;
        continue;
      }
      const batch = species[i]! * 2 + level[i]!;
      wanted[batch] = wanted[batch]! + 1;
      if (this.distance[i]! < nearest[batch]!) nearest[batch] = this.distance[i]!;
    }
    // Rank the mesh batches in use: nearest animal first, then catalogue order.
    let meshes = 0;
    for (let b = 0; b < wanted.length; b++) {
      keep[b] = 0;
      if (wanted[b] === 0) continue;
      let j = meshes++;
      while (j > 0 && nearest[ranked[j - 1]!]! > nearest[b]!) {
        ranked[j] = ranked[j - 1]!;
        j--;
      }
      ranked[j] = b;
    }
    // Spray and the shared impostor draw are reserved first; mesh batches fill what is left, and the
    // farthest ones fall back to impostors.
    const spray = sprayWanted && budget.drawCalls >= 2 ? 1 : 0;
    let allowed = budget.drawCalls - spray - (impostors > 0 ? 1 : 0);
    if (meshes > allowed) allowed = Math.max(0, budget.drawCalls - spray - 1);
    const kept = Math.min(meshes, allowed);
    for (let r = 0; r < kept; r++) keep[ranked[r]!] = 1;
    let demoted = 0;
    if (kept < meshes)
      for (let k = 0; k < this.kept; k++) {
        const i = order[k]!;
        if (level[i] !== LEVEL_IMPOSTOR && keep[species[i]! * 2 + level[i]!] === 0) {
          level[i] = LEVEL_IMPOSTOR;
          demoted++;
        }
      }
    const impostorDraw = impostors + demoted > 0 ? 1 : 0;
    // A cap of zero draws nothing at all.
    if (kept + impostorDraw > budget.drawCalls) this.kept = 0;
    this.sprayAllowed = spray === 1 && this.kept > 0;
    this.drawCalls = this.kept === 0 ? 0 : kept + impostorDraw + spray;
  }
}

/** One per-frame wave-sample allowance, shared by whoever samples the sea for wildlife. */
export class SampleBudget {
  used = 0;
  constructor(public limit: number) {}
  begin(limit: number, alreadyUsed = 0): void {
    this.limit = limit;
    this.used = alreadyUsed;
  }
  /** True when one more sample is allowed; counts it. */
  take(): boolean {
    if (this.used >= this.limit) return false;
    this.used++;
    return true;
  }
}
