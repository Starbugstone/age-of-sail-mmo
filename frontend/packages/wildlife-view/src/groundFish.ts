/**
 * Resident fish (docs/wildlife.md §9.9). Each school turns over a fixed patch of the ground.
 * A ship selects which patches to draw, never where a fish swims. Cosmetic only.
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
  /** Optional fixed schools inside this bounding circle for extended fishing areas. */
  readonly patches?: Patch[];
}

/** Individual fish count against the same budget on both grounds. */
export const GROUND_FISH = {
  low: { schools: 4, perSchool: 9 },
  medium: { schools: 6, perSchool: 19 },
  high: { schools: 9, perSchool: 26 },
} as const satisfies Record<QualityPreset, { schools: number; perSchool: number }>;

export const GROUND_FISH_RANGE_M = 420;
export const REDUCED_RATE = 0.25;

/** The ground's own number: every hash below starts from it. */
export function groundSeed(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h | 0;
}

export interface Patch {
  readonly x: number;
  readonly z: number;
  readonly seed: number;
  readonly reach: number;
}

/**
 * Space the patches around the charted centre, leaving room for a school to turn even at the
 * rim. Stagger the inner nine so the next patch is beyond the fade margin for each preset
 * at the waypoint. Otherwise several equally distant neighbours all but vanish together.
 * Constructed once, bounded even on a larger map.
 */
export function groundPatches(ground: FishGround): Patch[] {
  if (ground.patches) return ground.patches;
  const seed = groundSeed(ground.id);
  const patches: Patch[] = [];
  const reef = ground.form === 'school';
  const reach = Math.min(reef ? 9 : 14, ground.radiusM * 0.33);
  const outer = ground.radiusM - reach - 3;
  const spacing = reef ? 28 : 36;
  const firstRing = Math.min(outer, 61);
  const rings = Math.min(8, Math.round((outer - firstRing) / spacing));
  function addRing(ring: number, radius: number, count: number) {
    const phase = boilHash(seed, ring, 3);
    for (let i = 0; i < count; i++) {
      const key = ring * 64 + i;
      const bearing = TAU * (phase + (i + 0.32 * boilHash(seed, key, 4)) / count);
      const stagger = ring === 0 && i % 3 === 1 ? 12 : 0;
      const r = Math.min(outer, radius + stagger) - Math.min(3, 0.15 * radius) * boilHash(seed, key, 5);
      patches.push({
        x: ground.centre.x + r * Math.sin(bearing),
        z: ground.centre.z + r * Math.cos(bearing),
        seed: seed ^ Math.imul(key, 0x9e3779b1),
        reach,
      });
    }
  }
  addRing(0, 22, 6);
  addRing(1, 46, 3);
  for (let i = 0; i <= rings; i++) {
    const radius = firstRing + ((outer - firstRing) * i) / Math.max(1, rings);
    addRing(i + 2, radius, Math.min(52, Math.round((TAU * radius) / spacing)));
  }
  return patches;
}

/** Keep one extra neighbour so the last school fades to zero before it changes places. */
export class NearbySchools {
  private readonly order = new Uint16Array(GROUND_FISH.high.schools + 1);
  private readonly distance = new Float64Array(this.order.length);
  count = 0;

  constructor(private readonly patches: readonly Patch[]) {}

  select(x: number, z: number, limit: number): void {
    this.distance.fill(Infinity);
    this.count = Math.min(this.patches.length, limit);
    for (let i = 0; i < this.patches.length; i++) {
      const p = this.patches[i]!;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d >= this.distance[limit]!) continue;
      let j = limit;
      while (j > 0 && d < this.distance[j - 1]!) {
        this.order[j] = this.order[j - 1]!;
        this.distance[j] = this.distance[j - 1]!;
        j--;
      }
      this.distance[j] = d;
      this.order[j] = i;
    }
  }

  patch(i: number): Patch {
    return this.patches[this.order[i]!]!;
  }

  fade(i: number): number {
    return Math.min(1, (Math.sqrt(this.distance[this.count]!) - Math.sqrt(this.distance[i]!)) / 9);
  }
}

export const createGroundFishPose = () => ({
  dx: 0,
  dz: 0,
  headingRad: 0,
  lengthM: 0,
  depthM: 0,
  flash: 0,
  tail: 0,
});
export type GroundFishPose = ReturnType<typeof createGroundFishPose>;

/**
 * A ribbon of fish banks around a patch in loose formation. Slightly different lanes, a travelling
 * bend and a staggered roll let the school turn silver in waves. Heading follows the tangent.
 */
export function schoolFish(
  patch: Patch,
  reef: boolean,
  i: number,
  utcSec: number,
  reduced: boolean,
  out: GroundFishPose,
): GroundFishPose {
  const { seed, reach } = patch;
  const t = reduced ? utcSec * REDUCED_RATE : utcSec;
  const way = boilHash(seed, 0, 10) < 0.5 ? -1 : 1;
  const speed = (reef ? 0.15 : 0.21) + 0.05 * boilHash(seed, 0, 11);
  const along = (((i * 0.618034) % 1) - 0.5) * 1.95 + 0.12 * boilHash(seed, i, 12);
  const lane = 0.34 + 0.58 * boilHash(seed, i, 13);
  const bend = 0.66 * t + 2.3 * along;
  const radius = reach * (lane + 0.06 * Math.sin(bend));
  const angle = TAU * boilHash(seed, 0, 14) + way * (speed * t + along + 0.1 * Math.sin(bend));
  out.dx = radius * Math.sin(angle);
  out.dz = radius * Math.cos(angle);
  out.headingRad = angle + way * Math.atan2(radius * (speed + 0.066 * Math.cos(bend)), reach * 0.0396 * Math.cos(bend));
  out.lengthM = reef ? 1.1 + 0.65 * boilHash(seed, i, 15) : 2.35 + 0.9 * boilHash(seed, i, 15);
  out.tail = reduced ? 0 : Math.sin(t * (6 + 2 * boilHash(seed, i, 16)) + i);
  // One travelling wave spans the whole ribbon. Even the shorter Low school always has a
  // few fish coming up while the leaders are diving again.
  const roll =
    t / (7 + 4 * boilHash(seed, 0, 17)) + boilHash(seed, 0, 18) + along * 0.5 + 0.075 * boilHash(seed, i, 19);
  const into = (roll - Math.floor(roll)) / 0.39;
  out.flash = reduced || into >= 1 ? 0 : Math.sin(Math.PI * into) ** 2;
  const cruise = 0.95 + 2.1 * boilHash(seed, i, 20) + 0.26 * Math.sin(bend);
  out.depthM = cruise + (0.25 - cruise) * out.flash;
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
