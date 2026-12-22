import type { Building } from './settlement';
import { gable, hip, shell, slab, type Stand } from './shoreArt';
import { cypress, iron, panel, wallRungs } from './townArchitecture';
import { asleep, bankTone, litRoom, mix, occlusion, roofTone, washTone } from './townStyles';

/** The houses of the sprawling town, drawn inside the terrain worker at three distances. */
const { min, PI, sin } = Math;
const amber = 0xfcbb69;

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

/** A town house: shaded walls, a roof of its own kind, windows on every storey. */
export function house({ s, b, foot, facing, edge }: Drawing) {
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
  if (s.style === 'ottoman' && floors > 1 && !lod && r < 0.72) {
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
