import { Masonry, type PackedMasonry } from '../port/masonry';
import { districts } from '../port/district';
import type { Town } from './chart';
import silhouettes from './landmarkSilhouettes.json';
import { roll } from './settlement';
import { baysOf, facade, storey } from './facadePaint';
import { traditions, pitch, storeys as regionalFloors } from './houseKit';
import { gable, hip, slab } from './shoreArt';
import { landmarks, terraceRise, townForm, townPalette } from './townForm';
import { bankTone, districtExtent, occlusion, roofTone, washTone } from './townStyles';

/** The waterfront of a port too far off for its full model: the same quay, terraces and
 * monument in under two hundred boxes. The real waterfront takes its place at about 2.3 km. */
export interface FarTown {
  id: string;
  walls: PackedMasonry;
}

interface Silhouette {
  x: number;
  z: number;
  /** Metres across one cell, and front to back. */
  cell: number;
  deep: number;
  /** The highest point: x, z and height. */
  peak: number[];
  /** Column, row, height and colour of each solid cell, one after the other. */
  cells: number[];
}

export function farTown(town: Town): FarTown {
  const m = new Masonry();
  const form = townForm(town),
    p = townPalette(town, form.style),
    rise = terraceRise(form);
  const { halfWidth, terraces } = districtExtent(town.rank);
  const id = Number(town.id.slice(3));
  function home(i: number, row: number, x: number, z: number, y: number, w: number, depth: number, storeys: number) {
    const r = roll(i, row, id);
    const t = traditions[form.style];
    w *= t.width;
    const floors = regionalFloors(t, storeys),
      top = y + storey * floors + 1.2 * r,
      shade = (0.8 + 0.2 * roll(row, i, id)) * washTone(id, x, z);
    const wall = p.plaster[Math.floor(r * 53) % p.plaster.length]!;
    const flat = roll(i, row, id ^ 0x21) < p.flatRoof;
    m.place(x, z, 0.16 * (r - 0.5), () => {
      for (const face of [0, 1, 3])
        m.place(0, 0, (face * Math.PI) / 2, () =>
          facade(m, {
            style: form.style,
            color: wall,
            shade,
            half: (face % 2 ? depth : w) / 2,
            out: -(face % 2 ? w : depth) / 2,
            base: y,
            top,
            floors,
            bays: baysOf(face % 2 ? depth : w),
            key: [40 + 9 * i + face, 60 + 7 * row],
            side: face !== 0,
            foot: occlusion.foot,
            eave: occlusion.eave,
            lod: 1,
          }),
        );
      if (flat) {
        const a = w / 2,
          b = depth / 2;
        m.face(p.stone, [-a, top, -b], [a, top, -b], [a, top, b], [-a, top, b], shade);
        if (r > 0.5) slab(m, wall, w * 0.2, 0, w * 0.4, depth * 0.5, top, top + 2, shade);
      } else if (t.gable) gable(m, roofTone(p, id, x, z), wall, w, depth, top, pitch(t, depth, r), shade);
      else hip(m, roofTone(p, id, x, z), w, depth, top, pitch(t, depth, r), shade);
    });
  }
  slab(m, p.paving, 0, 17, halfWidth * 2, 44, -4.2, 0);
  const mark = landmarks[town.id];
  const seat = districts.ports[town.id]?.landmark;
  const front = Math.floor(halfWidth / 11);
  for (let i = -front; i <= front; i++) {
    const x = i * 10.6;
    // The square opens in the middle, as it does on the real quay.
    const z = Math.abs(x) < 24 ? 29 : 12 + 6 * roll(i, 1, id ^ 0x55);
    if (!(mark && Math.abs(x) < 9))
      home(i, -1, x, z, 0, 9.6, 9, 2 + Math.floor(2.4 * roll(i, 3, id)) - Number(town.rank === 4));
  }
  for (let row = 0; row < terraces; row++) {
    const y = rise * (row + 1),
      width = halfWidth - row * 3,
      z = 41 + row * 14;
    slab(m, bankTone(p), 0, z, width * 2, 14, -4.2, y);
    const n = Math.floor(width / 11);
    for (let i = -n; i <= n; i++) {
      const x = (i * width) / (n + 0.5);
      if (mark && Math.abs(x) < 34 && z < 90) continue;
      home(i, row, x, z - 1.5, y, 9.4, 8.8, 2 + Math.floor((town.rank < 3 ? 3 : 2) * roll(i, row, id ^ 0x44)));
    }
  }
  if (town.rank < 4) {
    // The civic tower and hall that crown the upper terrace.
    const side = id % 2 ? 1 : -1,
      z = 41 + (terraces - 2) * 14,
      y = rise * (terraces - 1);
    slab(m, p.stone, side * (halfWidth - 21), z, 15, 12, y, y + 14.4, 0.9);
    slab(m, p.stone, side * (halfWidth - 10.5), z - 1, 4.7, 4.7, y, y + 20, 0.94);
  }
  const shape = mark && (silhouettes as Record<string, Silhouette | undefined>)[mark.mesh];
  if (shape) {
    const scale = seat?.scale ?? (town.rank === 1 ? 1.53 : 1.24),
      base = seat?.base ?? rise * 2;
    slab(m, bankTone(p), 0, 62, 68, 56, -4.2, base);
    m.place(
      seat?.x ?? 4,
      seat?.z ?? 59,
      seat?.yaw ?? 0,
      () => {
        for (let k = 0; k < shape.cells.length; k += 4) {
          const [i, j, height, color] = shape.cells.slice(k, k + 4);
          slab(
            m,
            color!,
            (shape.x + (i! + 0.5) * shape.cell) * scale,
            (shape.z + (j! + 0.5) * shape.deep) * scale,
            shape.cell * scale + 0.05,
            shape.deep * scale + 0.05,
            0,
            height! * scale,
          );
        }
        const [x, z, y] = shape.peak.map((v) => v * scale) as [number, number, number];
        slab(m, p.stone, x, z, 1.6, 1.6, y * 0.6, y);
      },
      base,
    );
  }
  return { id: town.id, walls: Masonry.pack([m]) };
}
