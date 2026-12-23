import { nearElevation, radius, step } from './coastalMesh';
import type { Habit } from './coastalRegions';

export const contactSize = 768;
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export function smooth(from: number, to: number, value: number) {
  const t = clamp01((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}

/** Signed, stable even at negative chart coordinates and across tile changes. */
function grain(i: number, j: number) {
  let h = Math.imul(i, 0x1f123bb5) ^ Math.imul(j, 0x5f356495);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) / 2147483648;
}
export function pigment(u: number, v: number) {
  const i = Math.floor(u),
    j = Math.floor(v);
  const a = u - i,
    b = v - j;
  const s = a * a * (3 - 2 * a),
    t = b * b * (3 - 2 * b);
  const first = grain(i, j) * (1 - s) + grain(i + 1, j) * s;
  const second = grain(i, j + 1) * (1 - s) + grain(i + 1, j + 1) * s;
  return first * (1 - t) + second * t;
}

// Two painted variations per species, each paired with a second view of
// the same crown. Keep the order in step with the canopy sheet: the fourth
// row holds the boughs and the bark of the trees built in the round.
export const species = ['olive', 'pine', 'cypress', 'scrub', 'reed', 'grass'] as const;
/** Fifth and sixth rows: whole stands on one profile, palms, and a bank of maquis. */
export const stands = ['pinewood', 'oakwood', 'palm', 'maquis'] as const;
type Species = (typeof species)[number] | (typeof stands)[number];
const sheetTile = (kind: Species) => {
  const stand = (stands as readonly string[]).indexOf(kind);
  return stand < 0 ? 2 * (species as readonly string[]).indexOf(kind) : 16 + 2 * stand;
};

function instances() {
  const tiers = [[], [], []] as number[][];
  return {
    add(
      tier: number,
      x: number,
      y: number,
      z: number,
      span: number,
      height: number,
      angle: number,
      style: number,
      tone: number,
    ) {
      tiers[tier]!.push(x, y, z, span, height, angle, style, tone);
    },
    finish() {
      const counts: number[] = [];
      const data = new Float32Array(tiers.reduce((sum, tier) => sum + tier.length, 0));
      let offset = 0;
      for (const tier of tiers) {
        data.set(tier, offset);
        offset += tier.length;
        counts.push(offset / 8);
      }
      return { data, counts };
    },
  };
}

/** One contact channel per preset, plus the taller crowns that cast a
 * directional shadow. Mipmaps soften the footprints offshore. */
function shade(pixels: Uint8Array, x: number, z: number, metres: number, density: number, tier = 0, canopy = false) {
  const scale = contactSize / (2 * radius);
  const cx = (x + radius) * scale - 0.5,
    cz = (z + radius) * scale - 0.5;
  const span = Math.max(1.2, metres * scale);
  const x0 = Math.max(0, Math.ceil(cx - span)),
    x1 = Math.min(contactSize - 1, Math.floor(cx + span));
  const z0 = Math.max(0, Math.ceil(cz - span)),
    z1 = Math.min(contactSize - 1, Math.floor(cz + span));
  for (let j = z0; j <= z1; j++)
    for (let i = x0; i <= x1; i++) {
      const falloff = 1 - ((i - cx) ** 2 + (j - cz) ** 2) / (span * span);
      if (falloff <= 0) continue;
      const base = 4 * (j * contactSize + i);
      const ink = Math.round(255 * density * falloff * falloff);
      for (let channel = tier; channel < 3; channel++) pixels[base + channel] = Math.max(pixels[base + channel]!, ink);
      if (canopy) pixels[base + 3] = Math.max(pixels[base + 3]!, ink);
    }
}

interface Site {
  // Seed with the absolute coordinates and emit offsets in the current patch.
  x: number;
  z: number;
  dx: number;
  dz: number;
  height: number;
  shore: number;
  district: number;
  slope: number;
  sx: number;
  sz: number;
  grove: number;
  /** 1 at the head of a cove, -1 on a point. */
  cove: number;
  dry: number;
  /** 0–1: under trees. */
  wood: number;
  farm: number;
  habit: Habit;
}

// Keep the finer, closely layered limestone around the Bay of Kotor.
// Mix the two profiles over the outer 8 km in chart space, so crossing a
// patch boundary never changes which bed a rock belongs to.
function fineBedding(x: number, z: number) {
  const east = x - 321000,
    north = z - 497000;
  if (Math.abs(east) >= 24000 || Math.abs(north) >= 24000) return false;
  return (grain(x + 97, z - 557) + 1) * 0.5 >= smooth(16000, 24000, Math.hypot(east, north));
}

export function coverBuilder(heights: Float32Array) {
  const contact = new Uint8Array(contactSize * contactSize * 4);
  const trees = instances(),
    plants = instances(),
    stones = instances();
  return {
    district(x: number, z: number) {
      shade(contact, x, z, 14, 0.9, 0, true);
    },
    /** An orchard tree, planted by hand and not by the lie of the land. */
    tree(x: number, y: number, z: number, size: number, seed: number) {
      const range = Math.max(Math.abs(x), Math.abs(z));
      if (range > 3072) return;
      const height = 8.6 * size,
        span = 1.36 * height;
      const tier = seed < 0.5 ? 0 : seed < 0.8 ? 1 : 2;
      const batch = range < 830 ? trees : plants;
      batch.add(
        tier,
        x,
        y - 0.12 * height,
        z,
        span,
        height,
        6.28 * seed,
        Number(seed * 100 - Math.floor(seed * 100) > 0.5),
        0.9 + 0.2 * seed,
      );
      if (range < radius - step) shade(contact, x, z, 0.8 * span, 0.9, tier);
    },
    place(site: Site) {
      const { x, z, dx, dz, height: h, shore: d, slope, grove, dry, farm, sx, sz, wood, habit } = site;
      const range = Math.max(Math.abs(dx), Math.abs(dz));
      if (range > 3072 || d <= 1.5 || h >= 1700) return;
      const near = range < radius - step;
      const seed = (grain(x + 389, z - 927) + 1) * 0.5;
      const r = (grain(z + 281, x + 91) + 1) * 0.5;
      const tuft = (grain(x - 111, z + 563) + 1) * 0.5;
      const size = 0.64 + 0.75 * tuft;
      const wet = h < 4.8 && d >= 3 && d < 29 && slope < 0.32;
      const rocky = slope > 0.21 || grove < -0.21;
      const pocket = near
        ? smooth(-0.23, 0.29, pigment(x * 0.056 + z * 0.019, z * 0.056 - x * 0.019) + grove * 0.54)
        : 0;
      // Broken limestone shelves follow a contour, with occasional gaps
      // between the exposed beds. Keep the low shore shingle much smaller.
      const bed = near && d > 14 && h > 7 && x % 16 === 0 && z % 16 === 0;
      const fine = bed && fineBedding(x, z);
      const shelf =
        bed &&
        seed <
          (fine ? 0.86 : 0.72) *
            smooth(0.3, 0.64, slope) *
            smooth(-0.16, 0.5, 0.49 - 0.55 * pocket - 0.64 * grove) *
            smooth(fine ? -0.24 : 0.15, fine ? 0.63 : 0.8, Math.sin(0.16 * h + 0.017 * x + 0.009 * z + 1.3 * grove));
      let kind: Species | 'stone';
      let span: number, height: number;
      const orchard = x % 16 === 0 && z % 16 === 0;
      // Trees close over the woods the land is painted with, and stand alone elsewhere.
      const planted =
        orchard &&
        d > 17 &&
        slope < 1.05 &&
        seed < (wood > 0.2 ? 1.15 * wood : 0) + 0.1 * (1 - smooth(0.3, 0.6, slope));
      if (shelf) {
        kind = 'stone';
        span = size * (8 + 6 * r);
        if (!fine) span = Math.min(14, span);
        height = span * (fine ? 0.16 + 0.08 * r : 0.34 + 0.12 * r);
      } else if (near && d < 26 && r < (rocky ? 0.4 : 0.08) * (1 - smooth(6, 26, d)) + 0.3 * (1 - smooth(2, 5, d))) {
        kind = 'stone';
        span = Math.min(0.78 * d, size * (rocky ? 7.3 : 3.6));
        height = span * (0.13 + 0.29 * seed + 0.28 * Math.min(1, slope));
      } else if (near && wet && seed < (0.07 + 0.62 * pocket - 0.18 * dry) * (1 - Math.max(0, site.cove))) {
        kind = 'reed';
        span = (4 + 5 * pocket) * size;
        height = (1.3 + 1.94 * r) * size;
      } else if (
        near &&
        !planted &&
        d > 7 &&
        seed <
          0.05 +
            0.3 * pocket * (1 - smooth(0.6, 1.1, slope)) +
            (0.14 + 0.5 * habit.scrubby) * grove +
            0.3 * habit.scrubby -
            0.1 * dry -
            0.2 * farm -
            0.3 * smooth(0.8, 1.3, slope)
      ) {
        kind = r < 0.36 && slope < 0.63 ? 'grass' : 'scrub';
        span = size * (kind === 'grass' ? 5.5 : 7.4);
        height = size * (kind === 'grass' ? 1.45 : 3.5);
      } else {
        const stand = clamp01(0.3 + 0.7 * grove - 0.3 * dry - 0.38 * farm + habit.wooded);
        const lone = orchard && d > 17 && slope < 0.7 && seed < stand * 0.75 * (1 - smooth(0.35, 0.7, slope));
        if (!(planted || lone) || seed >= 1.2 * (1 - smooth(2300, 3072, range))) return;
        const share = r * (habit.olive + habit.pine + habit.cypress + habit.palm);
        if (range > radius && wood > 0.2 && x % 32 === 0 && z % 32 === 0) {
          // Too far to tell the trees apart: a whole stand on one pair of profiles.
          kind = share < habit.pine ? 'pinewood' : share < habit.pine + habit.palm ? 'palm' : 'oakwood';
          height = size * (kind === 'pinewood' ? 17 : kind === 'palm' ? 12 : 15);
          span = kind === 'palm' ? 0.8 * height : (kind === 'pinewood' ? 1.9 : 2.1) * height;
        } else {
          kind =
            share < habit.cypress
              ? 'cypress'
              : share < habit.cypress + habit.palm
                ? 'palm'
                : share < habit.cypress + habit.palm + habit.olive || farm > 0.38
                  ? 'olive'
                  : 'pine';
          height = size * (kind === 'cypress' ? 15.6 : kind === 'pine' ? 13.4 : kind === 'palm' ? 14 : 8.6);
          span = height * (kind === 'cypress' ? 0.34 : kind === 'pine' ? 1.32 : kind === 'palm' ? 0.62 : 1.46);
        }
      }
      // Only jitter where we can interpolate the actual triangle underneath.
      // Keep the entire footprint clear of the water and quay district.
      // Even if both axes take the maximum offset, the resulting diagonal
      // is shorter than the gap left after reserving the canopy or stone.
      const room = Math.min(d, site.district);
      span = Math.min(span, room * 1.35);
      const offset = near ? Math.min(3.6, (room - span * 0.64) * 0.65) : 0;
      const u = dx + offset * grain(x - 89, z + 7);
      const v = dz + offset * grain(z + 413, x - 13);
      const y = near ? nearElevation(heights, (u + radius) / step, (v + radius) / step) : h;
      if (y <= 0.2) return;
      const accent = grain(x + 23, z + 211);
      const priority = range / 3310 + 0.64 * Math.abs(accent) + (kind === 'reed' || kind === 'grass' ? 0.12 : 0);
      // The paint on the hillside carries the woods: Low stands trees in the near ones only.
      const tier = priority < (planted ? (near ? 0.3 : 0) : 0.58) ? 0 : priority < (planted ? 0.66 : 0.86) ? 1 : 2;
      const angle = shelf ? Math.atan2(-sx, sz) : Math.PI * grain(z + 73, x + 231);
      if (shelf) {
        // A negative depth marks an embedded ledge in the shared rock batch.
        const sink = fine ? 0.37 + 0.12 * r : 0.5 + 0.1 * r;
        const depth = fine ? 0.46 + 0.33 * r : 0.75 + 0.35 * r;
        stones.add(tier, u, y - sink * height, v, span, height, angle, fine ? slope : 0.45 * slope, -depth);
        if (!fine) shade(contact, u, v, 0.7 * span, 0.55, tier);
        return;
      }
      if (kind === 'stone') {
        stones.add(tier, u, y - 0.17 * height, v, span, height, angle, 0.085 * accent, 0.75 + 0.33 * r);
      } else {
        const style = sheetTile(kind) + Number(grain(x - 329, z + 611) > 0);
        const batch = range < 760 && (kind === 'pine' || kind === 'olive') ? trees : plants;
        batch.add(
          tier,
          u,
          y - Math.min(0.7, 0.19 * height),
          v,
          span,
          height,
          angle,
          style,
          0.97 + 0.16 * accent + 0.1 * dry,
        );
      }
      if (!near) return;
      const low = kind === 'grass' || kind === 'reed';
      shade(contact, u, v, (kind === 'stone' ? 1.12 : 0.84) * span, low ? 0.76 : 1, tier, height > 5.5);
      // Break up the waterline in groups. The distance function is
      // 1-Lipschitz. Reserve the entire footprint before placing a neighbour.
      if ((kind !== 'stone' && !low) || tuft < 0.18) return;
      for (const sign of [-1, 1]) {
        if (sign === 1 && tuft < 0.56) continue;
        const scale = sign === 1 ? 0.37 : 0.61;
        const extent = span * scale;
        const a = angle + 0.44 * sign;
        let bx = u + sign * 0.57 * span * Math.cos(a);
        let bz = v + sign * 0.57 * span * Math.sin(a);
        if (Math.hypot(bx - dx, bz - dz) + 0.64 * extent >= room) continue;
        let by = nearElevation(heights, (bx + radius) / step, (bz + radius) / step);
        if (by <= 0.18) continue;
        // Redirect only admitted shingle. Fan the two smaller stones either
        // side of the fall line, inside the original dry, district-free disc.
        if (kind === 'stone' && slope > 0.21) {
          const turn = Math.atan2(-sz, -sx) + sign * (0.18 + 0.16 * r);
          const reach = Math.min(room - 0.64 * extent - 0.08, radius - range - 0.08);
          const tx = dx + reach * Math.cos(turn);
          const tz = dz + reach * Math.sin(turn);
          const ty = nearElevation(heights, (tx + radius) / step, (tz + radius) / step);
          if (ty > 0.18 && ty < by) {
            bx = tx;
            bz = tz;
            by = ty;
          }
        }
        const detail = Math.max(tier, sign === 1 ? 2 : 1);
        const rise = height * scale;
        if (kind === 'stone') stones.add(detail, bx, by - 0.13 * rise, bz, extent, rise, a + 0.27, 0, 1);
        else
          plants.add(
            detail,
            bx,
            by - 0.21 * rise,
            bz,
            extent,
            rise,
            a,
            sheetTile(kind) + Number(sign === 1),
            0.83 + 0.08 * accent,
          );
        shade(contact, bx, bz, 0.87 * extent, 0.8, detail);
      }
    },
    finish() {
      return { contact, trees: trees.finish(), plants: plants.finish(), stones: stones.finish() };
    },
  };
}
