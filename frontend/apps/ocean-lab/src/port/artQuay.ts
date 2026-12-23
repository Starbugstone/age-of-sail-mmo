import { olives } from './paths';
import { type Masonry, tau } from './masonry';

const stone = 0xe5ccab,
  clay = 0xb15b3b,
  wood = 0x875032,
  iron = 0x423e38;
export function quay(m: Masonry, random: () => number, leafDensity: number, torre: boolean) {
  const vary = (amount = 0.1) => 1 + (random() - 0.5) * amount * 2;
  m.box(0x9c876b, 0, -1.62, 19, 80, 3.2, 47.97);
  // Running bond, darker kerb and the contrasting centre strip up the church walk.
  for (let i = 0; i < 65; i++) {
    const z = -4.75 + i * 0.5;
    for (let x = -32.6 + (i % 2) * 0.5; x < 33; x++) {
      const lane = Math.abs(Math.abs(x) - 18.5) < 2.9;
      if (z > 7 && z < 12 && Math.abs(x) > 4 && !lane) continue;
      const course = (z > 14 && (i % 10 === 0 || Math.abs(x % 7) < 0.55)) || (lane && z > 6 && z < 14.5);
      const paint =
        z < -4.4 || course
          ? torre
            ? 0x858f92
            : 0xa38c72
          : Math.abs(x) < 1.49 && z > 4
            ? 0xeed6aa
            : torre
              ? 0xc2bbb0
              : 0xd9bd98;
      const a = x - 0.49,
        b = x + 0.49;
      m.face(paint, [a, 0, z - 0.243], [b, 0, z - 0.243], [b, 0, z + 0.243], [a, 0, z + 0.243], vary(0.072));
    }
  }
  const { landing, fountain, olive, leaves, barrel } = quayKit(m, random, leafDensity);
  landing();
  fountain(4.5, 0.75);
  for (const tree of olives) olive(tree.x, tree.z);
  for (const side of [-1, 1]) {
    for (const x of [4.2, 7.63, 13.7, 22.6, 29.8]) {
      const z = x === 4.2 || x > 20 ? 26.91 : 13.12;
      m.turn(
        wood,
        x * side,
        z,
        [
          [0, 0.21],
          [6, 0.11],
        ],
        6,
      );
      m.turn(
        0x374b26,
        x * side,
        z,
        [
          [0.4, 0.43],
          [3, 0.69],
          [6, 0.49],
          [8.84, 0.01],
        ],
        9,
      );
      leaves(x * side, 4.5, z, 0.68, 4.33, 0x5f7945, 550);
    }
    for (const x of [1.71, 6.8, 14.4]) {
      const z = 6.52;
      m.turn(clay, x * side, z, [
        [0, 0.23],
        [0.41, 0.4],
        [0.59, 0.31],
        [0.67, 0.39],
        [0.76, 0.39],
        [0.76, 0],
      ]);
      leaves(x * side, 0.91, z, 0.29, 0.45, 0x518031, 55);
      leaves(x * side, 1.24, z, 0.28, 0.26, 0xde4552, 40);
    }
    for (let i = 0; i < 57; i++) {
      const dy = random() * 4.1;
      leaves(
        side * (7.53 + Math.sin(dy * 2) * 0.33 + (random() - 0.5) * Math.max(0.25, dy * 0.4)),
        2.1 + dy,
        6.47,
        0.29,
        0.38,
        random() < 0.38 ? 0xe93767 : 0x597337,
        23,
      );
    }
  }
  for (const x of [-14.45, -13.7, -8.19, -5.95, 6.04, 9.19, 13.02]) barrel(x, 0, 6.42);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const z = -3.45 + i * 1.52;
      barrel(s * 31.75, 0, z);
      barrel(s * 15.22, 0, z + 0.51);
      m.box(wood, s * 31.72, 0.38, z + 0.73, 0.71, 0.76, 0.71, vary(0.18));
      m.box(0xbf8857, s * 31.72, 0.73, z + 0.73, 0.79, 0.09, 0.79);
    }
  }
  // Distant irregular headlands are layered washes, not navigable geometry.
  for (let ridge = 0; ridge < 3; ridge++) {
    const point = (i: number, base: boolean): [number, number, number] => {
      const a = (i * tau) / 320;
      const r = 94 + ridge * 28;
      const peak = 5 + ridge * 1.6 + 6 * Math.sin(13 * a + ridge) + 2 * Math.sin(39 * a) + 1.2 * Math.sin(77 * a);
      return [r * Math.cos(a), base ? -7 : peak, r * Math.sin(a)];
    };
    for (let i = 0; i < 320; i++)
      m.face(0x637079, point(i, true), point(i + 1, true), point(i + 1, false), point(i, false), vary(0.025));
  }
}

export function quayKit(m: Masonry, random: () => number, leafDensity: number) {
  const vary = (amount = 0.1) => 1 + (random() - 0.5) * amount * 2;
  function landing(canal?: { x: number; width: number }) {
    for (let x = -32; x <= 32; x += 2) {
      if (canal && Math.abs(x - canal.x) <= canal.width / 2) continue;
      m.box(stone, x, -0.32, -4.88, 1.98, 0.59, 0.56, vary());
      if (x % 4) {
        m.turn(
          wood,
          x,
          -4.87,
          [
            [-2, 0.15],
            [0.53, 0.145],
            [0.54, 0],
          ],
          10,
        );
        m.turn(
          iron,
          x,
          -4.87,
          [
            [0.28, 0.154],
            [0.38, 0.154],
          ],
          10,
        );
      }
    }
    for (let i = 0; i < 21; i++) {
      const z = -4.98 - 0.25 * i;
      m.box(wood, 0, (i - 1) * 0.063, z, 1.48, 0.127, 0.247, vary(0.22));
    }
    for (const s of [-1, 1]) {
      for (const z of [-5, -7, -9]) {
        const y = (-5 - z) * 0.252;
        m.turn(
          wood,
          s * 0.687,
          z,
          [
            [y - 0.21, 0.064],
            [y + 0.77, 0.064],
            [y + 0.77, 0],
          ],
          8,
        );
      }
      const x = s * 0.69;
      m.face(0xc3a372, [x, 0.61, -5], [x, 1.62, -9], [x, 1.69, -9], [x, 0.68, -5]);
    }

    // Stone compass rose set into the centre of the quay.
    const centre: [number, number, number] = [0, 0.006, 0.42];
    m.turn(
      0xb69b77,
      0,
      0.42,
      [
        [0.003, 1.56],
        [0.003, 0],
      ],
      48,
    );
    m.turn(
      0x65645a,
      0,
      0.42,
      [
        [0.004, 1.49],
        [0.004, 1.4],
      ],
      48,
    );
    for (let i = 0; i < 16; i++) {
      const a = (i * tau) / 16,
        r = i % 2 === 0 ? 1.39 : 0.93;
      const point = (angle: number, radius: number): [number, number, number] => [
        Math.cos(angle) * radius,
        0.006,
        0.42 + Math.sin(angle) * radius,
      ];
      m.face(0x5c6262, centre, point(a - 0.2, 0.41), point(a, r), point(a, r));
      m.face(0xe4c99c, centre, point(a, r), point(a + 0.2, 0.41), point(a + 0.2, 0.41));
    }
    m.turn(
      0x996c39,
      0,
      0.42,
      [
        [0.008, 0.19],
        [0.008, 0],
      ],
      16,
    );
  }
  function fountain(x: number, z: number) {
    m.turn(
      0xb19370,
      x,
      z,
      [
        [0, 1.35],
        [0.17, 1.35],
        [0.17, 1.2],
        [0.54, 1.2],
        [0.54, 1.3],
        [0.66, 1.3],
        [0.66, 1.03],
        [0.35, 1.03],
      ],
      12,
    );
    m.turn(0x529c9b, x, z, [
      [0.5, 1.06],
      [0.5, 0],
    ]);
    m.turn(
      stone,
      x,
      z,
      [
        [0.49, 0.46],
        [0.76, 0.46],
        [0.88, 0.28],
        [1.13, 0.21],
        [1.46, 0.75],
        [1.54, 0.75],
        [1.54, 0.1],
        [1.92, 0.1],
        [2.04, 0.2],
        [2.27, 0],
      ],
      16,
    );
    for (let i = 0; i < 6; i++) {
      const a = (i * tau) / 6;
      m.turn(
        0x90d2cd,
        x + 0.75 * Math.cos(a),
        z + 0.75 * Math.sin(a),
        [
          [0.5, 0.038],
          [1.51, 0.018],
        ],
        5,
      );
    }
  }
  function leaves(x: number, y: number, z: number, r: number, h: number, paint: number, amount: number) {
    for (let i = 0; i < amount; i++) {
      const a = random() * tau,
        v = random() * 2 - 1;
      const radius = r * Math.sqrt(1 - v * v) * vary(0.22);
      const u = x + radius * Math.cos(a),
        w = z + radius * Math.sin(a),
        t = y + h * v;
      const size = ((0.078 + 0.11 * random()) * Math.min(1, r * 2.7)) / Math.sqrt(leafDensity),
        dx = Math.cos(a) * size,
        dz = Math.sin(a) * size;
      const tilt = (0.6 - random() * 1.7) * size;
      const shade = vary(0.34) * 1.32;
      // Preserve the deterministic sequence and plant positions across presets.
      if (i >= amount * leafDensity) continue;
      m.face(
        paint,
        // Pointed at both ends and half as wide as long, darker where the crown shades itself.
        [u - 0.62 * dz, t, w + 0.62 * dx],
        [u + 1.45 * dx, t + 1.45 * tilt, w + 1.45 * dz],
        [u + 0.62 * dz, t, w - 0.62 * dx],
        [u - 1.45 * dx, t - 1.45 * tilt, w - 1.45 * dz],
        shade * (0.8 + 0.24 * v),
      );
    }
  }
  function olive(x: number, z: number) {
    m.turn(
      0x9e8361,
      x,
      z,
      [
        [0, 1.08],
        [0.48, 1.08],
        [0.49, 1.13],
        [0.59, 1.13],
        [0.59, 0],
      ],
      12,
    );
    m.turn(
      0x60432f,
      x,
      z,
      [
        [0.56, 0.36],
        [1.42, 0.19],
        [2.38, 0.28],
        [3, 0.08],
      ],
      9,
    );
    for (let i = 0; i < 11; i++) {
      const a = (i * tau) / 11,
        u = x + Math.sin(a),
        w = z + Math.cos(a),
        y = 2.56 + random() * 1.23;
      m.face(0x543b24, [x - 0.15, 1.46, z], [x + 0.15, 1.46, z], [u + 0.09, y, w], [u - 0.09, y, w]);
      leaves(u, y, w, 0.77, 0.71, i % 2 ? 0x80873e : 0x556631, 217);
    }
    leaves(x, 3.98, z, 1.11, 0.66, 0x93984d, 350);
  }
  function barrel(x: number, y: number, z: number) {
    m.turn(
      wood,
      x,
      z,
      [
        [y, 0.31],
        [y + 0.44, 0.39],
        [y + 0.94, 0.31],
        [y + 0.94, 0],
      ],
      12,
      vary(0.21),
    );
    for (const h of [0.11, 0.43, 0.78]) {
      const r = h === 0.43 ? 0.4 : 0.356;
      m.turn(
        iron,
        x,
        z,
        [
          [y + h, r],
          [y + h + 0.055, r],
        ],
        12,
      );
    }
  }
  return { landing, fountain, leaves, olive, barrel };
}
