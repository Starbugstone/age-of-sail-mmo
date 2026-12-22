import type { Masonry } from '../port/masonry';
import {
  steps,
  batter,
  bayLight,
  traditions,
  roof,
  storeys,
  columns,
  lights,
  hasBay,
  opening,
  oriel,
} from './houseKit';
import type { Plan } from './town';
import { iron, panel, timber, wallRungs } from './townArchitecture';
import { litWindows, roofTone, washTone } from './townStyles';

/** One house on the terraces behind the quay. */
export function terraceHouse(
  m: Masonry,
  glass: Masonry,
  plan: Plan,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  random: () => number,
) {
  const p = plan.palette;
  const original = 2 + Math.floor(random() * (plan.rank < 3 ? 3 : 2));
  const t = traditions[plan.style],
    floors = storeys(t, original),
    r = random(),
    n = columns(t, 3);
  const top = y + 3.1 * floors + 0.25 + r * 0.8;
  const bay = hasBay(t, r) && floors > 1;
  const lot = w;
  w *= t.width;
  const wall = p.plaster[Math.floor(random() * p.plaster.length)]!;
  const tone = (0.83 + random() * 0.22) * washTone(plan.streets.seed, x, z);
  const yaw = (random() - 0.5) * 0.18;
  m.place(x, z, yaw, () => {
    const flat = random() < p.flatRoof;
    m.walls(wall, 0, d / 2, w, d, wallRungs(y, top, !flat), tone);
    if (t.crown === 'wind') batter(m, wall, w, d, y, top);
    if (t.stairs && r > 0.69) steps(m, wall, p.shutter, w, y);
    if (!flat) random();
    panel(m, p.slate, 0, y, -0.04, w, 0.66);
    panel(m, p.stone, 0, top - 0.24, -0.08, w, 0.21);
    m.place(0, d / 2, 0, () => roof(m, t, p, wall, roofTone(p, plan.streets.seed, x, z), w, d, top, flat, r, tone, 0));
    if (r < 0.44 && t.width < 0.92) {
      m.box(wall, w / 2, y + 1.65, d * 0.62, lot - w, 3.3, d * 0.61, tone * 0.9);
      m.box(flat ? p.stone : p.tiles, w / 2, y + 3.3, d * 0.62, lot - w, 0.22, d * 0.64);
    }

    panel(m, p.stone, 0, y, -0.1, 1.79, 2.69);
    panel(m, t.blue ? p.shutter : timber, 0, y, -0.15, 1.42, 2.48, 0.76);
    if (bay) oriel(m, t, p, wall, w, y + 3.28, top, r, false);
    for (let i = 1; i < floors; i++) {
      const v = y + 0.89 + i * 3.1;
      if (bay && (i === 1 || t.bay === 'timber' || t.bay === 'casbah')) continue;
      if (i === floors - 1 || i === 1) lights(m, t, p, w, n, v, i === floors - 1, false);
      else for (let j = 0; j < n; j++) panel(m, p.shutter, opening(t, w, n, j), v, -0.09, 0.84, 1.4);
    }
    for (const side of [1, 3])
      m.place(side === 1 ? -w / 2 : w / 2, d / 2, (side * Math.PI) / 2, () => {
        for (let i = 0; i < floors; i++) {
          if (t.sparse && i === 0) continue;
          for (const j of t.sparse || floors > 3 ? [0.19] : [-0.22, 0.22])
            panel(
              m,
              i % 2 ? iron : p.shutter,
              j * d,
              y + 1 + i * 3.1,
              -0.08,
              t.sparse ? 0.57 : 0.95,
              t.sparse ? 0.78 : 1.42,
            );
        }
      });
  });
  // One draw a floor used to light a single window on each. Keep the draws: every house
  // after this one then keeps its height, colour and roof.
  for (let i = 0; i < original; i++) random();
  glass.place(x, z, yaw, () => {
    for (const [floor, column] of litWindows(plan.streets.seed, x, z, floors, n, floors)) {
      if (bay && (floor === 1 || (floor > 1 && (t.bay === 'timber' || t.bay === 'casbah')))) {
        bayLight(glass, t, w, y + 3.28 + (floor - 1) * 3.1, column, 0xffc478);
        continue;
      }
      panel(
        glass,
        0xffc478,
        opening(t, w, n, column),
        y + (t.sparse ? 1.32 : 1.01) + floor * 3.1,
        -0.22,
        t.sparse ? 0.5 : 0.77,
        t.sparse ? 0.69 : 1.16,
      );
    }
  });
}
