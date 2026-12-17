import type { Scene } from '@babylonjs/core/scene';
import type { Vec2 } from '@aos/contracts';
import { Masonry, masonryMesh } from '../port/artMesh';
import { districts } from '../port/district';
import { distance, ports } from './geography';
import { radius } from './coastalMesh';
import type { Terrain } from './relief';
import { asleep, districtExtent, litRoom, localStyle, roofTone, styles, washTone, type Palette } from './townStyles';
import { arch, belfry, cupola, cypress, flag, iron, panel, tiledRoof, wallRungs } from './townArchitecture';
import { outerQuay } from './outerQuay';

interface Site extends Vec2 {
  y: number;
  flat: boolean;
  r: number;
  /** Chart position: the block a house belongs to must not change with the terrain tile. */
  chart: Vec2;
}

interface Neighbourhood extends Vec2 {
  rank: number;
  headingRad: number;
  palette: Palette;
  halfWidth: number;
  lots: Site[];
}

type Landmark = 'bell' | 'dome' | 'fort' | 'hall';

/** Select actual dry lots close to an avenue and two flanking squares.
 * Cluster towers and domes at intervals along the high roofs. */
function districtsOnHill(port: Neighbourhood) {
  const { rank, headingRad } = port;
  const civic = new Map<Site, Landmark>();
  if (rank > 3) return civic;
  const c = Math.cos(headingRad),
    s = Math.sin(headingRad);
  const reach = 500 / rank ** 0.62;
  function accent(x: number, z: number, kind: Landmark) {
    const target = { x: port.x + reach * (x * c + z * s), z: port.z + reach * (z * c - x * s) };
    let best = reach * 0.23,
      chosen: Site | undefined;
    for (const lot of port.lots) {
      const metric = distance(lot, target);
      if (metric >= best || [...civic.keys()].some((p) => distance(lot, p) < 51)) continue;
      chosen = lot;
      best = metric;
    }
    if (chosen) civic.set(chosen, kind);
  }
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
  accent(0, 0.53, 'hall');
  return civic;
}

function landmark(m: Masonry, p: Palette, lot: Site, kind: Landmark) {
  const { x, y, z, r } = lot;
  m.place(x, z, (r - 0.5) * 0.27, () => {
    m.box(p.slate, 0, y - 1.6, 0, 13.4, 5.3, 13.4, 0.85);
    if (kind === 'fort' || kind === 'bell') {
      const bell = kind === 'bell';
      const w = bell ? 5.9 : 9.1;
      belfry(m, p, 0, y, 0, w, (bell ? 21 : 15) + r * 7, bell && p.flatRoof < 0.7);
      for (const dir of [-1, 1]) cypress(m, dir * 5.87, y + 0.97, dir * 4.85, 8.5 + r * 6, 1);
      return;
    }
    const height = kind === 'dome' ? 12.4 + r * 4.5 : 15 + r * 5;
    m.walls(p.stone, 0, 0, 13, 12, wallRungs(y, y + height, kind !== 'dome'), 0.9);
    for (const level of [5.1, height - 0.23]) m.box(p.stone, 0, y + level, 0, 13.77, 0.46, 12.8);
    for (let i = 0; i < 4; i++)
      m.place(0, 0, i * Math.PI * 0.5, () => {
        const front = i % 2 ? -6.65 : -6.15;
        for (const n of [-1, 0, 1]) {
          const u = n * 3.93;
          if (i % 2) panel(m, iron, u, y + 1.12, front, 1.96, 2.77);
          else arch(m, u, y + 0.99, front, 1.48, 2.17, p.stone, 5);
          for (let h = 6; h < height - 2; h += 3.8) {
            panel(m, p.shutter, u, y + h, front, 2.61, 2.47);
            panel(m, iron, u, y + h, front - 0.047, 1.72, 2.47);
          }
        }
      });
    if (kind === 'dome') cupola(m, p, 0, y + height, 0, 5.97, true);
    else {
      m.place(0, -6, 0, () => tiledRoof(m, 13, 12, y + height, roofTone(p, 0, lot.chart.x, lot.chart.z), false));
      flag(m, 0, y + height + 3, 0, 1.61, p.banner);
    }
  });
}

/** Distant houses keep the street silhouette, sun-facing shutters, shade
 * cloth and skyline details in one batch, with no draw call per house. */
function house(m: Masonry, glass: Masonry, p: Palette, lot: Site) {
  const { x, z, y, r } = lot;
  const variation = 0.5 + 0.5 * Math.sin(r * 311);
  const w = 7.8 + variation * 4.8,
    l = 8.2 + Math.abs(Math.cos(r * 81)) * 3.9;
  const floors =
    1 +
    Number(r > 0.18) +
    Number(variation > 0.26) +
    Number(Math.sin(r * 294) > 0.42) +
    Number(r > 0.88 && variation < 0.66);
  const h = 3.1 * floors + 0.7,
    top = y + h;
  const shade = (0.73 + 0.29 * variation) * washTone(0, lot.chart.x, lot.chart.z);
  const plaster = p.plaster[Math.floor(r * p.plaster.length) % p.plaster.length]!;
  const shutter = variation < 0.38 ? p.shutter : 0x503932;
  const flat = lot.flat || Math.abs(Math.sin(r * 592)) < p.flatRoof;
  const yaw = 0.21 * Math.sin(r * 82) + (variation > 0.62 ? Math.PI / 2 : 0);
  const tile = roofTone(p, 0, lot.chart.x, lot.chart.z);
  const roof = variation > 0.7 && floors > 1;
  m.place(x, z, yaw, () => {
    m.walls(plaster, 0, 0, w, l, wallRungs(y + 0.45, top, !flat, y - 4), shade);
    m.box(p.slate, 0, y - 0.45, 0, w + 0.3, 1.8, l + 0.3, shade);
    if (flat) {
      m.box(p.stone, 0, top + 0.25, 0, w + 0.6, 0.5, l + 0.6, shade);
      if (variation > 0.46) m.box(plaster, w * 0.21, top + 1.45, 0, w * 0.42, 2.1, l * 0.53, shade);
    } else if (roof) {
      m.place(0, -l / 2, 0, () => tiledRoof(m, w, l, top, tile, false));
    } else {
      const peak = top + 1.21 + 2.63 * variation;
      for (const dir of [-1, 1]) {
        const f = (dir * l) / 2,
          edge = (dir * w) / 2,
          other = -edge;
        m.face(
          tile,
          [edge, top, f + dir * 0.33],
          [other, top, f + dir * 0.33],
          [other, peak, 0],
          [edge, peak, 0],
          shade,
        );
        m.face(plaster, [edge, top, f], [edge, peak, 0], [edge, top, -f], [edge, top, f], shade);
      }
      if (variation > 0.28) m.box(p.stone, w * 0.25, top + 1.8, 1, 0.83, 3.8, 0.83, shade);
    }
    if (r > 0.92 && variation > 0.29) cypress(m, w * 0.5 + 0.71, y, -l * 0.48, 6.1 + variation * 8, 0.9);
    for (let face = 0; face < 4; face++) {
      m.place(0, 0, (face * Math.PI) / 2, () => {
        const front = -(face % 2 ? w : l) * 0.5 - 0.08;
        const span = face % 2 ? l : w;
        const bays = span > 10.2 ? 3 : 2;
        panel(m, 0x84604b, 0, top - 0.48, front, span, 0.48, shade);
        for (let floor = 0; floor < floors; floor++) {
          for (let bay = 0; bay < bays; bay++) {
            const door = bay === 0 && floor === 0;
            const u = span * ((bay + 0.5) / bays - 0.5);
            panel(m, shutter, u, y + floor * 3.1 + (door ? 0 : 0.92), front, 1.52, door ? 2.55 : 1.55, shade);
          }
        }
        if (!(face % 2) && variation > 0.59) {
          const cloth = r < 0.53 ? p.shutter : p.banner;
          const a = span * 0.35;
          m.face(
            cloth,
            [-a, y + 2.48, front - 1.5],
            [a, y + 2.48, front - 1.5],
            [a, y + 3.26, front],
            [-a, y + 3.26, front],
          );
          panel(m, cloth, 0, y + 2.17, front - 1.5, a * 2, 0.31);
        }
      });
    }
  });
  // Some houses sleep. A lit front shows neighbouring windows of one room, where it used
  // to light every other floor in one column, and never more windows than it lit then.
  if (asleep(0, lot.chart.x, lot.chart.z)) return;
  for (let face = 0; face < 4; face++) {
    if (Math.sin(face * 9 + r * 11) < -0.26) continue;
    const span = face % 2 ? l : w;
    const bays = span > 10.2 ? 3 : 2;
    const front = -(face % 2 ? w : l) * 0.5 - 0.16;
    const cap = floors > 1 ? (floors + (face % 2)) >> 1 : 1;
    glass.place(x, z, yaw + (face * Math.PI) / 2, () => {
      for (const [floor, bay] of litRoom(0, lot.chart.x, lot.chart.z, floors, bays, cap, face))
        panel(glass, 0xfcbb69, span * ((bay + 0.5) / bays - 0.5), y + floor * 3.1 + 1.06, front, 1.14, 1.17, shade);
    });
  }
}

export function outskirts(scene: Scene, data: Pick<Terrain, 'center' | 'sites' | 'heights' | 'colors'>) {
  const { sites, center } = data;
  const neighbours: Neighbourhood[] = ports
    .filter((p) => distance(p, center) < radius * Math.SQRT2 + 520)
    .map(({ x, z, town, headingRad }) => ({
      x: x - center.x,
      z: z - center.z,
      headingRad,
      rank: town.rank,
      halfWidth: districtExtent(town.rank).halfWidth,
      palette: styles[districts.ports[town.id]?.style ?? localStyle(town.country)],
      lots: [],
    }));
  const m = new Masonry(),
    glass = new Masonry();
  for (let i = 0; i < sites.length; i += 5) {
    const lot = {
      x: sites[i]!,
      z: sites[i + 1]!,
      y: sites[i + 2]!,
      flat: sites[i + 3] === 2,
      r: sites[i + 4]!,
      chart: { x: sites[i]! + center.x, z: sites[i + 1]! + center.z },
    };
    const port = neighbours.reduce((a, b) => (distance(a, lot) < distance(b, lot) ? a : b));
    port.lots.push(lot);
  }
  for (const port of neighbours) {
    if (!port.lots.length) continue;
    const monuments = districtsOnHill(port);
    for (const lot of port.lots) {
      const kind = monuments.get(lot);
      if (kind) landmark(m, port.palette, lot, kind);
      else house(m, glass, port.palette, lot);
    }
    outerQuay(m, data, port, glass);
  }
  return {
    blocks: masonryMesh(scene, 'Outer districts', m.data('render')),
    lamps: masonryMesh(scene, 'Distant windows', glass.data('render')),
  };
}
