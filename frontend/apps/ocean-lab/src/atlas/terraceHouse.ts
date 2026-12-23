import type { Masonry } from '../port/masonry';
import { baysOf, facade, houseKey, storey } from './facadePaint';
import { steps, batter, bayLight, traditions, roof, storeys, columns, hasBay, oriel } from './houseKit';
import type { Plan } from './town';
import { litWindows, occlusion, roofTone, washTone } from './townStyles';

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
  const yaw = (random() - 0.5) * 0.18,
    key = houseKey(x * 3 + plan.streets.seed, z * 3);
  m.place(x, z, yaw, () => {
    const flat = random() < p.flatRoof;
    for (let face = 0; face < 4; face++) {
      if (face === 2) continue;
      const across = face % 2 ? d : w;
      m.place(0, d / 2, (face * Math.PI) / 2, () =>
        facade(m, {
          style: plan.style,
          color: wall,
          shade: tone,
          half: across / 2,
          out: -(face % 2 ? w : d) / 2,
          base: y,
          top,
          floors,
          bays: baysOf(across),
          key: [key[0] + face, key[1]],
          side: face !== 0,
          foot: occlusion.foot,
          eave: flat ? occlusion.parapet : occlusion.eave,
          hemmed: face ? 0.7 : 0,
        }),
      );
    }
    if (t.crown === 'wind') batter(m, wall, w, d, y, top);
    if (t.stairs && r > 0.69) steps(m, wall, p.shutter, w, y);
    if (!flat) random();
    m.place(0, d / 2, 0, () => roof(m, t, p, wall, roofTone(p, plan.streets.seed, x, z), w, d, top, flat, r, tone, 0));
    if (r < 0.44 && t.width < 0.92) {
      m.box(wall, w / 2, y + 1.65, d * 0.62, lot - w, 3.3, d * 0.61, tone * 0.9);
      m.box(flat ? p.stone : p.tiles, w / 2, y + 3.3, d * 0.62, lot - w, 0.22, d * 0.64);
    }

    if (bay) oriel(m, t, p, wall, w, y + 3.28, top, r, false);
  });
  // One draw a floor used to light a single window on each. Keep the draws: every house
  // after this one then keeps its height, colour and roof.
  for (let i = 0; i < original; i++) random();
  if (!bay) return;
  glass.place(x, z, yaw, () => {
    for (const [floor, column] of litWindows(plan.streets.seed, x, z, floors, n, floors))
      if (floor === 1 || (floor > 1 && (t.bay === 'timber' || t.bay === 'casbah')))
        bayLight(glass, t, w, y + 3.28 + (floor - 1) * storey, column, 0xffc478);
  });
}
