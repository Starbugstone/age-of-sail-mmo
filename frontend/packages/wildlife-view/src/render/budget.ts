/**
 * Per-preset wildlife budgets (docs/wildlife.md §9.2, review gate R6) and the planner that enforces
 * them every frame. The caps are code, not guidance: the planner keeps at most `animals` animals and
 * `drawCalls` draws, choosing by species priority, then distance, then arrival order, so the same
 * scene always resolves the same way. Nothing here allocates after construction.
 * Every number is a tuning default to validate by profiling.
 */
import type { QualityPreset, WildlifeBudget, WildlifeLodKind as AnimalKind } from '@aos/contracts';

/** The close level is a Blender-built model (docs/wildlife.md §9.7); a species has one once its file has loaded. */
export const LEVEL_CLOSE = 0;
export const LEVEL_FULL = 1;
export const LEVEL_SIMPLE = 2;
export const LEVEL_IMPOSTOR = 3;
/** Mesh levels a species can have: a batch each. */
export const MESH_LEVELS = 3;

/**
 * The near band: within it an animal is drawn with its close model, metres from the camera. It is
 * 60 m for every kind on every preset that has one, and never wider than the full-mesh distance of
 * the same preset. Low has none: its six draw calls go to the animals in view, not to a second
 * batch for the nearest of them. Medium has none on land, where it draws no full mesh either.
 * Tuning defaults: widen them only on measured cost.
 */
const CLOSE_M = 60;
export const CLOSE_RANGE_M: Readonly<Record<QualityPreset, Readonly<Record<AnimalKind, number>>>> = {
  low: { bird: 0, swimmer: 0, land: 0 },
  medium: { bird: CLOSE_M, swimmer: CLOSE_M, land: 0 },
  high: { bird: CLOSE_M, swimmer: CLOSE_M, land: CLOSE_M },
};

/** Whether a preset draws close models at all: without a near band their files are never asked for. */
export function hasNearBand(quality: QualityPreset): boolean {
  const band = CLOSE_RANGE_M[quality];
  return band.bird > 0 || band.swimmer > 0 || band.land > 0;
}

/**
 * Which level an animal at `distanceM` is drawn at, or -1 when it is out of range. `closeM` is the
 * near band for an animal whose close model is loaded, and 0 otherwise.
 */
export function levelFor(budget: WildlifeBudget, kind: AnimalKind, distanceM: number, closeM = 0): number {
  if (closeM > 0 && distanceM <= closeM) return LEVEL_CLOSE;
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
    this.wanted = new Uint16Array(speciesCount * MESH_LEVELS);
    this.nearest = new Float32Array(speciesCount * MESH_LEVELS);
    this.ranked = new Uint8Array(speciesCount * MESH_LEVELS);
    this.keep = new Uint8Array(speciesCount * MESH_LEVELS);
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

  /**
   * `sprayWanted`: an animal in the plan throws water or casts a shadow. `distantSpray`: something
   * too far to be an animal in the plan still shows spray (a whale's blow on the horizon), so the
   * spray draw may stand alone when no animal is drawn.
   */
  resolve(budget: WildlifeBudget, sprayWanted: boolean, distantSpray = false): void {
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
      const batch = species[i]! * MESH_LEVELS + level[i]!;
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
    const spray = (sprayWanted || distantSpray) && budget.drawCalls >= 2 ? 1 : 0;
    let allowed = budget.drawCalls - spray - (impostors > 0 ? 1 : 0);
    if (meshes > allowed) allowed = Math.max(0, budget.drawCalls - spray - 1);
    const kept = Math.min(meshes, allowed);
    for (let r = 0; r < kept; r++) keep[ranked[r]!] = 1;
    let demoted = 0;
    if (kept < meshes)
      for (let k = 0; k < this.kept; k++) {
        const i = order[k]!;
        if (level[i] !== LEVEL_IMPOSTOR && keep[species[i]! * MESH_LEVELS + level[i]!] === 0) {
          level[i] = LEVEL_IMPOSTOR;
          demoted++;
        }
      }
    const impostorDraw = impostors + demoted > 0 ? 1 : 0;
    // A cap of zero draws nothing at all.
    if (kept + impostorDraw > budget.drawCalls) this.kept = 0;
    // With no animal drawn, a distant blow is the one draw; a cap of one draw allows it too.
    const alone = this.kept === 0 && distantSpray && budget.drawCalls >= 1;
    this.sprayAllowed = alone || (spray === 1 && this.kept > 0);
    this.drawCalls = (this.kept === 0 ? 0 : kept + impostorDraw) + (this.sprayAllowed ? 1 : 0);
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
