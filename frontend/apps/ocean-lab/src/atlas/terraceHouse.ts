import type { Masonry } from '../port/masonry';
import type { Plan } from './town';
import { iron, panel, tiledRoof, wallRungs } from './townArchitecture';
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
  const floors = 2 + Math.floor(random() * (plan.rank < 3 ? 3 : 2));
  const top = y + 3.02 * floors + random();
  const wall = p.plaster[Math.floor(random() * p.plaster.length)]!;
  const tone = (0.83 + random() * 0.22) * washTone(plan.streets.seed, x, z);
  const yaw = (random() - 0.5) * 0.18;
  m.place(x, z, yaw, () => {
    const flat = random() < p.flatRoof;
    m.walls(wall, 0, d / 2, w, d, wallRungs(y, top, !flat), tone);
    m.box(p.slate, 0, y + 0.43, d / 2, w + 0.14, 0.86, d + 0.12);
    m.box(p.stone, 0, top - 0.27, d / 2, w + 0.26, 0.26, d + 0.37);
    if (flat) {
      m.box(p.stone, 0, top, d / 2, w + 0.42, 0.4, d + 0.43);
      m.box(wall, w * 0.21, top + 0.96, d * 0.58, w * 0.42, 1.93, d * 0.43, tone);
      m.box(p.stone, w * 0.21, top + 1.97, d * 0.58, w * 0.44, 0.18, d * 0.47);
    } else {
      tiledRoof(m, w, d, top, roofTone(p, plan.streets.seed, x, z), false);
      if (random() < 0.5) m.box(wall, w * 0.27, top + 1.11, d * 0.68, 0.83, 4.02, 0.96, tone);
    }
    for (let side = 0; side < 4; side++) {
      const span = side % 2 ? d : w;
      m.place(
        side === 1 ? -w / 2 : side === 3 ? w / 2 : 0,
        side === 2 ? d : side ? d / 2 : 0,
        (side * Math.PI) / 2,
        () => {
          for (let i = 0; i < floors; i++) {
            const elevation = y + 0.85 + i * 3.02;
            for (const j of [-1, 0, 1]) {
              const u = j * span * 0.31;
              panel(m, j % 2 ? p.shutter : iron, u, elevation, -0.12, span * 0.143, 1.62, 0.74);
              if (side === 0 && i !== 0) panel(m, p.stone, u, elevation - 0.2, -0.18, span * 0.188, 0.24);
            }
          }
        },
      );
    }
  });
  // One draw a floor used to light a single window on each. Keep the draws: every house
  // after this one then keeps its height, colour and roof.
  for (let i = 0; i < floors; i++) random();
  glass.place(x, z, yaw, () => {
    for (const [floor, column] of litWindows(plan.streets.seed, x, z, floors, 3, floors))
      panel(glass, 0xffc478, (column - 1) * w * 0.31, y + 0.99 + floor * 3.02, -0.22, 0.91, 1.23);
  });
}
