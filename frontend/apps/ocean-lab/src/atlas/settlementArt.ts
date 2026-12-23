import type { Vec2 } from '@aos/contracts';
import { Masonry, type PackedMasonry } from '../port/masonry';
import { horizon, nearElevation, radius, step } from './coastalMesh';
import { bare, coat, roofCoat, stoneCoat } from './facadePaint';
import { distance, ports } from './geography';
import { outerQuay } from './outerQuay';
import type { PointOfInterest } from './pointsOfInterest';
import { portMoment } from './portMoments';
import { bustle, crisisQuay } from './crisis/crisisQuay';
import type { Trouble } from './crisis/crisisRules';
import { dressStretch, harbourLife, roadLife, type Custom, type QuayStage } from './quayLife';
import type { Terrain } from './relief';
import { drawMonument } from './monuments';
import { manners } from './regions';
import { tower } from './towers';
import {
  coloursOf,
  faithAt,
  formOf,
  paletteOf,
  styleOf,
  type Building,
  type Curtain,
  type Land,
  type Settlement,
} from './settlement';
import { house, type Drawing } from './settlementHouse';
import * as shore from './shoreArt';
import { slab, type Stand } from './shoreArt';
import { arch, cupola, cypress, flag, iron, panel, tiledRoof, wallRungs } from './townArchitecture';
import { Cast, Glows, type GlowMesh, type LifeMesh } from './townLife';
import { townForm } from './townForm';
import { districtExtent, mix, occlusion, roofTone, type Palette } from './townStyles';

/**
 * Draws what `settlement.ts` placed into a few merged batches, inside the terrain worker.
 * Detail falls with distance from the middle of the tile: the captain is never more than
 * about 500 m from it, so whole walls that face away can be left out.
 */

/** Metres from the middle of the tile. Tuning defaults. */
export const sight = {
  /** Houses with every window, awning and chimney. */
  close: 760,
  /** Houses with windows on the sides that show, and a plain roof. */
  middle: 1450,
  /** Beyond this no house is drawn. Named places are, to the horizon. */
  far: 5600,
};
/** Metres of water between the captain and the middle of the tile, at most. */
const drift = 620;

const { abs, atan2, cos, hypot, max, min, PI, sin } = Math;

/** One lamp of a lighthouse for the glow at night: tile offsets, height and strength. */
export type Lamp = [x: number, y: number, z: number, power: number];

export interface SettlementMeshes {
  /** Four quarters of the near town, then four of the far one. Empty batches are left out. */
  blocks: { near: boolean; data: PackedMasonry }[];
  windows: PackedMasonry;
  /** Every lamp that lights the water, `Lamp` after `Lamp`. */
  lamps: Float32Array;
  /** Figures, boats and birds, and all that glows or smokes. */
  life: LifeMesh;
  glows: GlowMesh;
}

/** The towers, domes and halls that make the skyline of a port. */
function landmark({ s, b, foot }: Drawing) {
  const { m, palette: p, lod } = s;
  const { kind, seed: r } = b;
  slab(m, p.slate, 0, 0, 14, 14, foot, 1, 0.85);
  if (kind === 'fort' || kind === 'bell') {
    const { bells, minaret } = manners[s.style];
    if (kind === 'bell') tower(m, p, faithAt(b.town) === 'sunni' ? minaret : bells, 6.4, 24 + r * 9, lod, foot);
    else tower(m, p, 'noble', 9, 17 + r * 7, lod, foot, { wall: p.stone });
    if (lod < 2) for (const dir of [-1, 1]) cypress(m, dir * 5.9, 0.9, dir * 4.9, 8.5 + r * 6, 1);
    return;
  }
  const height = kind === 'dome' ? 12.4 + r * 4.5 : 15 + r * 5;
  m.walls(p.stone, 0, 0, 13, 12, wallRungs(0, height, kind !== 'dome'), 0.9);
  if (lod < 2) {
    for (const level of [5.1, height - 0.4]) slab(m, p.stone, 0, 0, 13.7, 12.7, level, level + 0.45);
    for (let i = 0; i < 4; i++)
      m.place(0, 0, (i * PI) / 2, () => {
        const front = i % 2 ? -6.65 : -6.15;
        for (const n of [-1, 0, 1]) {
          const u = n * 3.93;
          if (i % 2 || lod) panel(m, iron, u, 1.1, front, 1.96, 2.8);
          else arch(m, u, 1, front, 1.48, 2.17, p.stone, 5);
          for (let h = 6; h < height - 2; h += 3.8) {
            panel(m, p.shutter, u, h, front, 2.6, 2.45);
            panel(m, iron, u, h, front - 0.05, 1.7, 2.45);
          }
        }
      });
  }
  if (kind === 'dome') {
    if (lod < 2) cupola(m, p, 0, height, 0, 5.97, !lod);
    else
      m.turn(
        p.copper,
        0,
        0,
        [
          [height, 6],
          [height + 3, 5.8],
          [height + 6.6, 3.8],
          [height + 9, 0],
        ],
        8,
      );
  } else {
    if (p.flatRoof > 0.7) slab(m, p.stone, 0, 0, 13.6, 12.6, height, height + 0.9);
    else m.place(0, -6, 0, () => tiledRoof(m, 13, 12, height, roofTone(p, 0, b.x, b.z), false));
    if (lod < 2) flag(m, 0, height + 3, 0, 1.6, p.banner);
  }
}

/** A corner tower of the town wall: round where Genoa and the Turks built, else square. */
function bastion({ s, b, foot }: Drawing) {
  const { m, palette: p, lod } = s;
  const { wallHigh = 7.2, wallColour } = formOf(b.town);
  const stone = wallColour ? Number.parseInt(wallColour.slice(1), 16) : mix(p.stone, 0xb59b75, 0.3),
    high = (10.4 + 3 * b.seed) * (wallHigh / 7.2);
  if (manners[s.style].bastion === 'square' || b.seed > 0.7) {
    m.walls(
      stone,
      0,
      0,
      10,
      10,
      [
        [foot, 0.7],
        [2, 0.95],
        [high, 1],
      ],
      0.93,
    );
    slab(m, stone, 0, 0, 10.8, 10.8, high, high + 0.8);
    for (let side = 0; side < 4 && !lod; side++)
      m.place(0, 0, (side * PI) / 2, () => {
        for (const u of [-4.4, -1.5, 1.5, 4.4]) slab(m, stone, u, -4.9, 1.5, 0.7, high + 0.8, high + 2);
      });
  } else {
    const profile: [number, number][] = [
      [foot, 7.4],
      [3, 6.3],
      [high - 1.4, 5.9],
      [high - 0.6, 6.5],
      [high + 0.8, 6.5],
      [high + 0.8, 0],
    ];
    m.turn(stone, 0, 0, profile, lod ? 9 : 14, 0.95, [0.7, 0.95, 1, 0.86, 1, 1]);
    for (let i = 0; i < 12 && !lod; i++)
      m.place(0, 0, (i * PI) / 6, () => slab(m, stone, 0, -6.1, 1.6, 0.7, high + 0.8, high + 2));
  }
  if (b.seed > 0.55 && lod < 2) flag(m, 0, high + 0.8, 0, 1.4, p.banner);
}

function gate({ s, foot }: Drawing) {
  const { m, palette: p, lod } = s;
  const stone = mix(p.stone, 0xb59b75, 0.2);
  for (const x of [-5.6, 5.6]) {
    slab(m, stone, x, 0, 4.6, 7.4, foot, 11.6, 0.93);
    if (lod < 2) for (const z of [-3.3, 0, 3.3]) slab(m, stone, x, z, 4.8, 1.2, 11.6, 12.7);
  }
  slab(m, stone, 0, 0, 6.8, 5.6, 6.2, 9.6, 0.97);
  for (const turn of [0, PI])
    m.place(0, 0, turn, () => {
      panel(m, occlusion.arcade, 0, 0, -2.5, 6.6, 6.3, 1.1);
      if (!lod) arch(m, 0, 0, -2.7, 2, 3, p.stone, 5);
    });
}

/** A run of wall in level steps with a walk along the top. Merlons show from close by. */
function curtain(
  m: Masonry,
  p: Palette,
  { a, b, town }: Curtain,
  center: Vec2,
  ground: (x: number, z: number) => number,
  lod: number,
) {
  const { wallHigh = 7.2, wallColour } = formOf(town);
  const stone = wallColour ? Number.parseInt(wallColour.slice(1), 16) : mix(p.stone, 0xb59b75, 0.3);
  const span = distance(a, b),
    n = max(1, Math.round(span / 12)),
    yaw = atan2(a.z - b.z, b.x - a.x);
  const at = (t: number) => ({ x: a.x + (b.x - a.x) * t - center.x, z: a.z + (b.z - a.z) * t - center.z });
  for (let i = 0; i < n; i++) {
    const u = at(i / n),
      v = at((i + 1) / n),
      mid = at((i + 0.5) / n);
    const from = ground(u.x, u.z),
      to = ground(v.x, v.z);
    const top = Math.round((max(from, to) + wallHigh) * 1.4) / 1.4,
      length = span / n + 0.1;
    m.place(mid.x, mid.z, yaw, () => {
      const base = min(from, to) - 1.8,
        course = base + (top - base) * (0.52 + 0.1 * sin(i * 2.3));
      // An older, darker wall below and the later heightening on top of it.
      slab(m, mix(stone, 0x8d7a5e, 0.16), 0, 0, length, 2.9, base, course, 0.9 + 0.04 * (i % 3));
      slab(m, stone, 0, 0, length, 2.6, course, top, 0.95 + 0.04 * ((i + 1) % 3));
      if (lod) return;
      for (let k = 0; k < 5; k++) slab(m, stone, length * ((k + 0.5) / 5 - 0.5), 1, 1.35, 0.6, top, top + 1.15);
    });
  }
}

/** Metres that a named place keeps clear of generated buildings around it. */
export function placeRadius({ kind, form, size }: PointOfInterest) {
  switch (kind) {
    case 'fort':
      return size * 1.35;
    case 'monastery':
      return size * 0.75;
    case 'temple':
      return 14 + Number(form) * 2;
    case 'tonnara':
      return 44;
    case 'salt-pans':
      return size * 11 + 12;
    case 'windmill':
      return size * 9 + 16;
    case 'ruin':
      return form === 'aqueduct' ? size * 4 : 14;
    default:
      return form === 'castle' ? 24 : 15;
  }
}

/** Corners of the ground a named place covers, on its own axes: `z` runs inland. */
function outline({ kind, form }: PointOfInterest, size: number): [x: number, z: number][] {
  const box = (half: number, front: number, back: number): [number, number][] => [
    [-half, front],
    [0, front],
    [half, front],
    [-half, back],
    [half, back],
  ];
  switch (kind) {
    case 'fort':
      return Array.from({ length: 12 }, (_, i) => [1.38 * size * sin((i * PI) / 6), 1.38 * size * cos((i * PI) / 6)]);
    case 'monastery':
      return box(size * 0.5, size * -0.4, size * 0.4);
    case 'temple':
      return box(12, -2 * Number(form), 2 * Number(form));
    case 'tonnara':
      return box(35, -9, 10);
    case 'salt-pans':
      return box(size * 10.5, -7, 52);
    case 'windmill':
      return box(size * 8.5, -4, 7);
    default:
      if (form === 'aqueduct') return box(size * 3.9, -3, 3);
      return form === 'castle' ? box(18, -18, 18) : box(5, -5, 5);
  }
}

/** Where a named place stands: its back inland, moved the few metres that bring all of it
 * onto dry land. A building on a rock smaller than itself shrinks to fit the drawn rock. */
export function footing(land: Land, place: PointOfInterest) {
  const slope = (x: number, z: number, h: number) => ({
    x: land.shore(x + h, z) - land.shore(x - h, z),
    z: land.shore(x, z + h) - land.shore(x, z - h),
  });
  const inland = slope(place.pos.x, place.pos.z, 20);
  const yaw = atan2(inland.x, inland.z),
    c = cos(yaw),
    n = sin(yaw);
  const shrinks = place.kind === 'fort' || place.kind === 'monastery';
  for (let size = place.size; size > 9 || !shrinks; size *= 0.92) {
    let { x, z } = place.pos;
    const corners = outline(place, size);
    const dry = (at: Vec2) => corners.every(([u, v]) => land.shore(at.x + c * u + n * v, at.z - n * u + c * v) > 1.5);
    for (let hop = 0; hop < (shrinks ? 9 : 24); hop++) {
      if (dry({ x, z })) {
        // A fortress takes the crest of its hill, not the slope below it.
        for (let climb = 0; climb < 8 && place.kind === 'fort'; climb++) {
          const up = {
            x: land.ground(x + 24, z) - land.ground(x - 24, z),
            z: land.ground(x, z + 24) - land.ground(x, z - 24),
          };
          const steep = hypot(up.x, up.z);
          const next = { x: x + (9 * up.x) / max(1, steep), z: z + (9 * up.z) / max(1, steep) };
          if (steep < 2 || !dry(next)) break;
          ({ x, z } = next);
        }
        return { x, z, yaw, size };
      }
      const g = slope(x, z, 12),
        norm = hypot(g.x, g.z) || 1;
      x += (5 * g.x) / norm;
      z += (5 * g.z) / norm;
    }
    if (!shrinks) break;
  }
  return { ...place.pos, yaw, size: shrinks ? 9 : place.size };
}
export type Footing = ReturnType<typeof footing>;

function drawPlace(s: Stand, place: PointOfInterest, size: number, foot: number) {
  const { form } = place;
  switch (place.kind) {
    case 'lighthouse':
      return shore.lighthouse(s, form as shore.LightForm, size, foot);
    case 'watchtower':
      return shore.watchtower(s, form === 'square', foot, size);
    case 'fort':
      return shore.fort(s, size, Number(form));
    case 'temple':
      return shore.temple(s, Number(form), size);
    case 'monastery':
      return shore.monastery(s, size);
    case 'tonnara':
      return shore.tonnara(s, foot);
    case 'ruin':
      if (form === 'aqueduct') return shore.aqueduct(s, size);
      return shore.columns(s, form === 'column' ? 1 : form === 'columns-2' ? 2 : 4, size, foot);
    case 'salt-pans':
      shore.saltPans(s, size, 4);
      if (form !== 'mill') return;
  }
  // A row of mills along the ridge, or the pump mills of the pans.
  const mills = place.kind === 'windmill' ? size : 2;
  for (let i = 0; i < mills; i++) {
    const x = (i - (mills - 1) / 2) * (place.kind === 'windmill' ? 17 : 62),
      z = (place.kind === 'windmill' ? 3 : -13) + 2 * sin(i * 2.7);
    const y = s.ground(x, z);
    s.m.place(x, z, 0.2 * sin(i * 4), () => shore.windmill({ ...s, seed: (s.seed + i * 0.31) % 1 }, -2.5), y);
  }
}

export function drawSettlement(
  plan: Settlement,
  places: readonly { place: PointOfInterest; at: Footing }[],
  tile: Pick<Terrain, 'center' | 'colors' | 'heights'>,
  surface: (x: number, z: number) => number,
  /** A town in trouble shows it on its quay. */
  trouble?: Trouble,
): SettlementMeshes {
  const { center } = tile;
  const batches = Array.from({ length: 8 }, () => [new Masonry(), new Masonry(), new Masonry()]);
  const windows = new Masonry();
  const lamps: number[] = [];
  const cast = new Cast(),
    glows = new Glows();
  const chimneys: [x: number, y: number, z: number][] = [];
  const batch = (dx: number, dz: number, tier: number) =>
    batches[(hypot(dx, dz) < radius * 0.9 ? 0 : 4) + (dx < 0 ? 0 : 1) + (dz < 0 ? 0 : 2)]![tier]!;

  /** Set one thing on the drawn ground and hand it to `draw` at its own origin. */
  function put(
    at: Vec2 & { yaw: number; w: number; l: number; seed: number; style: Building['style']; town?: string },
    tier: number,
    draw: (s: Stand, foot: number, range: number) => void,
  ) {
    const dx = at.x - center.x,
      dz = at.z - center.z,
      range = hypot(dx, dz);
    const c = cos(at.yaw),
      n = sin(at.yaw);
    const world = (x: number, z: number) => surface(dx + c * x + n * z, dz - n * x + c * z);
    let low = Infinity,
      high = -Infinity;
    for (const u of [-0.5, 0.5])
      for (const v of [-0.5, 0.5]) {
        const y = world(u * at.w, v * at.l);
        low = min(low, y);
        high = max(high, y);
      }
    // The floor lies a little above the lower side: the back is cut into the slope.
    // Far off, the coarse triangles of the land can dip under a spit that is dry in truth.
    if (high < 0.3) return;
    const y = max(low + 0.4 * (high - low), high - 1.9, 0.6);
    const m = batch(dx, dz, tier),
      fine = batch(dx, dz, max(tier, 1));
    const s: Stand = {
      m,
      fine,
      glass: windows,
      palette: coloursOf(at),
      style: at.style,
      ground: (x, z) => world(x, z) - y,
      lod: range < sight.close ? 0 : range < sight.middle ? 1 : 2,
      seed: at.seed,
      lamp: (x, h, z, power) => lamps.push(dx + c * x + n * z, y + h, dz - n * x + c * z, power),
      smoke: (x, h, z) => chimneys.push([dx + c * x + n * z, y + h, dz - n * x + c * z]),
    };
    const from = m.quads;
    const on = (batches: Masonry[], inside: () => void): void =>
      batches.length ? batches[0]!.place(dx, dz, at.yaw, () => on(batches.slice(1), inside), y) : inside();
    on(fine === m ? [m, windows] : [m, fine, windows], () => draw(s, low - y - 1, range));
    // Everything that is not a house shows the stone, brick or tiles it is built of.
    m.clad(from, manners[at.style].lime ? () => bare : stoneCoat, roofCoat);
  }

  for (const b of plan.buildings) {
    const dx = b.x - center.x,
      dz = b.z - center.z,
      away = hypot(dx, dz);
    if (away > sight.far) continue;
    put(b, b.tier, (s, foot, range) => {
      const d: Drawing = {
        s,
        b,
        foot,
        facing: (front) => (sin(b.yaw + (front * PI) / 2) * dx + cos(b.yaw + (front * PI) / 2) * dz) / max(1, away),
        edge: range > drift * 1.05 ? -drift / range : -1.1,
      };
      switch (b.kind) {
        case 'house':
          return house(d);
        case 'monument':
          return drawMonument(s, b.monument!, foot);
        case 'bastion':
          return bastion(d);
        case 'gate':
          return gate(d);
        case 'church':
          return shore.church(s, b.w, b.l, foot);
        case 'mosque':
          return shore.mosque(s, foot);
        case 'farm':
          return shore.farm(s, b.w, b.l, foot);
        case 'chapel':
          return shore.chapel(s, b.w, b.l, foot);
        case 'windmill':
          return shore.windmill(s, foot);
        case 'koubba':
          return shore.koubba(s, foot);
        case 'fold':
          return shore.fold(s);
        case 'boats':
          return shore.fishingBeach(s);
        case 'beacon':
          return shore.lighthouse(s, 'beacon', 11 + 3 * b.seed, foot);
        case 'watchtower':
          return shore.watchtower(s, manners[b.style].bastion === 'square' || b.seed > 0.6, foot, 11 + 4 * b.seed);
        default:
          return landmark(d);
      }
    });
  }
  for (const wall of plan.curtains) {
    const x = (wall.a.x + wall.b.x) / 2 - center.x,
      z = (wall.a.z + wall.b.z) / 2 - center.z;
    const range = hypot(x, z);
    if (range > sight.far) continue;
    const m = batch(x, z, 0),
      from = m.quads;
    curtain(m, coloursOf(wall), wall, center, surface, range < sight.close ? 0 : 1);
    m.clad(from, () => coat.blocks, roofCoat);
  }
  for (const { place, at } of places) {
    const x = at.x - center.x,
      z = at.z - center.z;
    if (max(abs(x), abs(z)) > horizon - 200) continue;
    if (place.form === 'landmark') {
      lamps.push(x, place.lampM ?? 30, z, 1.3);
      continue;
    }
    const wide = place.kind === 'monastery' ? at.size * 0.8 : 9;
    const seed = (Math.abs(sin(place.pos.x * 0.013 + place.pos.z * 0.007)) * 7) % 1;
    put({ ...at, w: wide, l: wide, seed, style: place.style }, 0, (s, foot) => drawPlace(s, place, at.size, foot));
  }
  const quayLamps: number[] = [];
  let travellers: QuayStage | undefined;
  for (const port of ports) {
    if (distance(port, center) > radius * Math.SQRT2 + 520) continue;
    const { rank } = port.town;
    const harbour = {
      x: port.x - center.x,
      z: port.z - center.z,
      headingRad: port.headingRad,
      rank,
      halfWidth: districtExtent(rank).halfWidth,
      palette: paletteOf(port.town),
    };
    const stage: QuayStage = {
      m: batch(harbour.x, harbour.z, 0),
      tiers: [0, 1, 2].map((tier) => batch(harbour.x, harbour.z, tier)),
      glass: windows,
      cast,
      glows,
      palette: harbour.palette,
      center,
      surface,
      seabed: (x, z) => nearElevation(tile.heights, (x + radius) / step, (z + radius) / step),
      lamp: (...lamp) => quayLamps.push(...lamp),
    };
    const { country, id } = port.town;
    const look = trouble?.port === id ? trouble.stage : undefined;
    const custom: Custom = {
      rank,
      country,
      style: styleOf(port.town),
      ...(look && { bustle: bustle[look] }),
    };
    outerQuay(stage.m, tile, harbour, windows, (edge, taken) => dressStretch(stage, custom, edge, taken));
    if (hypot(harbour.x, harbour.z) > radius) continue;
    const berth = { ...harbour, seed: Number(id.slice(3)), country };
    const { canal } = townForm(port.town).streets;
    harbourLife(stage, custom, berth, canal);
    if (look) crisisQuay(stage, berth, look, canal);
    else portMoment(stage, id, berth);
    travellers ??= stage;
  }
  if (travellers) roadLife(travellers, plan.roads, 700);
  for (let i = 0; i < lamps.length; i += 4) {
    const [x, y, z, power] = lamps.slice(i, i + 4) as Lamp;
    const phase = (abs(x + z + center.x + center.z) * 0.137) % 1;
    glows.add('lamp', [x, y, z], power, 1, phase);
    // Only the great lights had mirrors that turned.
    if (power > 0.9) for (const half of [0, 0.5]) glows.add('beam', [x, y, z], 1500 * power, 0.8, (phase + half) % 1);
  }
  chimneys.sort((a, b) => hypot(a[0], a[2]) - hypot(b[0], b[2]));
  for (const [k, at] of chimneys.slice(0, 44).entries()) {
    if (k === 14) glows.rest();
    const puffs = 5;
    for (let i = 0; i < puffs; i++) glows.add('smoke', at, 2.1, 0.34, (i / puffs + abs(at[0] + center.x) * 0.31) % 1);
  }
  return {
    blocks: batches
      .map((tiers, i) => ({ near: i < 4, data: Masonry.pack(tiers) }))
      .filter(({ data }) => data.positions.length),
    windows: Masonry.pack([windows]),
    lamps: new Float32Array(lamps.concat(quayLamps)),
    life: cast.pack(),
    glows: glows.pack(),
  };
}
