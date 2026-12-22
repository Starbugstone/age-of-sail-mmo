import type { Vec2 } from '@aos/contracts';
import { Masonry, type PackedMasonry } from '../port/masonry';
import { horizon, radius } from './coastalMesh';
import { distance, ports } from './geography';
import { outerQuay } from './outerQuay';
import type { PointOfInterest } from './pointsOfInterest';
import type { Terrain } from './relief';
import { styleOf, type Building, type Curtain, type Land, type Settlement } from './settlement';
import * as shore from './shoreArt';
import { gable, hip, shell, slab, type Stand } from './shoreArt';
import { arch, belfry, cupola, cypress, flag, iron, panel, tiledRoof, wallRungs } from './townArchitecture';
import {
  asleep,
  bankTone,
  districtExtent,
  litRoom,
  mix,
  occlusion,
  roofTone,
  styles,
  washTone,
  type Palette,
} from './townStyles';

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

const { atan2, cos, hypot, max, min, PI, sin } = Math;
const amber = 0xfcbb69;

/** One lamp of a lighthouse for the glow at night: tile offsets, height and strength. */
export type Lamp = [x: number, y: number, z: number, power: number];

export interface SettlementMeshes {
  /** Four quarters of the near town, then four of the far one. Empty batches are left out. */
  blocks: { near: boolean; data: PackedMasonry }[];
  windows: PackedMasonry;
  lamps: Float32Array;
}

interface Drawing {
  s: Stand;
  b: Building;
  /** Lowest corner of the ground under the building, against its floor. */
  foot: number;
  /** How squarely a front looks at the captain: 1 straight at them, -1 away. */
  readonly facing: (front: number) => number;
  /** How far a front may turn away and still show from somewhere the captain can be. */
  edge: number;
}

/** A town house: shaded walls, a roof of its own kind, windows on every storey. */
function house({ s, b, foot, facing, edge }: Drawing) {
  const { m, glass, palette: p, lod } = s;
  const { w, l, floors, seed: r } = b;
  const other = 0.5 + 0.5 * sin(r * 311);
  const shade = (0.76 + 0.24 * other) * washTone(0, b.x, b.z);
  const plaster = p.plaster[Math.floor(r * 53) % p.plaster.length]!;
  const shutter = other < 0.38 ? p.shutter : 0x503932;
  const flat = (r * 17) % 1 < p.flatRoof;
  const tile = roofTone(p, 0, b.x, b.z);
  const top = 3.1 * floors + 0.6;
  const rise = 1.9 + 1.3 * other;
  const seen = (face: number) => facing(face) > edge;
  const spans = (face: number) => (face % 2 ? l : w);
  const bays = (face: number) => (spans(face) > 10.2 ? 3 : 2);
  if (lod === 2) {
    // A few walls and one slope: at this range the light on them is the whole house.
    const ramp = [occlusion.foot, occlusion.foot, 0.94, 0.94];
    for (let face = 0; face < 4; face++) {
      if (!seen(face)) continue;
      const half = spans(face) / 2,
        out = -spans(face + 1) / 2;
      m.place(0, 0, (face * PI) / 2, () => {
        m.face(plaster, [-half, foot, out], [half, foot, out], [half, top, out], [-half, top, out], shade, ramp);
        panel(m, shutter, 0, top - 2.3, out - 0.12, half * 1.1, 1.1, 0.8 * shade + 0.2);
      });
    }
    if (flat)
      m.face(p.stone, [-w / 2, top, -l / 2], [w / 2, top, -l / 2], [w / 2, top, l / 2], [-w / 2, top, l / 2], shade);
    else
      for (const dir of [-1, 1]) {
        const a = (dir * w) / 2,
          f = (dir * l) / 2;
        if (facing(dir + 1) > edge - 0.1)
          m.face(tile, [a, top, f], [-a, top, f], [-a, top + rise, 0], [a, top + rise, 0], shade);
        if (facing(2 - dir) > edge) m.face(plaster, [a, top, f], [a, top + rise, 0], [a, top, -f], [a, top, f], shade);
      }
    if (!asleep(0, b.x, b.z)) {
      const face = [0, 1, 2, 3].reduce((x, y) => (facing(x) > facing(y) ? x : y));
      glass.place(0, 0, (face * PI) / 2, () =>
        panel(
          glass,
          amber,
          (r - 0.5) * spans(face) * 0.5,
          1 + 3.1 * Math.floor(r * floors),
          -spans(face + 1) / 2 - 0.3,
          1.7,
          1.5,
        ),
      );
    }
    return;
  }
  if (lod) shell(m, plaster, w, l, foot, top, shade, flat ? occlusion.parapet : occlusion.eave, seen);
  else {
    const rungs = wallRungs(0.4, top, !flat, min(foot, 0));
    for (let i = 1; i < rungs.length; i++) {
      const [low, dark] = rungs[i - 1]!,
        [high, bright] = rungs[i]!;
      for (let face = 0; face < 4; face++) {
        const half = spans(face) / 2,
          out = -spans(face + 1) / 2;
        m.place(0, 0, (face * PI) / 2, () =>
          m.face(plaster, [-half, low, out], [half, low, out], [half, high, out], [-half, high, out], shade, [
            dark,
            dark,
            bright,
            bright,
          ]),
        );
      }
    }
  }
  // The footing shows where the ground falls away: dressed stone, as the terraces are.
  if (foot < -0.8 || !lod) slab(m, bankTone(p), 0, 0, w + 0.3, l + 0.3, foot, 0.42, shade);
  if (flat) {
    slab(m, p.stone, 0, 0, w + 0.5, l + 0.5, top - 0.1, top + 0.45, shade);
    if (other > 0.42) slab(m, plaster, w * 0.21, 0, w * 0.42, l * 0.53, top + 0.4, top + 2.6, shade);
  } else if (other > 0.7 && floors > 1) hip(m, tile, w, l, top, rise, shade);
  else gable(m, tile, plaster, w, l, top, rise, shade);
  if (!flat && other > 0.3 && !lod) slab(m, p.stone, w * 0.27, l * 0.12, 0.85, 0.8, top, top + rise + 1.1, shade);
  if (r > 0.9) cypress(m, w / 2 + 0.9, 0, -l * 0.3, 6 + 7 * other, 0.92);
  for (let face = 0; face < 4; face++) {
    // Backs are turned to the hill: nobody at sea counts their windows.
    if (lod ? facing(face) < 0.12 : face === 2 && !b.open) continue;
    const span = spans(face),
      n = bays(face),
      front = -spans(face + 1) / 2 - 0.08;
    m.place(0, 0, (face * PI) / 2, () => {
      if (!lod) panel(m, 0x84604b, 0, top - 0.42, front, span, 0.42, shade);
      for (let floor = 0; floor < floors; floor++)
        for (let bay = 0; bay < n; bay++) {
          const door = !bay && !floor && !face;
          // Open shutters leave a dark room behind them, closed ones show their paint.
          const open = (r * 97 + floor * 0.37 + bay * 0.61 + face * 0.23) % 1 < 0.42;
          const u = span * ((bay + 0.5) / n - 0.5);
          panel(
            m,
            open ? iron : shutter,
            u,
            floor * 3.1 + (door ? 0 : 0.95),
            front,
            door ? 1.5 : 1.3,
            door ? 2.5 : 1.6,
            shade,
          );
        }
      if (lod || face % 2 || other < 0.62) return;
      const cloth = r < 0.53 ? p.shutter : p.banner,
        a = span * 0.33;
      m.face(cloth, [-a, 2.5, front - 1.5], [a, 2.5, front - 1.5], [a, 3.2, front], [-a, 3.2, front]);
      panel(m, cloth, 0, 2.2, front - 1.5, a * 2, 0.3);
    });
  }
  // Timber bays hang over the lanes on the Straits, one room wide and full of windows.
  if (s.style === 'straits' && floors > 1 && !lod && r < 0.72) {
    const bay = w * 0.52,
      front = -l / 2 - 1.15;
    slab(m, mix(plaster, 0x9a6a48, 0.35), 0, front + 0.6, bay, 1.2, 3, top - 0.25, shade);
    slab(m, tile, 0, front + 0.5, bay + 0.7, 1.7, top - 0.25, top - 0.05, shade);
    for (let floor = 1; floor < floors; floor++)
      for (const u of [-0.32, 0, 0.32])
        panel(m, u ? iron : 0x5a463a, u * bay, floor * 3.1 + 0.8, front - 0.06, bay * 0.24, 1.75);
  }
  if (asleep(0, b.x, b.z)) return;
  for (let face = 0; face < 4; face++) {
    if (sin(face * 9 + r * 11) < -0.26 || facing(face) < edge) continue;
    const n = bays(face),
      front = -spans(face + 1) / 2 - 0.16;
    const cap = floors > 1 ? (floors + (face % 2)) >> 1 : 1;
    glass.place(0, 0, (face * PI) / 2, () => {
      for (const [floor, bay] of litRoom(0, b.x, b.z, floors, n, cap, face))
        panel(glass, amber, spans(face) * ((bay + 0.5) / n - 0.5), floor * 3.1 + 1.06, front, 1.14, 1.2, shade);
    });
  }
}

/** The towers, domes and halls that make the skyline of a port. */
function landmark({ s, b, foot }: Drawing) {
  const { m, palette: p, lod } = s;
  const { kind, seed: r } = b;
  slab(m, p.slate, 0, 0, 14, 14, foot, 1, 0.85);
  if (kind === 'fort' || kind === 'bell') {
    const bell = kind === 'bell',
      w = bell ? 5.9 : 9.1,
      h = (bell ? 21 : 15) + r * 7;
    if (lod < 2) {
      belfry(m, p, 0, 0, 0, w, h, bell && p.flatRoof < 0.7);
      for (const dir of [-1, 1]) cypress(m, dir * 5.9, 0.9, dir * 4.9, 8.5 + r * 6, 1);
      return;
    }
    slab(m, bell ? p.plaster[1]! : p.stone, 0, 0, w, w, 0, h, 0.9);
    slab(m, p.stone, 0, 0, w * 1.16, w * 1.16, h, h + 1, 0.95);
    if (bell && p.flatRoof < 0.7)
      m.turn(
        p.copper,
        0,
        0,
        [
          [h + 1, w * 0.6],
          [h + w * 1.6, 0],
        ],
        4,
      );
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
  const stone = mix(p.stone, 0xb59b75, 0.3),
    high = 10.4 + 3 * b.seed;
  if (s.style === 'courtyard' || s.style === 'lagoon' || b.seed > 0.7) {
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
  { a, b }: Curtain,
  center: Vec2,
  ground: (x: number, z: number) => number,
  lod: number,
) {
  const stone = mix(p.stone, 0xb59b75, 0.3);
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
    const top = Math.round((max(from, to) + 7.2) * 1.4) / 1.4,
      length = span / n + 0.1;
    m.place(mid.x, mid.z, yaw, () => {
      slab(m, stone, 0, 0, length, 2.6, min(from, to) - 1.8, top, 0.9 + 0.04 * (i % 3));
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
): SettlementMeshes {
  const { center } = tile;
  const batches = Array.from({ length: 8 }, () => [new Masonry(), new Masonry(), new Masonry()]);
  const windows = new Masonry();
  const lamps: number[] = [];
  const batch = (dx: number, dz: number, tier: number) =>
    batches[(hypot(dx, dz) < radius * 0.9 ? 0 : 4) + (dx < 0 ? 0 : 1) + (dz < 0 ? 0 : 2)]![tier]!;

  /** Set one thing on the drawn ground and hand it to `draw` at its own origin. */
  function put(
    at: Vec2 & { yaw: number; w: number; l: number; seed: number; style: Building['style'] },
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
    const m = batch(dx, dz, tier);
    const s: Stand = {
      m,
      glass: windows,
      palette: styles[at.style],
      style: at.style,
      ground: (x, z) => world(x, z) - y,
      lod: range < sight.close ? 0 : range < sight.middle ? 1 : 2,
      seed: at.seed,
      lamp: (x, h, z, power) => lamps.push(dx + c * x + n * z, y + h, dz - n * x + c * z, power),
    };
    m.place(dx, dz, at.yaw, () => windows.place(dx, dz, at.yaw, () => draw(s, low - y - 1, range), y), y);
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
          return shore.watchtower(
            s,
            b.style === 'ochre' ? b.seed > 0.5 : b.style === 'courtyard',
            foot,
            11 + 4 * b.seed,
          );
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
    curtain(batch(x, z, 0), styles[wall.style], wall, center, surface, range < sight.close ? 0 : 1);
  }
  for (const { place, at } of places) {
    const x = at.x - center.x,
      z = at.z - center.z;
    if (max(Math.abs(x), Math.abs(z)) > horizon - 200) continue;
    if (place.form === 'landmark') {
      lamps.push(x, place.lampM ?? 30, z, 1.3);
      continue;
    }
    const wide = place.kind === 'monastery' ? at.size * 0.8 : 9;
    const seed = (Math.abs(sin(place.pos.x * 0.013 + place.pos.z * 0.007)) * 7) % 1;
    put({ ...at, w: wide, l: wide, seed, style: place.style }, 0, (s, foot) => drawPlace(s, place, at.size, foot));
  }
  for (const port of ports) {
    if (distance(port, center) > radius * Math.SQRT2 + 520) continue;
    const { rank } = port.town;
    const harbour = {
      x: port.x - center.x,
      z: port.z - center.z,
      headingRad: port.headingRad,
      rank,
      halfWidth: districtExtent(rank).halfWidth,
      palette: styles[styleOf(port.town)],
    };
    outerQuay(batch(harbour.x, harbour.z, 0), tile, harbour, windows);
  }
  return {
    blocks: batches
      .map((tiers, i) => ({ near: i < 4, data: Masonry.pack(tiers) }))
      .filter(({ data }) => data.positions.length),
    windows: Masonry.pack([windows]),
    lamps: new Float32Array(lamps),
  };
}
