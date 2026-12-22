import type { Building } from './settlement';
import { bayLight, traditions, storeys, pitch, roof, lights, oriel, hasBay, opening, columns } from './houseKit';
import { shell, slab, type Stand } from './shoreArt';
import { cypress, iron, panel, wallRungs } from './townArchitecture';
import { asleep, bankTone, litRoom, occlusion, roofTone, washTone } from './townStyles';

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
  const { l, seed: r } = b;
  const t = traditions[s.style],
    w = b.w * t.width,
    floors = storeys(t, b.floors);
  const projected = floors > 1 && hasBay(t, r) && r > 0.44 && !lod;
  const other = 0.5 + 0.5 * sin(r * 311);
  const shade = (0.76 + 0.24 * other) * washTone(0, b.x, b.z);
  const plaster = p.plaster[Math.floor(r * 53) % p.plaster.length]!;
  const shutter = other < 0.38 ? p.shutter : 0x503932;
  const flat = (r * 17) % 1 < p.flatRoof;
  const tile = roofTone(p, 0, b.x, b.z);
  const top = 3.1 * floors + 0.25 + 0.75 * other;
  const rise = pitch(t, l, other);
  const seen = (face: number) => facing(face) > edge;
  const spans = (face: number) => (face % 2 ? l : w);
  const bays = (face: number) =>
    !face && !lod ? columns(t, 3) : t.sparse || (face && (floors > 3 || r < 0.51)) ? 1 : 2;
  if (lod === 2) {
    // A few walls and one slope: at this range the light on them is the whole house.
    const ramp = [occlusion.foot, occlusion.foot, 0.94, 0.94];
    for (let face = 0; face < 4; face++) {
      if (!seen(face)) continue;
      const half = spans(face) / 2,
        out = -spans(face + 1) / 2;
      m.place(0, 0, (face * PI) / 2, () => {
        m.face(plaster, [-half, foot, out], [half, foot, out], [half, top, out], [-half, top, out], shade, ramp);
        if (!t.sparse || r > 0.55)
          panel(m, shutter, (r - 0.5) * half, top - 2.3, out - 0.12, t.sparse ? 0.66 : 1.12, 1.1, shade);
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
  roof(m, t, p, plaster, tile, w, l, top, flat, other, shade, lod || Number(!flat && r < 0.57));
  if (!lod && t.width < 0.93 && r < 0.16) {
    const wing = b.w - w;
    slab(m, plaster, w / 2, 0, wing, l * 0.58, foot, top * 0.62, shade * 0.9);
    slab(m, flat ? p.stone : tile, w / 2, 0, wing, l * 0.61, top * 0.62, top * 0.62 + 0.24, shade);
  }
  if (r > 0.9) cypress(m, w / 2 + 0.9, 0, -l * 0.3, 6 + 7 * other, 0.92);
  for (let face = 0; face < 4; face++) {
    // Backs are turned to the hill: nobody at sea counts their windows.
    if (lod ? facing(face) < 0.12 : face === 2 && !b.open) continue;
    const span = spans(face),
      n = bays(face),
      front = -spans(face + 1) / 2 - 0.08;
    m.place(0, 0, (face * PI) / 2, () => {
      if (!lod && !face) panel(m, 0x84604b, 0, top - 0.42, front, span, 0.42, shade);
      for (let floor = 0; floor < floors; floor++) {
        if (!lod && !face && floor === floors - 1 && floor > 0 && !projected && r > 0.32) {
          m.place(0, front, 0, () => lights(m, t, p, w, n, floor * 3.1 + 0.89, true, false));
          continue;
        }
        if (lod && floor % 2 === 0 && floor !== floors - 1) continue;
        if (t.sparse && floor < 1 && face) continue;
        for (let bay = 0; bay < n; bay++) {
          const door = bay === Math.floor(n / 2) && !floor && !face;
          // Open shutters leave a dark room behind them, closed ones show their paint.
          const open = (r * 97 + floor * 0.37 + bay * 0.61 + face * 0.23) % 1 < 0.42;
          if (!face && !lod && !floor && bay !== Math.floor(n / 2)) continue;
          const u = !face && !lod ? opening(t, w, n, bay) : span * ((bay + 0.5) / n - 0.5);
          panel(
            m,
            open ? iron : shutter,
            u,
            floor * 3.1 + (door ? 0 : 0.95),
            front,
            door ? 1.5 : t.sparse ? 0.62 : 1.01,
            door ? 2.5 : t.sparse ? 0.89 : 1.42,
            shade,
          );
        }
      }
      if (!face && projected) m.place(0, -l / 2, 0, () => oriel(m, t, p, plaster, w, 3.18, top, r, false));
      if (lod || face || projected || other < 0.62) return;
      const cloth = r < 0.53 ? p.shutter : p.banner,
        a = span * 0.33;
      m.face(cloth, [-a, 2.5, front - 1.19], [a, 2.5, front - 1.19], [a, 3.2, front], [-a, 3.2, front]);
      panel(m, cloth, 0, 2.2, front - 1.19, a * 2, 0.3);
    });
  }
  if (asleep(0, b.x, b.z)) return;
  for (let face = 0; face < 4; face++) {
    if (sin(face * 9 + r * 11) < -0.26 || facing(face) < edge) continue;
    const n = bays(face),
      front = -spans(face + 1) / 2 - 0.16;
    const cap = floors > 1 ? (floors + (face % 2)) >> 1 : 1;
    glass.place(0, 0, (face * PI) / 2, () => {
      for (const [floor, bay] of litRoom(0, b.x, b.z, floors, n, cap, face)) {
        if (!face && projected && (floor === 1 || (floor > 1 && (t.bay === 'timber' || t.bay === 'casbah')))) {
          glass.place(0, -l / 2, 0, () => bayLight(glass, t, w, 3.18 + (floor - 1) * 3.1, bay, amber));
          continue;
        }
        panel(
          glass,
          amber,
          !face && !lod ? opening(t, w, n, bay) : spans(face) * ((bay + 0.5) / n - 0.5),
          floor * 3.1 + (t.sparse ? 1.31 : 1.06),
          front - 0.12,
          t.sparse ? 0.52 : 0.81,
          t.sparse ? 0.68 : 1.13,
          shade,
        );
      }
    });
  }
}
