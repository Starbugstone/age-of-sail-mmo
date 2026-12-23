import type { Building } from './settlement';
import { baysOf, coat, facade, houseKey, storey } from './facadePaint';
import { traditions, storeys, pitch, roof, oriel, hasBay } from './houseKit';
import { slab, type Stand } from './shoreArt';
import { cypress, panel, timber } from './townArchitecture';
import { bankTone, mix, occlusion, roofTone, washTone, type Palette } from './townStyles';

/** The houses of the sprawling town, drawn inside the terrain worker at three distances.
 * Their windows, doors and stains are painted on by the shader, so what is built here is
 * the shape: blocks of different height under roofs of their own. */
const { floor, PI, sin } = Math;

export interface Drawing {
  s: Stand;
  b: Building;
  /** Lowest corner of the ground under the building, against its floor. */
  foot: number;
  /** How squarely a front looks at the captain: 1 straight at them, -1 away. */
  readonly facing: (front: number) => number;
  /** How far a front may turn away and still show from somewhere the captain can be. */
  edge: number;
}

interface Block {
  /** Middle of the block along the front, and its size. */
  x: number;
  z: number;
  w: number;
  l: number;
  floors: number;
  plaster: number;
  /** One draw that belongs to the block. */
  r: number;
  /** Which walls stand free. */
  open: readonly boolean[];
}

/** One house in five grew by a second block, lower or higher, with its own coat of limewash. */
function blocks(b: Building, w: number, floors: number, p: Palette, lowest: number): Block[] {
  const { l, seed: r } = b;
  const plaster = (k: number) => p.plaster[floor(k * 53) % p.plaster.length]!;
  const all = [true, true, true, true];
  const kind = (r * 7.31) % 1;
  if (kind > 0.58 || w < 6) return [{ x: 0, z: 0, w, l, floors, plaster: plaster(r), r, open: all }];
  const side = kind < 0.29 ? 1 : -1,
    share = 0.5 + 0.16 * ((r * 19) % 1),
    step = floors > lowest && (r * 23) % 1 < 0.72 ? -1 : 1;
  const a = w * share,
    c = w - a,
    back = (r * 29) % 1 < 0.5 ? 0.12 * l : 0;
  const near = side > 0 ? 3 : 1,
    far = side > 0 ? 1 : 3;
  const hide = (face: number) => all.map((_, i) => i !== face);
  return [
    { x: -side * (c / 2), z: 0, w: a, l, floors, plaster: plaster(r), r, open: step < 0 ? all : hide(near) },
    {
      x: side * (a / 2),
      z: back / 2,
      w: c,
      l: l - back,
      floors: floors + step,
      plaster: plaster((r * 3.7) % 1),
      r: (r * 5.3) % 1,
      open: step < 0 ? hide(far) : all,
    },
  ];
}

/** Washing between two poles on a flat roof. */
function clothesLine(m: Stand['m'], x: number, z: number, y: number, w: number, r: number, p: Palette) {
  for (const s of [-1, 1]) panel(m, timber, x + (s * w) / 2, y, z, 0.12, 2);
  const cloths = [0xf6efdf, p.shutter, 0xf6efdf, p.banner, 0xe9dcc0];
  for (let i = 0, u = x - w / 2 + 0.3; u < x + w / 2 - 0.6; i++) {
    const wide = 0.5 + 0.5 * ((r * (31 + 17 * i)) % 1),
      drop = 0.7 + 0.6 * ((r * (13 + 7 * i)) % 1);
    panel(m, cloths[(i + floor(r * 97)) % 5]!, u + wide / 2, y + 1.9 - drop, z, wide, drop);
    u += wide + 0.18;
  }
}

/** A town house at any distance. */
export function house({ s, b, foot, facing, edge }: Drawing) {
  const { m, fine = m, palette: p, lod } = s;
  const { seed: r } = b;
  const t = traditions[s.style],
    w = b.w * t.width,
    floors = storeys(t, b.floors);
  const other = 0.5 + 0.5 * sin(r * 311);
  const shade = (0.78 + 0.22 * other) * washTone(0, b.x, b.z);
  const flat = (r * 17) % 1 < p.flatRoof;
  const tile = roofTone(p, 0, b.x, b.z);
  const seen = (face: number) => facing(face) > edge;
  const key = houseKey(b.x, b.z);
  const parts = lod === 2 ? blocks(b, w, floors, p, t.floors[0]).slice(0, 1) : blocks(b, w, floors, p, t.floors[0]);
  if (lod === 2) Object.assign(parts[0]!, { x: 0, w, open: [true, true, true, true] });
  for (const [i, part] of parts.entries()) {
    const top = storey * part.floors + 0.25 + 0.75 * ((other * 3.1 + 0.4 * i) % 1);
    const projected = !i && part.floors > 1 && !lod && hasBay(t, r) && r > 0.44 && parts.length === 1;
    const roofless = flat || (i > 0 && p.flatRoof > 0.2 && part.r < 0.5);
    for (let face = 0; face < 4; face++) {
      if (!part.open[face] || !seen(face)) continue;
      const across = face % 2 ? part.l : part.w;
      m.place(part.x, part.z, (face * PI) / 2, () =>
        facade(m, {
          style: s.style,
          color: part.plaster,
          shade,
          half: across / 2,
          out: -(face % 2 ? part.w : part.l) / 2,
          base: lod === 2 ? Math.min(0, foot) : 0,
          top,
          floors: part.floors,
          bays: baysOf(across),
          key: [key[0] + i * 3 + face * 5, key[1] + i],
          side: face !== 0 && !(face === 2 && b.open),
          foot: occlusion.foot,
          eave: roofless ? occlusion.parapet : occlusion.eave,
          hemmed: b.hemmed?.[face] ?? 0,
          lod,
        }),
      );
    }
    if (lod === 2) farRoof(m, part, p, roofless, tile, top, pitch(t, part.l, other), shade, facing, edge);
    else {
      m.place(part.x, part.z, 0, () => {
        roof(m, t, p, part.plaster, tile, part.w, part.l, top, roofless, part.r, shade, lod);
        if (lod) return;
        if (roofless && part.r > 0.42 && part.w > 4)
          fine.place(part.x, part.z, 0, () =>
            clothesLine(fine, 0, -part.l * 0.22, top + 0.38, part.w * 0.7, part.r, p),
          );
        if (!roofless && part.r < 0.62) {
          // A tall stack at the gable end, with a clay cap.
          const x = (part.r < 0.3 ? -1 : 1) * part.w * 0.31,
            high = top + pitch(t, part.l, other) + 0.5 + part.r;
          slab(m, mix(part.plaster, 0x8d6f58, 0.3), x, 0.4, 0.85, 0.7, top, high, shade * 0.94);
          slab(m, tile, x, 0.4, 1.05, 0.9, high, high + 0.22, 0.8);
          if (part.r < 0.24) s.smoke(part.x + x, high + 0.4, part.z + 0.4);
        }
      });
      if (projected) m.place(0, -part.l / 2, 0, () => oriel(m, t, p, part.plaster, part.w, 3.18, top, r, false));
    }
    if (!lod && !i && !projected && other > 0.7) {
      // Canvas over the door on the street side.
      const cloth = r < 0.53 ? p.shutter : p.banner,
        a = part.w * 0.36,
        z = -part.l / 2;
      fine.place(part.x, 0, 0, () => {
        fine.coat = coat.cloth;
        fine.face(cloth, [-a, 2.4, z - 1.5], [a, 2.4, z - 1.5], [a, 3.05, z], [-a, 3.05, z]);
        fine.coat = 255;
        panel(fine, cloth, 0, 2.12, z - 1.5, a * 2, 0.29, 0.82);
        for (const d of [-1, 1]) panel(fine, timber, d * a, 0, z - 1.46, 0.12, 2.4);
      });
    }
  }
  // The footing shows where the ground falls away: dressed stone, as the terraces are.
  if (foot < -0.5 && lod < 2) {
    m.coat = coat.rubble;
    slab(m, bankTone(p), 0, 0, w + 0.24, b.l + 0.24, foot, 0.14, shade);
    m.coat = 255;
  }
  if (r > 0.9 && lod < 2) cypress(m, w / 2 + 0.9, 0, -b.l * 0.3, 6 + 7 * other, 0.92);
}

function farRoof(
  m: Stand['m'],
  { w, l, plaster }: Block,
  p: Palette,
  flat: boolean,
  tile: number,
  top: number,
  rise: number,
  shade: number,
  facing: Drawing['facing'],
  edge: number,
) {
  if (flat) {
    m.face(p.stone, [-w / 2, top, -l / 2], [w / 2, top, -l / 2], [w / 2, top, l / 2], [-w / 2, top, l / 2], shade);
    return;
  }
  for (const dir of [-1, 1]) {
    const a = (dir * w) / 2,
      f = (dir * l) / 2;
    if (facing(dir + 1) > edge - 0.1)
      m.face(tile, [a, top, f], [-a, top, f], [-a, top + rise, 0], [a, top + rise, 0], shade);
    if (facing(2 - dir) > edge) m.face(plaster, [a, top, f], [a, top + rise, 0], [a, top, -f], [a, top, f], shade);
  }
}
