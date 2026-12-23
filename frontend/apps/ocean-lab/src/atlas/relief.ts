import type { ElevationAt } from './coastalDem';
import { clamp01, coverBuilder, pigment, smooth } from './coastalCover';
import { carve, ledge, woodland, type Carving } from './coastalErosion';
import { crags } from './coastalCrags';
import { coastalMesh, horizon, radius, side } from './coastalMesh';
import { bareHabit, habitsAround } from './coastalRegions';
import type { Vec2 } from '@aos/contracts';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import { cityHills, type CityHills } from './cityHills';
import { type Coast, distance, ports } from './geography';
import type { Land, Settlement } from './settlement';
import { districtExtent } from './townStyles';

export { radius, side, step } from './coastalMesh';

export async function loadGrid() {
  const response = await fetch(new URL('./elevation.bin', import.meta.url));
  if (!response.ok || !response.body) throw new Error('Missing elevation grid');
  const bytes = new Uint8Array(
    await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
  );
  if (bytes.length !== 2641 * 1081) throw new Error('Invalid elevation grid');
  return bytes;
}

const { sin, cos, min, max, abs } = Math;
const east = 111320 * cos((manifest.originLat * Math.PI) / 180);
export function elevation(grid: Uint8Array, x: number, z: number) {
  const u = max(0, min(2640, (manifest.originLon + 7 + x / east) * 60));
  const v = max(0, min(1080, (manifest.originLat - 29 + z / 111320) * 60));
  const i = min(2639, Math.floor(u)),
    j = min(1079, Math.floor(v)),
    fx = u - i,
    fz = v - j;
  const k = j * 2641 + i;
  const at = (index: number) => (grid[index]! > 160 ? 0 : (grid[index]! / 2) ** 2);
  return (at(k) * (1 - fx) + at(k + 1) * fx) * (1 - fz) + (at(k + 2641) * (1 - fx) + at(k + 2642) * fx) * fz;
}

interface Quay extends Vec2 {
  rank: number;
  halfWidth: number;
  back: number;
  c: number;
  s: number;
}
/** Ports in 520 m squares: the ground near a quay is levelled for its streets. */
const quays = new Map<string, Quay[]>();
const square = 520;
for (const p of ports) {
  const { halfWidth, back } = districtExtent(p.town.rank);
  const quay = { x: p.x, z: p.z, rank: p.town.rank, halfWidth, back, c: cos(p.headingRad), s: sin(p.headingRad) };
  const i = Math.floor(p.x / square),
    j = Math.floor(p.z / square);
  for (let u = i - 1; u <= i + 1; u++)
    for (let v = j - 1; v <= j + 1; v++) {
      const key = u + ',' + v;
      quays.set(key, [...(quays.get(key) ?? []), quay]);
    }
}
/** The closest quay within 520 m, and the distance to it. */
function nearestQuay(x: number, z: number) {
  let clearance = square,
    nearest: Quay | undefined;
  for (const q of quays.get(Math.floor(x / square) + ',' + Math.floor(z / square)) ?? []) {
    const range = Math.hypot(q.x - x, q.z - z);
    if (range < clearance) {
      nearest = q;
      clearance = range;
    }
  }
  return { clearance, nearest };
}

const raised = new WeakMap<Coast, CityHills>();
/** The hills of the great ports over this coast, worked out once. */
export function hillsOver(coast: Coast) {
  let hills = raised.get(coast);
  if (!hills) raised.set(coast, (hills = cityHills((x, z) => coast.signedDistance(x, z))));
  return hills;
}

/** One point of the land as it is drawn. */
export interface Ground {
  /** Metres above the sea, and metres to the waterline: positive on land. */
  height: number;
  shore: number;
  /** Fall of the surveyed slope to the east and to the north, before gullies and ledges. */
  sx: number;
  sz: number;
  /** -1 in the bed of a gully, 1 on the rib between two. */
  rib: number;
  /** 1 at the head of a cove, -1 on a point. */
  cove: number;
  grove: number;
  ridge: number;
  dry: number;
  /** 0–1: under trees. */
  wood: number;
  /** Metres to the nearest quay within 520 m. */
  clearance: number;
  quay: Quay | undefined;
}
export const bareGround = (): Ground => ({
  height: 0,
  shore: 0,
  sx: 0,
  sz: 0,
  rib: 0,
  cove: 0,
  grove: 0,
  ridge: 0,
  dry: 0,
  wood: 0,
  clearance: square,
  quay: undefined,
});

/** Metres either side of a point over which the slope of the survey is read. */
const lean = 64;
/** Metres out from a point at which the shape of the shoreline is read. */
const bay = 105;

/** Distance to the shoreline between posts 32 m apart, for shapes far wider than that. */
function broadShore(coast: Coast) {
  const cell = 32,
    run = 32;
  const rows = new Map<number, Float32Array>();
  // The coast answers fastest along a line of latitude, so fill a run at a time.
  const post = (i: number, j: number) => {
    const block = Math.floor(i / run),
      key = j * 65536 + block;
    let row = rows.get(key);
    if (!row) {
      if (rows.size > 6000) rows.clear();
      row = Float32Array.from({ length: run }, (_, k) => coast.signedDistance((block * run + k) * cell, j * cell));
      rows.set(key, row);
    }
    return row[i - block * run]!;
  };
  return (x: number, z: number) => {
    const i = Math.floor(x / cell),
      j = Math.floor(z / cell),
      s = x / cell - i,
      t = z / cell - j;
    return (
      (post(i, j) * (1 - s) + post(i + 1, j) * s) * (1 - t) + (post(i, j + 1) * (1 - s) + post(i + 1, j + 1) * s) * t
    );
  };
}
const broad = new WeakMap<Coast, ReturnType<typeof broadShore>>();
export function shoreAround(coast: Coast) {
  let around = broad.get(coast);
  if (!around) broad.set(coast, (around = broadShore(coast)));
  return around;
}

/**
 * Detailed elevation near the coast with ETOPO1 as a fallback, then the gullies, rock beds, sea
 * cliffs, dunes and quay foundations drawn on it. Only dry land is shaped. Every value depends
 * on the chart position alone, so patches and atlas levels agree wherever they overlap.
 */
export function surveyor(center: Vec2, coast: Coast, grid: Uint8Array, dem?: ElevationAt) {
  const hills = hillsOver(coast);
  const habitAt = habitsAround(center, horizon + 2048);
  const habit = bareHabit();
  const carving: Carving = { lift: 0, rib: 0 };
  const around = shoreAround(coast);
  const survey = (x: number, z: number) => dem?.(x, z) ?? elevation(grid, x, z);
  return (x: number, z: number, sets: number, out: Ground) => {
    const d = (out.shore = coast.signedDistance(x, z));
    out.rib = out.cove = out.wood = out.grove = out.ridge = out.dry = out.sx = out.sz = 0;
    if (d <= 0) {
      out.height = max(-80, d * 0.25);
      return out;
    }
    habitAt(x, z, habit, 2);
    const fleck = pigment(0.043 * x + 0.019 * z, 0.043 * z - 0.019 * x);
    const ridge = (out.ridge = pigment(0.0021 * x - 0.0014 * z, 0.0021 * z + 0.0014 * x));
    const grove = (out.grove = 0.78 * pigment(0.006 * x - 0.004 * z, 0.006 * z + 0.004 * x) + 0.22 * fleck);
    // Tilt short runs of contour without inventing peaks. Keep the bend
    // off the first foreshore triangles and apply it in chart coordinates.
    const bend = smooth(12, 65, d);
    const measured = dem?.(
      x,
      z,
      bend * (0.77 * pigment(0.022 * x + 0.008 * z, 0.016 * z - 0.004 * x) + 0.23 * fleck),
      bend * (0.68 * pigment(0.013 * x - 0.017 * z, 0.018 * x + 0.015 * z) - 0.32 * fleck),
    );
    const altitude = measured ?? elevation(grid, x, z);
    out.dry = clamp01((-z - 165000) / 420000 + ridge * 0.14);
    const { clearance, nearest } = nearestQuay(x, z);
    out.clearance = clearance;
    out.quay = nearest;
    const rise = smooth(155, 400, clearance);
    const sx = (out.sx = (rise * (survey(x + lean, z) - survey(x - lean, z))) / (2 * lean));
    const sz = (out.sz = (rise * (survey(x, z + lean) - survey(x, z - lean))) / (2 * lean));
    const slope = Math.sqrt(sx * sx + sz * sz);
    if (d < 170) {
      const bowed = (around(x + bay, z) + around(x - bay, z) + around(x, z + bay) + around(x, z - bay)) / 4 - d;
      out.cove = (smooth(3, 24, bowed) - smooth(3, 24, -bowed)) * (1 - smooth(90, 170, d));
    }
    // A steep shore rises from the sea as a cliff. Coves and low shores keep a ramp.
    const bluff =
      smooth(0.2, 0.5, slope) * habit.craggy * smooth(-0.5, 0.2, pigment(x / 240 - 31, z / 240) - 0.9 * out.cove);
    const ramp =
      min(1, d / (measured === undefined ? 460 : 72)) * (1 - 0.45 * max(0, out.cove) * (1 - smooth(30, 80, d)));
    const weight = ramp + (smooth(5, 36, d) - ramp) * 0.85 * bluff;
    const detail =
      measured === undefined
        ? fleck * min(3, altitude * 0.018) +
          ridge * min(30, altitude * 0.12) +
          sin(x * 0.013 + z * 0.007) * min(6, altitude * 0.04)
        : 0;
    const plain = weight * (max(0, altitude - 0.75) + detail);
    const fade = smooth(16, 95, d) * rise;
    carve(x, z, sx, sz, sets, carving);
    out.rib = carving.rib * fade;
    let inland = max(plain * 0.45, plain + carving.lift * fade);
    if (sets > 1) inland += ledge(x, z, inland, slope, habit.craggy) * smooth(8, 40, d) * rise;
    const marsh = 1 - smooth(1, 7, altitude);
    const dunes = marsh * smooth(4, 26, d) * max(0, 1.14 + 1.25 * grove + 0.5 * fleck + 0.37 * ridge);
    // A low berm behind the foreshore breaks up the uniform shelf on
    // barrier beaches. Keep the whole first triangle at the waterline.
    const berm = smooth(12, 21, d) * (1 - smooth(29, 64, d)) * max(0, 0.64 + 0.76 * fleck - 0.37 * grove);
    const h = (out.height = hills.lift(x, z, min(0.75, d * 0.15) + rise * max(0, inland + dunes + berm), d));
    out.wood =
      woodland(
        x,
        z,
        { height: h, shore: d, slope, rib: out.rib, north: -sz / Math.sqrt(1 + slope * slope), grove },
        habit.wooded,
      ) * rise;
    return out;
  };
}

/** The coast and the height of the dry land as the terrain draws it, without the small
 * dunes and banks: enough to choose where a house or a road can stand. */
export function surveyLand(coast: Coast, grid: Uint8Array, dem: () => ElevationAt | undefined): Land {
  const hills = hillsOver(coast);
  return {
    hills,
    shore: (x, z) => coast.signedDistance(x, z),
    ground(x, z) {
      const d = coast.signedDistance(x, z);
      if (d <= 0) return max(-80, d * 0.25);
      const measured = dem()?.(x, z);
      const altitude = measured ?? elevation(grid, x, z);
      const rise = smooth(155, 400, nearestQuay(x, z).clearance);
      const weight = min(1, d / (measured === undefined ? 460 : 72));
      return hills.lift(x, z, min(0.75, d * 0.15) + rise * weight * max(0, altitude - 0.75), d);
    },
  };
}

/** Keep the woods off the lots, the roads and the walls, and tread the earth around them. */
function clearLots(
  plan: Settlement,
  center: Vec2,
  { built, room, colors }: { built: Uint8Array; room: Uint8Array; colors: Float32Array },
  cover: ReturnType<typeof coverBuilder>,
) {
  const { post, east, north, pitch } = coastalMesh();
  function tread(x: number, z: number, half: number, wear: number) {
    const dx = x - center.x,
      dz = z - center.z,
      range = max(abs(dx), abs(dz));
    if (range > 3072) return;
    const s = pitch[post(dx, dz)]!;
    const reach = half + (s > 8 ? s * 0.5 : 22);
    for (let u = Math.ceil((dx - reach) / s) * s; u <= dx + reach; u += s)
      for (let v = Math.ceil((dz - reach) / s) * s; v <= dz + reach; v += s) {
        const n = post(u, v);
        const gap = Math.hypot(east[n]! - dx, north[n]! - dz) - half;
        if (colors[4 * n]! <= 0) continue;
        if (gap < 5) built[n] = 1;
        else room[n] = min(room[n]!, gap);
        const k = 4 * n + 3;
        const worn = -wear * (1 - smooth(-2, 9, gap));
        // Fields stop at the wall. Bare earth already there stays as bare as it was.
        if (worn < -0.05) colors[k] = min(worn, colors[k]!);
      }
  }
  for (const b of plan.buildings) {
    const farm = b.kind === 'farm' || b.kind === 'fold';
    tread(b.x, b.z, farm ? 15 : 0.5 * Math.hypot(b.w, b.l), b.kind === 'house' ? 0.72 : 0.6);
    const dx = b.x - center.x,
      dz = b.z - center.z;
    if (max(abs(dx), abs(dz)) < radius - 16 && b.kind !== 'boats') cover.district(dx, dz);
  }
  for (const p of plan.taken) tread(p.x, p.z, p.r * 0.8, 0.5);
  for (const { a, b } of plan.curtains)
    for (let t = 0, span = distance(a, b); t <= span; t += 8)
      tread(a.x + ((b.x - a.x) * t) / span, a.z + ((b.z - a.z) * t) / span, 3, 0.5);
  for (const road of plan.roads)
    for (const [i, p] of road.entries()) {
      const q = road[i + 1] ?? p;
      for (const t of [0, 0.5]) tread(p.x + t * (q.x - p.x), p.z + t * (q.z - p.z), 2.4, 0.95);
    }
}

const skySteps = [24, 64, 144, 320, 704, 1536];
export type Terrain = ReturnType<typeof relief>;

/** The land of one patch: heights, slopes, skyline and everything that grows or lies on it. */
export function relief(center: Vec2, coast: Coast, grid: Uint8Array, dem?: ElevationAt, plan?: Settlement) {
  const { east, north, pitch, triangles, post, surface } = coastalMesh();
  const survey = surveyor(center, coast, grid, dem);
  const ground = bareGround();
  const heights = new Float32Array(side * side);
  const cover = coverBuilder(heights);
  const positions = new Float32Array(east.length * 3);
  const normals = new Float32Array(positions.length);
  const colors = new Float32Array(east.length * 4);
  const sky = new Float32Array(colors.length);
  const wood = new Float32Array(east.length);
  /** Posts that carry a building, a road or the quay: nothing grows there. */
  const built = new Uint8Array(east.length);
  const districtSpace = new Uint8Array(east.length);
  for (let n = 0; n < east.length; n++) {
    const dx = east[n]!,
      dz = north[n]!,
      x = center.x + dx,
      z = center.z + dz;
    survey(x, z, 3, ground);
    const { height: h, shore: d, grove, ridge, clearance, quay: nearest } = ground;
    positions[3 * n] = dx;
    positions[3 * n + 2] = dz;
    colors[4 * n] = d;
    if (d > 0) {
      const extent = nearest ? 500 / nearest.rank ** 0.62 : 0;
      // Metres outside the walkable district and its terraces.
      let margin = clearance;
      if (nearest && clearance < 172) {
        const u = x - nearest.x,
          v = z - nearest.z;
        const cross = u * nearest.c - v * nearest.s;
        const along = u * nearest.s + v * nearest.c;
        margin = max(abs(cross) - nearest.halfWidth, along - nearest.back);
      }
      wood[n] = ground.wood;
      // Planting masks travel with the chart, including beyond the tree range.
      colors[n * 4 + 1] = grove;
      colors[n * 4 + 2] = ground.cove;
      colors[n * 4 + 3] =
        smooth(max(164, extent * 0.72), max(230, extent), clearance) *
        smooth(26, 86, d) *
        (1 - smooth(285, 700, h)) *
        (1 - smooth(0.03, 0.46, grove + 0.22 * ridge));
      // Leave the quay pad free even at the edge of a jittered crown.
      if (margin < 12) built[n] = 1;
      // Beyond the rotated mask the 155 m pad bounds every district.
      districtSpace[n] = min(255, clearance < 172 ? max(0, margin) : clearance - 155);
      colors[n * 4 + 3] = colors[n * 4 + 3]! - (1 - smooth(88, 213, clearance));
    }
    positions[3 * n + 1] = h;
    if (n < heights.length) heights[n] = h;
  }

  if (plan) clearLots(plan, center, { built, room: districtSpace, colors }, cover);

  const habitAt = habitsAround(center, horizon),
    habit = bareHabit();
  const rocks = crags(center, {
    shore: (x, z) => coast.signedDistance(center.x + x, center.z + z),
    ground: (x, z) => surface(positions, x, z),
    room: (x, z) => {
      const n = post(x, z);
      return built[n] ? 0 : districtSpace[n]!;
    },
    craggy: (x, z) => habitAt(center.x + x, center.z + z, habit, 1).craggy,
    cove: (x, z) => colors[4 * post(x, z) + 2]!,
  });

  // Smooth normals from actual horizontal spacings, including the shared
  // rim. Bake the skyline in four directions so changes of sun and weather
  // only change material uniforms, never the relief or placement buffers.
  const at = (i: number) => positions[i * 3 + 1]!;
  for (let n = 0; n < east.length; n++) {
    const h = at(n);
    if (h < -12) {
      normals[3 * n + 1] = 1;
      continue;
    }
    const dx = east[n]!,
      dz = north[n]!,
      s = pitch[n]!;
    const l = post(dx - s, dz),
      r = post(dx + s, dz),
      b = post(dx, dz - s),
      t = post(dx, dz + s);
    const sx = (at(r) - at(l)) / (east[r]! - east[l]!);
    const sz = (at(t) - at(b)) / (north[t]! - north[b]!);
    const slope = Math.sqrt(sx * sx + sz * sz);
    const inv = 1 / Math.sqrt(1 + slope * slope);
    normals[n * 3] = -sx * inv;
    normals[n * 3 + 1] = inv;
    normals[n * 3 + 2] = -sz * inv;
    if (h <= 0) continue;
    const k = 4 * n;
    const floor = h + 2;
    for (const reach of skySteps) {
      if (reach < s) continue;
      sky[k] = max(sky[k]!, (at(post(dx + reach, dz)) - floor) / reach);
      sky[k + 1] = max(sky[k + 1]!, (at(post(dx - reach, dz)) - floor) / reach);
      sky[k + 2] = max(sky[k + 2]!, (at(post(dx, dz + reach)) - floor) / reach);
      sky[k + 3] = max(sky[k + 3]!, (at(post(dx, dz - reach)) - floor) / reach);
    }
    const farm = colors[k + 3]! * (built[n] ? 1 : 1 - smooth(0.12, 0.39, slope));
    colors[k + 3] = farm;
    if (built[n] || max(abs(dx), abs(dz)) > 3072) continue;
    const x = center.x + dx,
      z = center.z + dz;
    cover.place({
      habit: habitAt(x, z, habit),
      x,
      z,
      dx,
      dz,
      height: h,
      shore: colors[k]!,
      district: districtSpace[n]!,
      slope,
      sx,
      sz,
      grove: colors[k + 1]!,
      cove: colors[k + 2]!,
      dry: clamp01((-z - 165000) / 420000),
      wood: wood[n]!,
      farm: max(0, farm),
    });
  }

  if (plan)
    for (const t of plan.trees) {
      const dx = t.x - center.x,
        dz = t.z - center.z;
      if (max(abs(dx), abs(dz)) > 3000) continue;
      const y = surface(positions, dx, dz);
      if (y > 0.8) cover.tree(dx, y, dz, t.size, t.seed);
    }

  // A crag loses the sun with the hillside it stands on.
  const cragSky = new Float32Array(4 * rocks.sink.length);
  for (let n = 0; n < rocks.sink.length; n++) {
    const k = 4 * post(rocks.positions[3 * n]!, rocks.positions[3 * n + 2]!);
    cragSky.set(sky.subarray(k, k + 4), 4 * n);
  }

  const faces = new Uint32Array(triangles.length);
  let length = 0;
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i]!,
      b = triangles[i + 1]!,
      c = triangles[i + 2]!;
    if (max(at(a), at(b), at(c)) <= -12) continue;
    faces[length++] = a;
    faces[length++] = b;
    faces[length++] = c;
  }
  return {
    center,
    heights,
    positions,
    normals,
    colors,
    sky,
    indices: faces.subarray(0, length),
    crags: { ...rocks, sky: cragSky },
    ...cover.finish(),
  };
}
