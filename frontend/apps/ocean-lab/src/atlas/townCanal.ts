import type { Canal } from '../port/district';
import { type Masonry, tau } from '../port/masonry';
import { tideCourse } from './tideLine';
import { iron, timber } from './townArchitecture';
import type { Palette } from './townStyles';

type Point = [number, number, number];

function bridge(m: Masonry, stone: number, span: number, depth: number, detail: boolean) {
  const block = detail ? 14 : 8;
  const edge = (i: number, z: number, lift: number): Point => {
    const t = (i * Math.PI) / block;
    return [-Math.cos(t) * span * 0.5, -1.42 + 1.07 * Math.sin(t) + lift, z];
  };
  m.box(stone, 0, detail ? -0.051 : -0.035, 0, span, 0.07, depth, detail ? 0.61 : 1);
  if (detail) {
    // Pale marble with darker inlays. The finished surface is level with the quay.
    const across = 8,
      along = 6;
    for (let i = 0; i < across; i++)
      for (let j = 0; j < along; j++) {
        const x = span * ((i + 0.5) / across - 0.5),
          z = depth * ((j + 0.5) / along - 0.5);
        m.box(
          stone,
          x,
          -0.01,
          z,
          span / across - 0.011,
          0.02,
          depth / along - 0.012,
          0.88 + 0.1 * Math.cos(i * 17 + j * 4),
        );
        if (j === 1 || j === 4)
          m.face(0x9d6754, [x - 0.13, 0.007, z], [x, 0.007, z + 0.13], [x + 0.13, 0.007, z], [x, 0.007, z - 0.13]);
      }
  }
  for (let i = 0; i < block; i++) {
    const lo = -depth / 2,
      hi = depth / 2;
    m.face(stone, edge(i, lo, 0), edge(i, hi, 0), edge(i + 1, hi, 0), edge(i + 1, lo, 0), 0.58);
    for (const z of [lo, hi]) {
      const foot = edge(i, z, 0.24);
      const next = edge(i + 1, z, 0.24);
      m.face(stone, edge(i, z, 0), edge(i + 1, z, 0), next, foot, i % 2 ? 0.93 : 1.07);
      m.face(stone, foot, next, [next[0], -0.07, z], [foot[0], -0.07, z], 0.81);
    }
  }
  for (const side of [-1, 1]) {
    const z = side * (depth / 2 - 0.14);
    m.box(stone, 0, 0.09, z, span, 0.18, 0.31);
    m.box(stone, 0, 0.92, z, span, 0.13, 0.34);
    for (let i = -1; i <= 1; i++) {
      const x = i * (span / 2 - 0.14);
      m.box(stone, x, 0.54, z, 0.29, 1.06, 0.29, 0.88);
      m.box(stone, x, 1.08, z, 0.35, 0.1, 0.36);
    }
    const count = detail ? 8 : 5;
    for (let i = 1 - count; i < count; i++) {
      if (!i) continue;
      const x = ((span * 0.5 - 0.14) * i) / count;
      if (detail)
        m.turn(
          stone,
          x,
          z,
          [
            [0.17, 0.11],
            [0.44, 0.091],
            [0.72, 0.052],
            [0.87, 0.096],
          ],
          6,
        );
      else m.box(stone, x, 0.5, z, 0.14, 0.73, 0.14);
    }
  }
}

// A long, fine-ended hull, swept iron prow and a small arched passenger hood.
function gondola(m: Masonry, cloth: number) {
  const pitch = (i: number) => i / 9 - 1;
  const line = (i: number, side: number, y: number, beam: number): Point => {
    const t = pitch(i);
    return [side * (0.03 + beam * (1 - t * t)), y + 0.45 * t ** 4 + 0.17 * t ** 8, 4.12 * t];
  };
  for (let i = 0; i < 18; i++) {
    for (const side of [-1, 1]) {
      const strip = (paint: number, y: number, next: number, a: number, b: number) =>
        m.face(paint, line(i, side, y, a), line(i + 1, side, y, a), line(i + 1, side, next, b), line(i, side, next, b));
      strip(0x291e1a, -2.32, -1.18, 0.27, 0.73);
      strip(0xbf8840, -1.18, -1.11, 0.73, 0.75);
      strip(0x292124, -1.11, -1.02, 0.75, 0.77);
      strip(0x49332b, -1.02, -1.22, 0.77, 0.67);
    }
    m.face(
      timber,
      line(i, -1, -1.22, 0.67),
      line(i, 1, -1.22, 0.67),
      line(i + 1, 1, -1.22, 0.67),
      line(i + 1, -1, -1.22, 0.67),
    );
  }
  for (const z of [-2.2, -1, 1, 2.2]) m.box(0x986039, 0, -1.05, z, 1.42 - 0.073 * z * z, 0.08, 0.29);
  // The long sweep rests on the thole, alongside the starboard gunwale.
  m.box(0xb2793d, 0.64, -0.89, 1.58, 0.09, 0.46, 0.08);
  m.place(0.82, 1.08, -0.21, () => {
    m.box(0xb58142, 0, -0.71, 0, 0.058, 0.069, 3.54);
    m.box(0x724728, 0, -0.71, -1.96, 0.17, 0.062, 0.68);
    m.box(0xe4c389, 0, -0.71, -2.16, 0.18, 0.07, 0.14);
  });
  for (const z of [-0.62, 0.84]) {
    m.box(cloth, 0, -0.87, z, 1.18, 0.41, 0.16);
    for (const x of [-0.6, 0.6]) m.box(0xb99050, x, -0.7, z, 0.062, 0.87, 0.062);
  }
  const hood = (i: number, z: number): Point => {
    const t = (i * Math.PI) / 10;
    return [0.66 * Math.cos(t), -0.32 + 0.35 * Math.sin(t), z];
  };
  for (let i = 0; i < 10; i++)
    for (const [a, b, tint] of [
      [-0.86, -0.78, 0xeacc89],
      [-0.78, 1.02, cloth],
      [1.02, 1.11, 0xeacc89],
    ] as const)
      m.face(tint, hood(i, a), hood(i + 1, a), hood(i + 1, b), hood(i, b));
  m.box(iron, 0, -0.09, -4.13, 0.065, 0.84, 0.095);
  for (let i = 0; i < 6; i++) m.box(0xdbcdac, 0, -0.22 + 0.078 * i, -4.24, 0.05, 0.028, 0.23);
  m.face(0xc9bc9c, [0, 0.2, -4.09], [0, 0.13, -4.38], [0, 0.46, -4.48], [0, 0.53, -4.25]);
}

function mooringPost(m: Masonry, x: number, z: number, stripe: number) {
  m.turn(
    timber,
    x,
    z,
    [
      [-2.2, 0.14],
      [-0.51, 0.14],
    ],
    8,
  );
  const twist = (i: number, y: number): Point => {
    const a = (i * tau) / 8 + y * 4.2;
    return [x + 0.135 * Math.cos(a), y, z + 0.135 * Math.sin(a)];
  };
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 16; j++) {
      const y = -0.52 + j * 0.16;
      m.face(i < 4 ? stripe : 0xf8e7c9, twist(i, y), twist(i + 1, y), twist(i + 1, y + 0.16), twist(i, y + 0.16));
    }
  m.turn(
    0xb88538,
    x,
    z,
    [
      [2.02, 0.16],
      [2.12, 0.17],
      [2.26, 0.07],
      [2.34, 0],
    ],
    8,
  );
}

export function canalWorks(m: Masonry, canal: Canal, palette: Palette, detail: boolean) {
  const { x, width, bridges } = canal;
  const { stone, shutter, banner } = palette;
  for (const dir of [-1, 1]) {
    const edge = x + (dir * width) / 2;
    m.place(edge, 11, (dir * Math.PI) / 2, () => {
      for (let i = -8; i < 8; i++) {
        const at = i * 2 + 1;
        m.box(stone, at, -0.24, 0, 1.99, 0.46, 0.21, 0.81);
        tideCourse(m, stone, at, -1.13, 0, 1.99, 1.3, 0.21, 0.9 + (i % 3) * 0.07);
        if (bridges.every(([a, b]) => 11 - dir * at < a || 11 - dir * at > b))
          m.box(stone, at, 0.06, 0, 1.99, 0.16, 0.34);
      }
    });
    for (const z of detail ? [-4.3, 0.18, 6.1, 13.7, 20.1, 26] : [-4.3, 13.7]) {
      mooringPost(m, edge - dir * 0.32, z, dir > 0 ? shutter : banner);
    }
  }
  for (const [front, back] of bridges)
    m.place(x, (front + back) / 2, 0, () => bridge(m, stone, width, back - front, detail));
  if (detail) {
    m.place(x - 1.45, 10, 0.04, () => gondola(m, banner));
    m.place(x + 1.62, -3.7, -0.04, () => gondola(m, shutter));
  }
}
