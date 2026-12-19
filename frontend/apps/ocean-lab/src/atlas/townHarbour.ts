import { type Masonry, tau } from '../port/artMesh';
import type { Plan } from './town';
import { arch, cypress, flag, iron, panel, timber, wallRungs } from './townArchitecture';
import { bankTone } from './townStyles';

/** Mortises, breastwork and the small harbour door are outside the walking bounds. */
function merlons(m: Masonry, stone: number, x: number, y: number, z: number, span: number) {
  const count = Math.round(span / 1.68);
  m.box(stone, x, y - 0.18, z, span, 0.36, 0.86);
  for (let i = 0; i < count; i++) {
    const u = x + span * ((i + 0.5) / count - 0.5);
    m.box(stone, u, y + 0.42, z, 0.93, 0.84, 0.74, i % 2 ? 0.98 : 0.92);
    m.box(stone, u, y + 0.89, z, 1.05, 0.11, 0.81);
  }
}

function turret(m: Masonry, plan: Plan, x: number, z: number) {
  const { stone, slate, banner } = plan.palette;
  m.turn(
    stone,
    x,
    z,
    [
      [0, 2.72],
      [2.5, 2.42],
      [8.25, 2.42],
      [8.61, 2.61],
      [9.1, 2.61],
      [9.1, 0],
    ],
    16,
    1,
    [0.65, 0.95, 0.82, 1, 1, 1],
  );
  m.turn(
    slate,
    x,
    z,
    [
      [8.36, 2.53],
      [8.49, 2.59],
    ],
    16,
  );
  for (let i = 0; i < 12; i++) {
    m.place(x, z, (i * tau) / 12, () => {
      m.box(stone, 0, 9.52, -2.36, 0.72, 0.91, 0.49);
      m.box(stone, 0, 8.06, -2.46, 0.23, 0.77, 0.36, 0.85);
      if (!(i % 2)) panel(m, iron, 0, 5.04, -2.49, 0.19, 1.27);
    });
  }
  flag(m, x, 9.1, z, 1.17, banner);
}

export function harbourGate(m: Masonry, plan: Plan) {
  const { stone, slate, banner } = plan.palette;
  m.walls(stone, 0, 29.9, 13, 5.7, wallRungs(0, 8.38, false));
  for (const dir of [-1, 1]) {
    turret(m, plan, dir * 6.14, 29.22);
    // Masonry wings connect the drum walls with the outer bastions.
    m.box(stone, dir * 20, 3.8, 33.48, 24.5, 7.6, 1);
    merlons(m, stone, dir * 20, 7.6, 33.48, 24.5);
    for (let i = 0; i < 8; i++) m.box(stone, dir * 3.48, 0.44 + i * 0.91, 26.99, 0.84, 0.89, 0.48, i % 2 ? 0.87 : 0.96);
  }
  merlons(m, stone, 0, 8.38, 27.28, 8.6);
  arch(m, 0, 0, 26.96, 2.64, 3.46, stone, 19);
  for (let i = -8; i <= 8; i++) {
    const x = i * 0.295;
    const h = 3.45 + Math.sqrt(2.58 ** 2 - x * x);
    panel(m, i % 2 ? 0x69402c : 0x805136, x, 0, 26.9, 0.28, h);
  }
  for (const height of [0.41, 1.11, 3.24, 4.27]) {
    const span = height > 4 ? 4.64 : 4.98;
    m.box(iron, 0, height, 26.82, span, 0.124, 0.12);
    for (const dir of [-1, 1])
      for (let i = 1; i <= 5; i++) m.box(0xb59058, (dir * i * span) / 12, height, 26.74, 0.057, 0.057, 0.05);
  }
  m.box(slate, 0, 6.53, 26.94, 7.7, 0.14, 0.46);
  m.box(stone, 0, 6.75, 26.87, 7.72, 0.3, 0.64);
  for (const side of [-1, 1]) {
    panel(m, banner, side * 3.49, 2.4, 26.7, 0.83, 3.78);
    panel(m, 0xebd2a4, side * 3.49, 2.61, 26.66, 0.84, 0.19);
  }
  m.box(stone, 0, 7.52, 26.91, 1.38, 1.61, 0.57);
  panel(m, banner, 0, 6.97, 26.6, 1.04, 1.11);
  for (let i = 0; i < 3; i++) panel(m, 0xecdcb2, 0, 7.04 + i * 0.36, 26.57, 1.05, 0.16);
}

/** A curtain wall with sally ports, bounded by the two harbour towers. */
export function ramparts(m: Masonry, plan: Plan, side: number, width: number) {
  const { stone, slate, banner } = plan.palette;
  const x = side * (34 + width / 2);
  m.walls(stone, x, 3.8, width, 8.6, wallRungs(0, 7.2, false));
  m.box(slate, x, 0.63, -0.56, width, 1.26, 0.23);
  m.box(stone, x, 5.87, -0.56, width, 0.42, 0.47);
  merlons(m, stone, x, 7.24, -0.52, width);
  const bays = Math.floor(width / 5.6);
  for (let i = 0; i < bays; i++) {
    const u = x + width * ((i + 0.5) / bays - 0.5);
    if (i === Math.floor(bays / 2)) {
      arch(m, u, 0, -0.79, 1.75, 2.52, stone, 11);
      panel(m, timber, u, 0, -0.86, 3.31, 2.43);
      for (const y of [0.34, 2.26]) panel(m, iron, u, y, -0.9, 3.32, 0.21);
    } else {
      panel(m, iron, u, 2.82, -0.52, 0.32, 1.51);
      panel(m, iron, u, 3.54, -0.54, 1.17, 0.33);
      m.box(stone, u, 2.76, -0.58, 0.73, 0.15, 0.59);
      for (const d of [-1, 1]) m.box(stone, u + 1.93 * d, 5.26, -0.63, 0.53, 0.92, 0.44);
    }
    if (i === 1 || i === bays - 2) {
      panel(m, banner, u + 1.73, 2.58, -0.95, 1.13, 4.35);
      panel(m, 0xecdcb2, u + 1.73, 2.81, -0.97, 1.13, 0.23);
    }
  }
}

/** The hillside begins behind the playable quay. A rail marks the end of the walk. */
export function hillside(m: Masonry, plan: Plan, detail: boolean) {
  const { stone, paving, shutter } = plan.palette;
  const cheek = bankTone(plan.palette);
  const height = plan.seat.y;
  // The unmarked hills already have a central flight between the terrace rows.
  if (plan.landmark) {
    const steps = detail ? 64 : 16;
    for (let i = 0; i < steps; i++) {
      const y = (height * (i + 1)) / steps;
      const z = 27 + ((i + 0.5) * 22) / steps;
      if (!detail) {
        // The sea camera sees only the tops of the steps and the risers.
        const a = z - 11 / steps,
          b = z + 11 / steps;
        panel(m, cheek, 0, y - height / steps, a, 7, height / steps);
        m.face(stone, [-3.5, y, a], [3.5, y, a], [3.5, y, b], [-3.5, y, b]);
        continue;
      }
      m.box(cheek, 0, y - 0.17, z, 7, 0.34, 22 / steps, i % 2 ? 0.83 : 0.91);
      m.box(stone, 0, y - 0.034, z - 0.041, 6.1, 0.068, 22 / steps, 1.06);
      if (i % 4 === 0)
        for (const side of [-1, 1]) {
          m.box(cheek, side * 3.22, y * 0.5, z + 0.51, 0.68, y + 1.62, 1.38);
          m.box(stone, side * 3.22, y + 0.86, z + 0.51, 0.8, 0.13, 1.41);
        }
    }
    for (const side of [-1, 1]) {
      const x = side * 18;
      m.walls(cheek, x, 42, 29, 14, wallRungs(0, height, false, -1));
      for (const row of [0, 1])
        for (let i = 0; i < 7; i++) {
          const u = side * (5.72 + i * 4.06);
          const y = height * row * 0.5;
          if (!detail) {
            panel(m, iron, u, y + 0.41, 34.94, 2.64, 3.54);
            panel(m, shutter, u, y + 0.67, 34.86, 2.2, 2.18);
            continue;
          }
          arch(m, u, y + 0.41, 34.94, 1.32, 2.7, stone, 7);
          panel(m, shutter, u, y + 0.67, 34.86, 2.2, 2.18);
          for (const y0 of [0.14, 5.15]) m.box(stone, u, y + y0, 34.92, 4.05, 0.25, 0.41);
        }
      for (const at of [6.8, 14.4, 22, 29.6]) cypress(m, side * at, height, 36.4, 8 + at * 0.12, 1);
      // The red cross on the lighthouse continues down to the lower landing.
      for (const row of [0, 1, 2]) {
        const x = side * 3.31,
          z = 28.27 + row * 7.19,
          y = 0.92 + (row * height) / 3;
        m.box(timber, x, y + 1.79, z, 0.11, 4.35, 0.11);
        m.box(timber, x - side * 0.57, y + 3.81, z, 1.53, 0.11, 0.12);
        const u = x - side * 0.72;
        panel(m, 0xffe6bc, u, y + 1.48, z, 1.12, 2.29);
        panel(m, 0xa12a24, u, y + 1.48, z - 0.03, 0.22, 2.3);
        panel(m, 0xa12a24, u, y + 2.91, z - 0.05, 1.13, 0.26);
        panel(m, 0xe6b55a, u, y + 1.44, z - 0.06, 1.14, 0.1);
      }
    }
    m.box(paving, 0, height * 0.5, 49.5, 68, height, 1);
  } else m.box(paving, 0, -0.05, 30.5, 8, 0.1, 7);
  for (const side of [-1, 1]) {
    const x = side * 3.51;
    m.box(stone, x, 1.36, 27.43, 0.91, 2.72, 0.83);
    m.box(stone, x, 2.86, 27.38, 1.08, 0.28, 1.01);
    m.turn(
      0xb26541,
      x,
      27.4,
      [
        [3, 0.29],
        [3.56, 0.51],
        [3.95, 0.4],
        [4, 0.46],
        [4, 0],
      ],
      10,
    );
    cypress(m, x, 3.67, 27.4, 3.7, 0.82);
  }
  for (let i = -10; i <= 10; i++) m.box(iron, i * 0.296, 0.72, 26.9, 0.046, 1.44, 0.05);
  for (const y of [0.26, 1.28]) m.box(iron, 0, y, 26.9, 6.36, 0.13, 0.12);
}

/** Village slipway with drying nets. Never extends past a full-sized working pier. */
export function slipway(m: Masonry, plan: Plan) {
  const sand = 0xc59e69;
  m.place(plan.jetty, -5.25, 0, () => {
    const beach = (i: number): [number, number, number] => {
      const x = 2 * i - 10;
      return [x, -1.92, -7.8 + 0.05 * x * x - Math.sin(i) * 0.46];
    };
    for (let i = 0; i < 10; i++) {
      const x = i * 2 - 9;
      m.face(sand, beach(i), beach(i + 1), [x + 1, -0.44, 0], [x - 1, -0.44, 0], 0.87 + 0.11 * Math.sin(i));
    }
    for (const x of [-1.76, 1.76]) {
      for (const edge of [x - 0.09, x + 0.09])
        m.face(timber, [edge, -0.61, 0], [edge, -1.99, -6.5], [edge, -1.66, -6.5], [edge, -0.21, 0], 0.74);
      m.face(
        timber,
        [x - 0.09, -0.21, 0],
        [x + 0.09, -0.21, 0],
        [x + 0.09, -1.66, -6.5],
        [x - 0.09, -1.66, -6.5],
        0.89,
      );
    }
    for (let i = 0; i < 12; i++) m.box(timber, 0, -0.15 - 0.13 * i, -i * 0.56, 4.58, 0.13, 0.28, 1.1 - 0.02 * i);
    for (const x of [-3.6, 3.6]) m.box(timber, x, 0.35, -1, 0.16, 2.82, 0.16);
    const point = (column: number, row: number): [number, number, number] => {
      const t = column / 16;
      return [(t - 0.5) * 7.2, 1.68 - 0.54 * Math.sin(t * Math.PI) - row * 0.33, -1 - 0.15 * Math.sin(t * Math.PI * 4)];
    };
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 4; j++) {
        const a = point(i, j),
          b = point(i + 1, j + 1),
          c = point(i, j + 1),
          d = point(i + 1, j);
        for (const [p, q] of [
          [a, b],
          [c, d],
        ] as const)
          m.face(0x7d623f, p, q, [q[0], q[1] + 0.041, q[2]], [p[0], p[1] + 0.041, p[2]]);
      }
  });
}

export function harbourWalls(m: Masonry, plan: Plan) {
  const { stone } = plan.palette;
  if (plan.harbour === 'fortified')
    for (const side of [-1, 1]) {
      m.place(side * 32.28, 11, (side * Math.PI) / 2, () => merlons(m, stone, 0, 4.45, 0, 31.43));
      m.walls(stone, side * 33.82, -2.31, 3.6, 4.74, wallRungs(0, 7.2, false));
      merlons(m, stone, side * 33.82, 7.2, -4.67, 3.93);
      for (const x of [-0.67, 0.67]) panel(m, iron, side * 33.82 + x, 4.62, -4.71, 0.23, 1.53);
    }
  if (plan.factions.includes('Pirates')) {
    const x = Math.sign(plan.jetty) * 32.27;
    const y = plan.harbour === 'fortified' ? 7.2 : 4.34;
    flag(m, x, y, -3.3, 1.13, plan.palette.banner);
    flag(m, x, y + 3.46, -3.3, 0.73, 0xe9a530);
  }
}
