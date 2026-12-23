import type { Vec2 } from '@aos/contracts';
import { districts, type CityForm, type Style } from '../port/district';
import { pigment, smooth } from './coastalCover';
import { dryRound, placeIn, quayMargin, spotNear, type CityHills } from './cityHills';
import { distance, ports } from './geography';

import { monumentRoom, type Monument } from './monuments';
import { faithOf, manners } from './regions';
import { townForm, townPalette } from './townForm';
import { districtExtent, styles, type Palette } from './townStyles';

/**
 * Where the towns grow and what stands between them. Everything here is placed in chart
 * coordinates from the coastline, the measured heights and the port's own seed, never from
 * the terrain tile, so a house keeps its place while the captain sails past. The module only
 * decides places; `settlementArt.ts` draws them. Visual only: nothing here collides.
 */

/** Tuning defaults by town rank, in metres. Rank 1 is a great port, rank 4 a village. */
export const growth = {
  /** How far the last houses stray along the coast from the quay. */
  reach: [0, 1900, 1200, 800, 430],
  /** How far inland the suburbs climb from the waterline. */
  depth: [0, 760, 480, 320, 200],
  /** Radius of the packed old town. */
  core: [0, 400, 270, 180, 112],
  /** Storeys in the middle of the old town. Suburbs come down to one or two. */
  storeys: [0, 3.05, 2.75, 2.5, 2.4],
  /** Houses in a town, at most. */
  houses: [0, 1500, 720, 330, 130],
  lattice: 13.4,
  /** No wall of a house comes closer to the waterline. */
  shore: 15,
  /** Steepest ground that still carries a street, in the old town and outside it. */
  steep: [0.52, 0.36],
  /** Radius of the town wall, for ports that have one. */
  wall: [0, 420, 290, 200, 0],
} as const;

export interface Land {
  /** Metres to the waterline: positive on land. */
  readonly shore: (x: number, z: number) => number;
  /** Metres above the sea, as the terrain will be drawn. */
  readonly ground: (x: number, z: number) => number;
  /** The heights raised under the monuments of the great ports. */
  readonly hills: CityHills;
}

export type CountryKind = 'farm' | 'chapel' | 'windmill' | 'watchtower' | 'koubba' | 'fold' | 'boats';
export type BuildingKind =
  | 'house'
  | 'monument'
  | 'bell'
  | 'dome'
  | 'fort'
  | 'hall'
  | 'church'
  | 'mosque'
  | 'bastion'
  | 'gate'
  | 'beacon'
  | CountryKind;

export interface Building extends Vec2 {
  kind: BuildingKind;
  /** Its back faces this way: the front looks at the sea, the street or down the slope. */
  yaw: number;
  /** Stands across the street, so that its back shows and needs windows as well. */
  open?: boolean;
  w: number;
  l: number;
  floors: number;
  /** One draw in [0, 1) that belongs to the building. */
  seed: number;
  style: Style;
  /** The town it belongs to, whose own colours it takes. Country buildings have none. */
  town?: string;
  /** How closely the next house stands to each wall, front first: 0 open, 1 touching. */
  hemmed?: [number, number, number, number];
  /** What to draw, for one of the city's own great buildings. */
  monument?: Monument;
  /** Drawn on Low and up, on Medium and up, or on High only. */
  tier: 0 | 1 | 2;
}

/** One straight run of town wall. `a` to `b` turns clockwise round the town. */
export interface Curtain {
  a: Vec2;
  b: Vec2;
  style: Style;
  town: string;
}

export interface Tree extends Vec2 {
  kind: 'olive' | 'cypress' | 'pine';
  size: number;
  seed: number;
}

export interface Settlement {
  buildings: Building[];
  curtains: Curtain[];
  roads: Vec2[][];
  trees: Tree[];
  /** Ground that the named places take: nothing else is built or grows there. */
  taken: readonly (Vec2 & { r: number })[];
}

const { abs, atan2, cos, floor, hypot, max, min, PI, sin } = Math;
type Port = (typeof ports)[number];

/** Independent draws in [0, 1) for a lattice point, stable at negative coordinates. */
export function roll(i: number, j: number, salt: number) {
  let h = Math.imul(i ^ salt, 0x1f123bb5) ^ Math.imul(j + salt, 0x5f356495);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 13), 0x2c1b3c6d);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The building style of a town, the same on the hill as on the quay. */
export function styleOf(town: Port['town']): Style {
  let style = styled.get(town.id);
  if (!style) styled.set(town.id, (style = townForm(town).style));
  return style;
}
const styled = new Map<string, Style>();

/** The colours of a town, the same on the hill as on the quay. */
export function paletteOf(town: Port['town']): Palette {
  let palette = painted.get(town.id);
  if (!palette) painted.set(town.id, (palette = townPalette(town, styleOf(town))));
  return palette;
}
/** Whose towers stand over a town. */
export const faithAt = (town?: string) => faithOf(byId.get(town ?? '')?.country ?? '');

/** What this city does differently from others of its rank. */
export const formOf = (town?: string): CityForm => (town && districts.ports[town]?.form) || {};
const painted = new Map<string, Palette>();
const byId = new Map(ports.map((p) => [p.town.id, p.town]));
/** The colours of a building: those of its town, or of the region in open country. */
export function coloursOf({ town, style }: { town?: string; style: Style }) {
  const home = town === undefined ? undefined : byId.get(town);
  return home ? paletteOf(home) : styles[style];
}

/** Points in square buckets, for "is anything within r of here". */
class Neighbours<T extends Vec2> {
  private readonly cells = new Map<number, T[]>();
  constructor(private readonly size: number) {}
  private key(i: number, j: number) {
    return i * 65536 + j;
  }
  add(p: T) {
    const key = this.key(floor(p.x / this.size), floor(p.z / this.size));
    const cell = this.cells.get(key);
    if (cell) cell.push(p);
    else this.cells.set(key, [p]);
  }
  /** Everything in the nine buckets round a point. */
  each(x: number, z: number, visit: (p: T) => void) {
    const u = floor(x / this.size),
      v = floor(z / this.size);
    for (let i = u - 1; i <= u + 1; i++)
      for (let j = v - 1; j <= v + 1; j++) this.cells.get(this.key(i, j))?.forEach(visit);
  }
  /** `r` may not exceed the bucket size. */
  nearest(x: number, z: number, r: number) {
    let best = r,
      found: T | undefined;
    const u = floor(x / this.size),
      v = floor(z / this.size);
    for (let i = u - 1; i <= u + 1; i++)
      for (let j = v - 1; j <= v + 1; j++)
        for (const p of this.cells.get(this.key(i, j)) ?? []) {
          const range = hypot(p.x - x, p.z - z);
          if (range < best) {
            best = range;
            found = p;
          }
        }
    return found && { at: found, range: best };
  }
}

function gradient(f: (x: number, z: number) => number, x: number, z: number, h: number) {
  return { x: (f(x + h, z) - f(x - h, z)) / (2 * h), z: (f(x, z + h) - f(x, z - h)) / (2 * h) };
}
const steepness = (land: Land, x: number, z: number) => {
  const g = gradient(land.ground, x, z, 9);
  return hypot(g.x, g.z);
};

const roadStep = 12;

/** The road along the shore, both ways out of town. It follows the coast a little way
 * inland and ends where the ground gets too steep, or at the next town. */
function shoreRoad(land: Land, port: Port, dir: number, length: number, others: Port[]) {
  const c = cos(port.headingRad),
    s = sin(port.headingRad);
  const start = districtExtent(port.town.rank).halfWidth + 6;
  let p = { x: port.x + dir * start * c + 24 * s, z: port.z - dir * start * s + 24 * c };
  let heading = { x: dir * c, z: -dir * s };
  const road: Vec2[] = [];
  const inland = 34 + 14 * roll(Number(port.town.id.slice(3)), dir, 0x51);
  for (let run = 0; run < length; run += roadStep) {
    const d = land.shore(p.x, p.z);
    if (d < 13) break;
    if (others.some((o) => distance(o, p) < 150)) {
      road.push(p);
      break;
    }
    const g = gradient(land.shore, p.x, p.z, 14);
    const norm = hypot(g.x, g.z) || 1;
    let t = { x: -g.z / norm, z: g.x / norm };
    if (t.x * heading.x + t.z * heading.z < 0) t = { x: -t.x, z: -t.z };
    const pull = max(-0.7, min(0.7, (inland - d) / 40));
    let next = {
      x: 0.45 * heading.x + 0.55 * t.x + (pull * g.x) / norm,
      z: 0.45 * heading.z + 0.55 * t.z + (pull * g.z) / norm,
    };
    const l = hypot(next.x, next.z) || 1;
    next = { x: next.x / l, z: next.z / l };
    const climb = abs(land.ground(p.x + next.x * roadStep, p.z + next.z * roadStep) - land.ground(p.x, p.z)) / roadStep;
    if (climb > 0.42) break;
    road.push(p);
    heading = next;
    p = { x: p.x + next.x * roadStep, z: p.z + next.z * roadStep };
  }
  return road;
}

/** A track into the country: at every step it takes the easiest grade that still leads inland. */
function valleyRoad(land: Land, port: Port, bearing: number, length: number) {
  const { back } = districtExtent(port.town.rank);
  let p = { x: port.x + (back + 8) * sin(port.headingRad), z: port.z + (back + 8) * cos(port.headingRad) };
  const road: Vec2[] = [];
  let heading = bearing;
  for (let run = 0; run < length; run += roadStep) {
    if (land.shore(p.x, p.z) < 26) break;
    road.push(p);
    const h = land.ground(p.x, p.z);
    let best = Infinity,
      turn = 0;
    for (const a of [-0.36, -0.18, 0, 0.18, 0.36]) {
      const x = p.x + sin(heading + a) * 3 * roadStep,
        z = p.z + cos(heading + a) * 3 * roadStep;
      const cost = abs(land.ground(x, z) - h) + 5 * abs(heading + a - bearing) + 2 * abs(a);
      if (cost < best) {
        best = cost;
        turn = a;
      }
    }
    heading += 0.7 * turn;
    const next = { x: p.x + sin(heading) * roadStep, z: p.z + cos(heading) * roadStep };
    if (abs(land.ground(next.x, next.z) - h) / roadStep > 0.36) break;
    p = next;
  }
  return road;
}

/** Ports with a wall: the authored fortresses, most great ports and some middling ones.
 * Venice never had one: the lagoon was its wall. */
export function walled(town: Port['town']) {
  const profile = districts.ports[town.id];
  if (!growth.wall[town.rank as 1] || profile?.harbour === 'lagoon') return false;
  if (profile?.form?.wall !== undefined) return profile.form.wall > 0;
  return town.rank === 1 || profile?.harbour === 'fortified' || roll(Number(town.id.slice(3)), town.rank, 0x77) < 0.42;
}

function townWall(land: Land, port: Port, roads: Vec2[][], buildings: Building[]) {
  const curtains: Curtain[] = [];
  const { town } = port;
  if (!walled(town)) return { curtains, radius: 0 };
  const style = styleOf(town),
    form = formOf(town.id),
    radius = form.wall ?? growth.wall[town.rank as 1],
    id = Number(town.id.slice(3));
  const sides = form.sides ?? (town.rank === 1 ? 17 : 12);
  // A square medina was laid out with a rope: its corners do not wander.
  const wander = sides < 9 ? 0 : 0.2;
  const corners = Array.from({ length: sides }, (_, i) => {
    const a = port.headingRad + (2 * PI * (i + 0.5)) / sides;
    // The wall gives way before steep ground and water instead of ending at them.
    for (let r = radius * (1 - wander / 2 + wander * roll(id, i, 0x31)); r > radius * 0.62; r -= 14) {
      const p = { x: port.x + r * sin(a), z: port.z + r * cos(a) };
      if (land.shore(p.x, p.z) > 17 && quayMargin(port, p.x, p.z) > 26 && steepness(land, p.x, p.z) < 0.5) return p;
    }
    return undefined;
  });
  const gates = new Set<number>();
  for (const [i, a] of corners.entries()) {
    const b = corners[(i + 1) % sides];
    if (!a || !b) continue;
    const span = distance(a, b);
    let dry = true;
    for (let t = 6; t < span; t += 6) {
      const x = a.x + ((b.x - a.x) * t) / span,
        z = a.z + ((b.z - a.z) * t) / span;
      if (land.shore(x, z) < 9 || quayMargin(port, x, z) < 12) dry = false;
      // It climbs a hill, but not a cliff.
      if (abs(land.ground(x, z) - land.ground(x - (6 * (b.x - a.x)) / span, z - (6 * (b.z - a.z)) / span)) > 2.7)
        dry = false;
    }
    if (!dry) continue;
    // A road goes through a gate, and the wall stops at its towers.
    let gate: Vec2 | undefined;
    for (const road of roads)
      for (const p of road) {
        const t = ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (span * span);
        if (t < 0.12 || t > 0.88) continue;
        const q = { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) };
        if (distance(p, q) < roadStep * 0.6) gate ??= q;
      }
    // The outside of the wall is on the left of a clockwise walk: the gate looks that way.
    const yaw = atan2(b.x - a.x, b.z - a.z) + PI / 2;
    if (gate) {
      const cut = 7 / span,
        t = distance(a, gate) / span;
      const at = (k: number) => ({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k });
      curtains.push({ a, b: at(t - cut), style, town: town.id }, { a: at(t + cut), b, style, town: town.id });
      buildings.push({
        kind: 'gate',
        ...gate,
        yaw,
        w: 15,
        l: 9,
        floors: 3,
        seed: roll(id, i, 0x67),
        style,
        town: town.id,
        tier: 0,
      });
    } else curtains.push({ a, b, style, town: town.id });
    gates.add(i).add((i + 1) % sides);
  }
  for (const i of gates) {
    const p = corners[i]!;
    const yaw = atan2(port.x - p.x, port.z - p.z);
    buildings.push({
      kind: 'bastion',
      ...p,
      yaw,
      w: 13,
      l: 13,
      floors: 3,
      seed: roll(id, i, 0x68),
      style,
      town: town.id,
      tier: 0,
    });
  }
  return { curtains, radius };
}

/** Select actual lots near an avenue and two flanking squares for the towers, domes and
 * halls of the skyline, then give every quarter outside them its own parish church. */
function civicBuildings(port: Port, lots: Building[], land: Land) {
  const { rank, country, lon } = port.town;
  const own = Boolean(districts.ports[port.town.id]?.skyline);
  const c = cos(port.headingRad),
    s = sin(port.headingRad);
  const reach = [0, 500, 325, 253, 150][rank]!;
  const chosen: Building[] = [];
  const muslim = faithOf(country) === 'sunni';
  function crown(lot: Building, kind: BuildingKind) {
    lot.kind = kind;
    lot.tier = 0;
    lot.w = kind === 'church' ? 12 : 13.4;
    lot.l = kind === 'church' ? 21 : 13.4;
    chosen.push(lot);
  }
  function accent(x: number, z: number, kind: BuildingKind) {
    const target = { x: port.x + reach * (x * c + z * s), z: port.z + reach * (z * c - x * s) };
    // A village has few lots to choose from: its church takes the best one there is.
    let best = reach * (rank === 4 ? 0.8 : 0.23),
      lot: Building | undefined;
    for (const option of lots) {
      const metric = distance(option, target);
      if (metric >= best || option.kind !== 'house' || chosen.some((p) => distance(option, p) < 51)) continue;
      if (land.shore(option.x, option.z) < 20 || steepness(land, option.x, option.z) > 0.36) continue;
      lot = option;
      best = metric;
    }
    if (lot) crown(lot, kind);
  }
  // A city with a skyline of its own needs no borrowed towers.
  if (rank < 4 && !own)
    for (const dir of [-1, 1]) {
      accent(dir * 0.48, 0.12, dir > 0 ? 'fort' : 'hall');
      if (rank < 3) {
        accent(dir * 0.32, 0.41, dir > 0 ? 'dome' : 'bell');
        accent(dir * 0.64, 0.26, dir > 0 ? 'bell' : 'dome');
      }
      if (rank === 1) {
        accent(dir * 0.75, 0.04, dir > 0 ? 'hall' : 'fort');
        accent(dir * 0.25, 0.68, dir > 0 ? 'bell' : 'dome');
      }
    }
  if (rank < 4) {
    if (!own) accent(0, 0.53, 'hall');
  } else accent(lots.length % 2 ? 0.62 : -0.62, 0.3, muslim ? 'mosque' : 'church');
  if (rank === 4) return chosen;
  const parish = rank === 1 ? 270 : 230;
  for (const lot of lots) {
    if (lot.kind !== 'house' || lot.seed < 0.55 || lon === undefined) continue;
    if (chosen.some((p) => distance(lot, p) < parish)) continue;
    if (land.shore(lot.x, lot.z) < 24 || steepness(land, lot.x, lot.z) > 0.28) continue;
    crown(lot, muslim ? 'mosque' : 'church');
  }
  return chosen;
}

/** An angle brought within half a turn of zero. */
const bend = (a: number) => atan2(sin(a), cos(a));

/** Set the city's own great buildings on real ground: each as near to its place in the
 * profile as the coast and the hills allow, clear of the quay and of one another. */
/** Finds the ground for every monument in a city profile. */
export function placeMonuments(land: Land, port: Port): Building[] {
  const { town } = port,
    style = styleOf(town);
  const placed: (Building & { room: number })[] = [];
  const others = ports.filter((p) => p !== port && distance(p, port) < 3000);
  function set(monument: Monument, at: Vec2, n: number) {
    const room = monumentRoom(monument);
    placed.push({
      kind: 'monument',
      monument,
      ...at,
      // It faces the harbour from wherever it found room.
      yaw: port.headingRad + 0.35 * bend(atan2(at.x - port.x, at.z - port.z) - port.headingRad) + (monument.yaw ?? 0),
      w: room * 1.1,
      l: room * 1.1,
      floors: 3,
      seed: roll(Number(town.id.slice(3)), n, 0xd7),
      style,
      town: town.id,
      tier: 0,
      room,
    });
  }
  const skyline = districts.ports[town.id]?.skyline ?? [];
  // The heights were raised for these: they stand exactly on top.
  for (const hill of land.hills.of(port)) set(hill.monument, hill, skyline.indexOf(hill.monument));
  for (const [n, spec] of skyline.entries()) {
    if (spec.crag) continue;
    // Better a little smaller than missing from the skyline.
    for (const shrink of [1, 0.84, 0.7, 0.6]) {
      const monument = { ...spec, size: shrink * (spec.size ?? 1) };
      const room = monumentRoom(monument);
      const at = spotNear(
        placeIn(port, spec.at),
        330,
        (p) =>
          quayMargin(port, p.x, p.z) > room * 0.7 &&
          others.every((o) => quayMargin(o, p.x, p.z) > room) &&
          placed.every((o) => distance(o, p) > 0.92 * (o.room + room)) &&
          steepness(land, p.x, p.z) < 0.3 &&
          dryRound(land.shore, p, room * 0.8),
      );
      if (!at) continue;
      set(monument, at, n);
      break;
    }
  }
  return placed.map(({ room: _, ...b }) => b);
}

/** A small harbour light on the point that sees the most water, for the busier ports without
 * a named one. Generated: no real light is claimed for the place. */
function harbourLight(land: Land, port: Port, lights: readonly Vec2[], style: Style): Building | undefined {
  const { rank } = port.town,
    id = Number(port.town.id.slice(3));
  if (rank === 4 || (rank === 3 && roll(id, 5, 0xb1) > 0.4)) return;
  if (lights.some((l) => distance(l, port) < 5000)) return;
  let best = 0.4,
    found: Building | undefined;
  for (let k = 0; k < 90; k++) {
    const a = 2.4 * k,
      r = 150 + 9 * k;
    let x = port.x + r * sin(a),
      z = port.z + r * cos(a);
    const d = land.shore(x, z);
    if (d < -40 || d > 90) continue;
    const g = gradient(land.shore, x, z, 10);
    x += g.x * (22 - d);
    z += g.z * (22 - d);
    const shore = land.shore(x, z);
    if (shore < 15 || shore > 40 || quayMargin(port, x, z) < 22 || steepness(land, x, z) > 0.5) continue;
    if (ports.some((o) => o !== port && distance(o, { x, z }) < 260)) continue;
    const score = exposure(land, x, z, 190) - r / 4000;
    if (score <= best) continue;
    best = score;
    const back = gradient(land.shore, x, z, 16);
    const yaw = atan2(back.x, back.z);
    found = {
      kind: 'beacon',
      x,
      z,
      yaw,
      w: 14,
      l: 9,
      floors: 3,
      seed: roll(id, 7, 0xb2),
      style,
      town: port.town.id,
      tier: 0,
    };
  }
  return found;
}

/** One town, from its packed old quarter to the last garden house down the coast road.
 * `lights` are the named lighthouses, so that no port gets a second one beside them. */
export function growTown(land: Land, port: Port, lights: readonly Vec2[] = []): Settlement {
  const { town } = port;
  const rank = town.rank as 1;
  const id = Number(town.id.slice(3)),
    style = styleOf(town);
  const reach = growth.reach[rank],
    depth = growth.depth[rank],
    form = formOf(town.id),
    core = form.core ?? growth.core[rank];
  const others = ports.filter((p) => p !== port && distance(p, port) < reach + 2000);
  const mine = (x: number, z: number, r: number) =>
    others.every((o) => distance(o, { x, z }) / growth.reach[o.town.rank as 1] > r / reach);
  const buildings: Building[] = [];
  const roads = [-1, 1].map((dir) => shoreRoad(land, port, dir, reach * 1.35, others));
  const inland = rank === 1 ? [-0.42, 0.38] : [0.6 * (roll(id, 3, 0x91) - 0.5)];
  for (const a of inland) roads.push(valleyRoad(land, port, port.headingRad + a, reach * (rank < 3 ? 0.62 : 0.8)));
  const kerb = new Neighbours<Vec2 & { dx: number; dz: number }>(40);
  for (const road of roads)
    for (const [i, p] of road.entries()) {
      const q = road[i + 1] ?? p,
        o = road[i - 1] ?? p;
      kerb.add({ ...p, dx: q.x - o.x, dz: q.z - o.z });
    }
  const { curtains, radius: wall } = townWall(land, port, roads, buildings);
  const light = harbourLight(land, port, lights, style);
  if (light) buildings.push(light);
  const monuments = placeMonuments(land, port);
  const hills = land.hills.of(port);
  // Nobody but its garrison lives under the wall of a height.
  const squares = monuments.map(({ x, z, monument }) => {
    const hill = hills.find((h) => h.monument === monument);
    return { x, z, room: hill ? hill.top + 0.24 * hill.run : monumentRoom(monument!) };
  });
  const inSquare = (p: Vec2, margin: number) => squares.some((q) => distance(p, q) < q.room + margin);
  // A wall gives way to what stands across its line.
  for (let i = curtains.length - 1; i >= 0; i--) {
    const { a, b } = curtains[i]!;
    if ([0, 0.25, 0.5, 0.75, 1].some((t) => inSquare({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, 1)))
      curtains.splice(i, 1);
  }
  for (let i = buildings.length - 1; i >= 0; i--) if (inSquare(buildings[i]!, 6)) buildings.splice(i, 1);
  const towers = new Neighbours<Vec2>(40);
  for (const { a, b } of curtains)
    for (let t = 0, span = distance(a, b); t <= span; t += 8)
      towers.add({ x: a.x + ((b.x - a.x) * t) / span, z: a.z + ((b.z - a.z) * t) / span });
  for (const p of buildings) towers.add(p);

  const lots: (Building & { rankOrder: number })[] = [];
  const s = growth.lattice,
    n = Math.ceil(reach / s);
  const c = cos(port.headingRad),
    sn = sin(port.headingRad);
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const u = (i + 0.24 * (roll(i, j, id) - 0.5)) * s,
        v = (j + 0.24 * (roll(i, j, id ^ 0x5a5a) - 0.5)) * s;
      const r = hypot(u, v);
      if (r > reach) continue;
      const draw = roll(i, j, id ^ 0x1234);
      const old = 1 - smooth(core * 0.84, core * 1.3, r);
      const thin = 1 - r / reach;
      // Reject on the cheap bound first: most of the lattice lies in the sea or the hills.
      if (draw > max(0.95 * old, 0.92 * thin ** 0.5)) continue;
      const x = port.x + u * c + v * sn,
        z = port.z + v * c - u * sn;
      const d = land.shore(x, z);
      if (d < growth.shore || d > depth * 1.1) continue;
      if (quayMargin(port, x, z) < 13 || !mine(x, z, r)) continue;
      if (others.some((o) => distance(o, { x, z }) < 260 && quayMargin(o, x, z) < 13)) continue;
      const lane = kerb.nearest(x, z, 40);
      if (lane && lane.range < 11.5) continue;
      if (towers.nearest(x, z, 15) || inSquare({ x, z }, 4)) continue;
      const slope = steepness(land, x, z);
      const limit = growth.steep[0] * old + growth.steep[1] * (1 - old);
      const altitude = land.ground(x, z);
      const quarter = smooth(-0.3, 0.3, pigment(0.0068 * x + 0.002 * z, 0.0068 * z - 0.002 * x));
      const ribbon = 0.72 * thin ** 1.15 * (1 - smooth(depth * 0.2, depth, d)) * (0.12 + 0.88 * quarter);
      const frontage = lane ? 0.62 * thin ** 0.7 * (1 - smooth(18, 34, lane.range)) : 0;
      // Everyone wants to live by the water: the front fills up before the lanes behind it.
      const seafront = 0.92 * (1 - smooth(34, 74, d)) * (1 - smooth(0.34, 0.9, r / reach));
      // A field of fire lies open outside the wall, except where the harbour suburb lines the water.
      const glacis = wall ? smooth(wall * 1.02, wall * 1.22, r) + (1 - smooth(wall * 0.9, wall, r)) : 1;
      const chance =
        max(0.95 * old, ribbon, frontage, seafront) *
        min(1, 0.18 + glacis + 0.85 * seafront) *
        (1 - smooth(limit - 0.12, limit, slope)) *
        (1 - smooth(150, 240, altitude));
      if (draw > chance) continue;
      const seed = roll(i, j, id ^ 0x7777),
        other = roll(i, j, id ^ 0x3333);
      // Fronts follow the street, then the shore, then the slope, and else the quay.
      let back = { x: sn, z: c };
      if (lane && lane.range < 30) {
        // In line with the road, but never with a blank back to the water.
        const inland = gradient(land.shore, x, z, 12);
        const side = inland.x * lane.at.dz - inland.z * lane.at.dx > 0 ? 1 : -1;
        back = { x: side * lane.at.dz, z: -side * lane.at.dx };
      } else if (d < 80) back = gradient(land.shore, x, z, 12);
      else if (slope > 0.1) back = gradient(land.ground, x, z, 14);
      // Gables turn to the street here and there. In the packed old town fewer do.
      const across = other > 0.72 + 0.16 * old;
      const storeys = 1.35 + ((form.storeys ?? growth.storeys[rank]) - 1.35) * old ** 1.6 + 0.25 * thin;
      const floors = max(1, min(6, Math.round(storeys + 2.3 * (seed - 0.5))));
      lots.push({
        kind: 'house',
        x,
        z,
        yaw: atan2(back.x, back.z) + 0.24 * (other - 0.5) + (across ? PI / 2 : 0),
        open: across,
        w: 7.5 + 4.2 * roll(j, i, id ^ 0x4444),
        l: 7.8 + 3.2 * roll(i, j, id ^ 0x2222),
        floors,
        seed,
        style,
        town: town.id,
        tier: 0,
        rankOrder: draw / max(0.001, chance),
      });
    }
  // Keep the surest lots when a wide plain would take more houses than the budget.
  lots.sort((a, b) => a.rankOrder - b.rankOrder);
  lots.length = min(lots.length, form.houses ?? growth.houses[rank]);
  const civic = civicBuildings(port, lots, land);
  for (const { rankOrder: _, ...lot } of lots) {
    if (lot.kind === 'house') {
      if (civic.some((p) => distance(p, lot) < (p.kind === 'church' ? 18.5 : 16))) continue;
      const order = roll(floor(lot.x), floor(lot.z), 0x99);
      lot.tier = order < 0.64 ? 0 : order < 0.86 ? 1 : 2;
    }
    buildings.push(lot);
  }
  buildings.push(...monuments);
  crowd(buildings);
  return { buildings, curtains, roads, trees: orchards(land, port, reach, core, wall, buildings, roads), taken: [] };
}

/** Metres between the middles of two houses at which one still darkens the lane beside the other. */
const lane = { touching: 9, open: 19 };

/** Measure how narrow the lane beside each wall is, for the shade painted at its foot. */
function crowd(buildings: Building[]) {
  const near = new Neighbours<Building>(lane.open);
  for (const b of buildings) near.add(b);
  for (const b of buildings) {
    if (b.kind !== 'house') continue;
    const hemmed: Building['hemmed'] = [0, 0, 0, 0];
    near.each(b.x, b.z, (o) => {
      const dx = o.x - b.x,
        dz = o.z - b.z,
        range = hypot(dx, dz);
      if (o === b || range > lane.open) return;
      const close = 1 - smooth(lane.touching, lane.open, range);
      for (let face = 0; face < 4; face++) {
        const a = b.yaw + (face * PI) / 2;
        const ahead = -(sin(a) * dx + cos(a) * dz) / range;
        hemmed[face] = max(hemmed[face]!, close * smooth(0.45, 0.85, ahead));
      }
    });
    b.hemmed = hemmed;
  }
}

/** Olives, citrus and garden cypresses in short straight rows behind the last houses. */
function orchards(
  land: Land,
  port: Port,
  reach: number,
  core: number,
  wall: number,
  buildings: Building[],
  roads: Vec2[][],
) {
  const trees: Tree[] = [];
  const built = new Neighbours<Vec2>(24);
  for (const b of buildings) built.add(b);
  for (const road of roads) for (const p of road) built.add(p);
  const id = Number(port.town.id.slice(3)),
    cell = 58,
    extent = min(1500, reach * 1.15),
    n = Math.ceil(extent / cell);
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const cx = port.x + (i + 0.6 * (roll(i, j, id ^ 0xa1) - 0.5)) * cell,
        cz = port.z + (j + 0.6 * (roll(i, j, id ^ 0xa2) - 0.5)) * cell;
      const r = hypot(cx - port.x, cz - port.z);
      if (r < max(core * 0.95, wall * 1.08) || r > extent) continue;
      if (roll(i, j, id ^ 0xa3) > 0.62 * (1 - 0.7 * (r / extent))) continue;
      const d = land.shore(cx, cz);
      if (d < 46 || d > 900) continue;
      const slope = steepness(land, cx, cz);
      if (slope > 0.34 || land.ground(cx, cz) > 210) continue;
      const g = gradient(land.ground, cx, cz, 14);
      const angle = slope > 0.06 ? atan2(g.x, g.z) : port.headingRad + 0.5 * roll(i, j, id ^ 0xa4);
      const c = cos(angle),
        s = sin(angle);
      const cols = 3 + floor(4 * roll(i, j, id ^ 0xa5)),
        rows = 3 + floor(3 * roll(i, j, id ^ 0xa6));
      for (let a = 0; a < cols; a++)
        for (let b = 0; b < rows; b++) {
          const u = (a - (cols - 1) / 2) * 7.6,
            v = (b - (rows - 1) / 2) * 8.2;
          const x = cx + u * c + v * s,
            z = cz + v * c - u * s;
          const seed = roll(i * 16 + a, j * 16 + b, id ^ 0xa7);
          if (seed < 0.08 || land.shore(x, z) < 30 || built.nearest(x, z, 11.5)) continue;
          if (others(port, x, z)) continue;
          trees.push({ x, z, kind: 'olive', size: 0.5 + 0.2 * seed, seed });
        }
    }
  return trees;
}
const others = (port: Port, x: number, z: number) =>
  ports.some((o) => o !== port && abs(o.x - x) < 260 && abs(o.z - z) < 260 && quayMargin(o, x, z) < 14);

/** Square cells of open country, each with at most one farm, chapel, mill or fold. */
const countryCell = 620;
/** Coastal watch: each long stretch keeps a lookout on its boldest headland. */
const watchCell = 1700;
const beachCell = 900;

/** How much of the horizon around a point is water: near one on the tip of a cape. */
export function exposure(land: Land, x: number, z: number, r = 260) {
  let wet = 0;
  for (let i = 0; i < 16; i++) {
    const a = (i * PI) / 8;
    if (land.shore(x + r * sin(a), z + r * cos(a)) < 0) wet++;
  }
  return wet / 16;
}

export function createSettlements(land: Land, lights: readonly Vec2[] = []) {
  const towns = new Map<string, Settlement>();
  const cells = new Map<string, Building[]>();
  function town(port: Port) {
    let grown = towns.get(port.town.id);
    if (!grown) {
      if (towns.size > 48) towns.delete(towns.keys().next().value!);
      grown = growTown(land, port, lights);
      towns.set(port.town.id, grown);
    }
    return grown;
  }
  /** The nearest town decides how the country around it builds. */
  function region(x: number, z: number) {
    let nearest = ports[0]!,
      best = Infinity,
      crowd = 1;
    for (const p of ports) {
      const range = hypot(p.x - x, p.z - z);
      if (range < best) {
        best = range;
        nearest = p;
      }
      crowd = min(crowd, range / growth.reach[p.town.rank as 1]);
    }
    return { style: styleOf(nearest.town), country: nearest.town.country, lon: nearest.town.lon, range: best, crowd };
  }
  function cached(kind: string, i: number, j: number, make: () => Building[]) {
    const key = kind + i + ',' + j;
    let found = cells.get(key);
    if (!found) {
      if (cells.size > 4000) cells.clear();
      found = make();
      cells.set(key, found);
    }
    return found;
  }
  const lookInland = (x: number, z: number) => {
    const g = gradient(land.shore, x, z, 16);
    return atan2(g.x, g.z);
  };

  function country(i: number, j: number): Building[] {
    if (roll(i, j, 0xc0) > 0.72) return [];
    for (let attempt = 0; attempt < 7; attempt++) {
      const x = (i + 0.12 + 0.76 * roll(i, j, 0xc1 + attempt)) * countryCell,
        z = (j + 0.12 + 0.76 * roll(i, j, 0xd1 + attempt)) * countryCell;
      const d = land.shore(x, z);
      if (d < 34 || d >= 511) continue;
      const h = land.ground(x, z),
        slope = steepness(land, x, z);
      if (h < 1.4 || h > 420 || slope > 0.42) continue;
      const here = region(x, z);
      if (here.crowd < 0.62) continue;
      const seed = roll(i, j, 0xc7),
        pick = roll(i, j, 0xc8),
        yaw =
          slope > 0.08 ? atan2(gradient(land.ground, x, z, 14).x, gradient(land.ground, x, z, 14).z) : lookInland(x, z);
      const base = { x, z, yaw, seed, style: here.style, tier: 0 as const };
      // Few people farm far from any town. Shepherds do.
      const lonely = here.range > 5200;
      if (pick > 0.3 && (slope > 0.2 || (lonely && pick < 0.6)))
        return [{ ...base, kind: 'fold', w: 22, l: 16, floors: 1, tier: seed < 0.5 ? 0 : 1 }];
      const maghreb = faithOf(here.country) === 'sunni' && here.style !== 'ottoman';
      // Hermitages and shrines take the slopes that no farmer wants.
      if (pick < 0.17 || slope > 0.2)
        return [{ ...base, kind: maghreb ? 'koubba' : 'chapel', w: maghreb ? 6 : 7, l: maghreb ? 6 : 11, floors: 1 }];
      if (pick < 0.29 && h > 7 && manners[here.style].mill)
        return [{ ...base, kind: 'windmill', w: 7, l: 7, floors: 2 }];
      if (pick > 0.8 && slope < 0.18) return hamlet(i, j, base, maghreb);
      return [{ ...base, kind: 'farm', w: 13 + 4 * seed, l: 8.5, floors: 2 }];
    }
    return [];
  }
  function hamlet(i: number, j: number, base: Omit<Building, 'kind' | 'w' | 'l' | 'floors'>, maghreb: boolean) {
    const homes: Building[] = [
      { ...base, kind: maghreb ? 'koubba' : 'chapel', w: maghreb ? 6 : 7, l: maghreb ? 6 : 11, floors: 1 },
    ];
    const count = 5 + floor(6 * base.seed);
    for (let k = 0; k < count; k++) {
      const a = 2.4 * k + 6 * base.seed,
        r = 15 + 8.4 * Math.sqrt(k * 1.8);
      const x = base.x + r * sin(a),
        z = base.z + r * cos(a);
      if (land.shore(x, z) < 26 || steepness(land, x, z) > 0.3) continue;
      if (homes.some((p) => distance(p, { x, z }) < 13.4)) continue;
      homes.push({
        ...base,
        kind: 'house',
        x,
        z,
        yaw: base.yaw + 0.5 * (roll(i, k, j ^ 0xe1) - 0.5) + (roll(i, k, j ^ 0xe2) > 0.7 ? PI / 2 : 0),
        open: roll(i, k, j ^ 0xe2) > 0.7,
        w: 7 + 3 * roll(i, k, j ^ 0xe3),
        l: 7.4 + 2 * roll(i, k, j ^ 0xe4),
        floors: 1 + floor(2 * roll(i, k, j ^ 0xe5)),
        seed: roll(i, k, j ^ 0xe6),
        tier: k < 5 ? 0 : 1,
      });
    }
    return homes;
  }

  function watch(i: number, j: number): Building[] {
    let best = 0.41,
      found: Building[] = [];
    for (let k = 0; k < 40; k++) {
      let x = (i + roll(i, j, 0x1000 + k)) * watchCell,
        z = (j + roll(i, j, 0x2000 + k)) * watchCell;
      // Walk to the coast: a random point of the cell is rarely on it.
      let d = land.shore(x, z);
      if (abs(d) > 500) continue;
      for (let hop = 0; hop < 2; hop++) {
        const g = gradient(land.shore, x, z, 10),
          to = 42 - d;
        x += g.x * to;
        z += g.z * to;
        d = land.shore(x, z);
      }
      if (d < 26 || d > 90) continue;
      const h = land.ground(x, z);
      if (h < 3 || h > 170 || steepness(land, x, z) > 0.6) continue;
      const score = exposure(land, x, z) + 0.0016 * min(h, 90);
      if (score <= best) continue;
      const here = region(x, z);
      if (here.crowd < 0.34) continue;
      best = score;
      const base = { x, z, yaw: lookInland(x, z), seed: roll(i, j, 0x91), style: here.style };
      found = [{ ...base, kind: 'watchtower', w: 10, l: 10, floors: 3, tier: 0 }];
    }
    return found;
  }

  function beach(i: number, j: number): Building[] {
    if (roll(i, j, 0xb0) > 0.8) return [];
    for (let k = 0; k < 12; k++) {
      let x = (i + roll(i, j, 0x3000 + k)) * beachCell,
        z = (j + roll(i, j, 0x4000 + k)) * beachCell;
      let d = land.shore(x, z);
      if (abs(d) > 450) continue;
      for (let hop = 0; hop < 2; hop++) {
        const g = gradient(land.shore, x, z, 8),
          to = 17 - d;
        x += g.x * to;
        z += g.z * to;
        d = land.shore(x, z);
      }
      if (d < 13 || d > 22 || land.ground(x, z) > 4 || steepness(land, x, z) > 0.14) continue;
      const here = region(x, z);
      // Boats are hauled out near a village, clear of the built quays.
      if (here.range > 3600 || here.crowd < 0.3) continue;
      const base = { x, z, yaw: lookInland(x, z), seed: roll(i, j, 0xb7), style: here.style };
      return [{ ...base, kind: 'boats', w: 34, l: 13, floors: 1, tier: 0 }];
    }
    return [];
  }

  return {
    town,
    /** Everything within `range` of a point, nearest towns first. `taken` keeps generated
     * buildings away from the named places. */
    around(center: Vec2, range: number, taken: Settlement['taken'] = []): Settlement {
      const all: Settlement = { buildings: [], curtains: [], roads: [], trees: [], taken };
      const inside = (p: Vec2) => max(abs(p.x - center.x), abs(p.z - center.z)) < range;
      const clear = (p: Vec2, room = 10) => taken.every((t) => distance(t, p) > t.r + room);
      const near = ports
        .filter((p) => distance(p, center) < range * Math.SQRT2 + growth.reach[p.town.rank as 1])
        .sort((a, b) => distance(a, center) - distance(b, center));
      for (const port of near) {
        const { buildings, curtains, roads, trees } = town(port);
        for (const b of buildings) if (inside(b) && clear(b)) all.buildings.push(b);
        for (const w of curtains) if (inside(w.a) && inside(w.b)) all.curtains.push(w);
        for (const r of roads) if (r.some(inside)) all.roads.push(r);
        for (const t of trees) if (inside(t) && clear(t, 5)) all.trees.push(t);
      }
      const placed: Building[] = [];
      function scan(kind: string, size: number, room: number, make: (i: number, j: number) => Building[]) {
        for (let i = floor((center.x - range) / size); i <= (center.x + range) / size; i++)
          for (let j = floor((center.z - range) / size); j <= (center.z + range) / size; j++) {
            const group = cached(kind, i, j, () => make(i, j));
            if (!group.length || !inside(group[0]!) || !clear(group[0]!, 90)) continue;
            // Cells know nothing of each other: the first claim on a place wins.
            if (placed.some((p) => distance(p, group[0]!) < room)) continue;
            placed.push(...group);
          }
      }
      scan('w', watchCell, 700, watch);
      scan('b', beachCell, 70, beach);
      scan('c', countryCell, 110, country);
      all.buildings.push(...placed);
      return all;
    },
  };
}
export type Settlements = ReturnType<typeof createSettlements>;
