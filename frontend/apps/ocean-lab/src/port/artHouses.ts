import type { Masonry } from './artMesh';

const stone = 0xefd6a8,
  timber = 0x885532,
  dark = 0x372e29;
const stucco = [0xead8b4, 0xd78f66, 0xe9b96d, 0xf6e2bf, 0xe8c08f] as const;
const shutters = [0x34615b, 0x557973, 0x555f40, 0x41667a];

export function houses(m: Masonry, random: () => number, glass: Masonry) {
  function windowAt(x: number, y: number, z: number, shade: number) {
    m.box(stone, x, y, z - 0.05, 1.05, 1.65, 0.16);
    m.box(0x243b41, x, y, z - 0.15, 0.86, 1.45, 0.09);
    m.box(timber, x, y, z - 0.2, 0.06, 1.5, 0.04);
    m.box(timber, x, y + 0.24, z - 0.2, 0.88, 0.06, 0.04);
    m.box(stone, x, y - 0.82, z - 0.15, 1.18, 0.13, 0.35);
    for (const dir of [-1, 1]) {
      const dx = x + dir * 0.72;
      m.box(shade, dx, y, z - 0.08, 0.4, 1.46, 0.11);
      for (let j = 0; j < 9; j++) m.box(shade, dx, y - 0.42 + j * 0.105, z - 0.14, 0.34, 0.074, 0.04, 1.34);
      m.box(0xc59052, x + dir * 0.214, y - 0.26, z - 0.199, 0.357, 0.89, 0.009, 0.68);
      for (const h of [-0.54, 0.54]) m.box(dark, dx, y + h, z - 0.15, 0.43, 0.075, 0.05);
    }
  }

  function door(x: number, z: number, r = 0.86) {
    m.box(dark, x, 1, z - 0.08, 2 * r, 2, 0.19);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI,
        b = ((i + 1) / 18) * Math.PI;
      m.face(
        dark,
        [x, 2, z - 0.18],
        [x + r * Math.cos(a), 2 + r * Math.sin(a), z - 0.18],
        [x + r * Math.cos(b), 2 + r * Math.sin(b), z - 0.18],
        [x, 2, z - 0.18],
      );
    }
    for (let i = 0; i < 10; i++) {
      const xx = r * (-0.9 + 0.2 * i),
        height = 2 + Math.sqrt(r * r - xx * xx);
      m.box(timber, x + xx, height * 0.5, z - 0.18, r * 0.183, height, 0.09, 0.8 + 0.4 * random());
    }
    for (const h of [0.3, 1.65]) {
      m.box(dark, x, h, z - 0.24, 2 * r, 0.11, 0.08);
      for (const dir of [-1, 1])
        for (const u of [0.22, 0.63, 0.88]) m.box(0xc39555, x + dir * r * u, h, z - 0.283, 0.04, 0.04, 0.024);
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++)
        m.box(stone, x + s * (r + 0.15), i * 0.4 + 0.2, z - 0.16, 0.29, 0.39, 0.39, 0.83 + random() * 0.23);
      m.box(0xdcaa4a, x + s * 0.16, 1.02, z - 0.28, 0.12, 0.17, 0.1);
    }
    for (let i = 0; i < 15; i++) {
      const a = (i * Math.PI) / 15,
        b = ((i + 1) * Math.PI) / 15;
      const stoneOuter = r + (i === 7 ? 0.44 : 0.31);
      const corner = (angle: number, radius: number, depth: number): [number, number, number] => [
        x + radius * Math.cos(angle),
        2 + radius * Math.sin(angle),
        z - depth,
      ];
      m.face(
        stone,
        corner(a, r, 0.34),
        corner(a, stoneOuter, 0.34),
        corner(b, stoneOuter, 0.34),
        corner(b, r, 0.34),
        0.8 + random() * 0.22,
      );
      m.face(
        stone,
        corner(a, stoneOuter, 0.34),
        corner(a, stoneOuter, 0),
        corner(b, stoneOuter, 0),
        corner(b, stoneOuter, 0.34),
      );
    }
  }

  function roof(x: number, base: number, z: number, width: number, depth: number, detail: boolean) {
    const w = width / 2 + 0.24,
      ridge = z + depth / 2,
      peak = base + depth * 0.28;
    const front = z - 0.32,
      back = z + depth + 0.32;
    const color = random() > 0.5 ? 0xc56642 : 0xb65a34;
    for (const side of [-1, 1]) {
      const e = x + side * (w - 0.24);
      m.face(stone, [e, base, z], [e, base, z + depth], [e, peak, ridge], [e, peak, ridge]);
    }
    m.box(timber, x, base - 0.12, ridge, w * 2, 0.24, depth + 0.53);
    for (const edge of [front, back]) {
      const count = Math.ceil(w * (detail ? 8 : 3));
      for (let i = 0; i < count; i++) {
        const a = x - w + (2 * w * i) / count,
          b = a + (2 * w) / count;
        const h = base + random() * 0.045;
        m.face(color, [a, h, edge], [b, h, edge], [b, peak, ridge], [a, peak, ridge], 0.77 + random() * 0.47);
        if (detail)
          m.face(0xdd8051, [a, h, edge], [a + 0.08, h + 0.055, edge], [a + 0.08, peak + 0.05, ridge], [a, peak, ridge]);
      }
    }
    m.box(0xde8050, x, peak, ridge, w * 2 + 0.05, 0.16, 0.22);
  }

  function house(x: number, y: number, z: number, w: number, d: number, h: number, paint: number, detail: boolean) {
    m.box(paint, x, y + h / 2, z + d / 2, w, h, d);
    m.box(0xab8865, x, y + 0.36, z + d / 2, w + 0.11, 0.72, d + 0.1);
    const shade = shutters[Math.floor(random() * shutters.length)]!;
    const windows = Math.floor(w / 2);
    for (let i = 0; i < windows; i++) {
      const xx = x + w * ((i + 0.5) / windows - 0.5);
      if (detail) windowAt(xx, y + h - 1.42, z, shade);
      else m.box(0x374947, xx, y + h - 1.4, z - 0.11, 0.8, 1.38, 0.26);
    }
    if (h > 4.7 && w > 4) {
      if (detail) door(x, z);
      else m.box(timber, x, y + 1, z - 0.11, 1.35, 2, 0.26);
    }
    roof(x, y + h, z, w, d, detail);
    m.box(paint, x - w * 0.26, y + h + 0.6, z + 0.57 * d, 0.65, 2.4, 0.74);
    m.box(0x965039, x - w * 0.26, y + h + 1.83, z + 0.57 * d, 0.87, 0.17, 0.94);
  }

  function canopy(x: number, width: number, cloth: number) {
    for (let i = 0; i < 11; i++) {
      const c = i % 2 ? 0xf9e6c1 : cloth;
      const a = x + (i / 11 - 0.5) * width,
        b = a + width / 11;
      m.face(c, [a, 2.65, 5.51], [b, 2.65, 5.51], [b, 3.46, 6.99], [a, 3.46, 6.99]);
      m.face(c, [a, 2.43, 5.51], [b, 2.43, 5.51], [b, 2.65, 5.51], [a, 2.65, 5.51]);
    }
    for (const side of [-1, 1]) m.box(timber, x + side * width * 0.47, 1.49, 6.35, 0.105, 2.98, 0.105);
  }

  // The deep shop wings leave the sight line into the chapel lane open.
  house(-11.25, 0, 7, 7.6, 5.8, 6.7, 0xf2ce8b, true);
  house(11.25, 0, 7, 7.6, 6.5, 5.53, 0xc0ad8e, true);
  house(-5.65, 0, 7, 3.52, 5.2, 5.9, 0xe8cdae, true);
  house(5.65, 0, 7, 3.52, 5.8, 7.4, 0xdb8d61, true);
  for (const side of [-1, 1]) {
    const x = side * 4;
    m.box(0xdac6a0, x, 1.88, 8.05, 4.65, 3.76, 2.16);
    m.box(stone, x, 3.7, 8.05, 4.91, 0.24, 2.52);
    door(x, 6.95, side === -1 ? 1.26 : 0.8);
    // Open balustrade on the paved roof terraces.
    for (let j = 0; j < 16; j++)
      m.turn(
        stone,
        x - 2.19 + 0.292 * j,
        6.99,
        [
          [3.81, 0.085],
          [4.02, 0.108],
          [4.32, 0.04],
          [4.43, 0.094],
        ],
        7,
      );
    m.box(stone, x, 4.49, 6.99, 4.65, 0.14, 0.29);
    for (const dir of [-1, 1]) {
      const pillar = x + dir * 2.19;
      m.box(stone, pillar, 4.17, 6.99, 0.29, 0.88, 0.29);
      m.turn(stone, pillar, 6.99, [
        [4.61, 0.12],
        [4.75, 0.18],
        [4.87, 0.11],
        [4.91, 0],
      ]);
    }
    const back = side * 3.85;
    for (let j = 0; j < 6; j++) {
      m.box(stone, back, 0.45 + j * 0.59, 9.3, 0.28, 0.56, 0.58);
      m.box(stone, back, 0.45 + j * 0.59, 12.25, 0.28, 0.56, 0.6);
    }
    for (const z of [10.1, 11.44]) {
      m.box(timber, back, 1.93, z, 0.21, 1.5, 0.87);
      m.box(0x244550, side * 3.75, 1.93, z, 0.15, 1.31, 0.68);
      for (let j = 0; j < 3; j++) m.box(dark, side * 3.64, 1.93, z - 0.23 + 0.23 * j, 0.05, 1.36, 0.035);
      m.box(stone, side * 3.67, 1.13, z, 0.44, 0.2, 1.03);
    }
    m.box(0xaf9675, side * 2.7, 0.41, 11.38, 2, 0.82, 4.65);
    m.box(stone, side * 2.7, 0.85, 11.38, 2.1, 0.14, 4.71);
    for (let i = 0; i < 5; i++) m.box(stone, side * 1.83, 0.37 + i * 0.72, 6.94, 0.37, 0.67, 0.29);
    for (let i = 0; i < 6; i++) m.box(timber, side * (2.03 + i * 0.79), 3.51, 6.69, 0.16, 0.17, 0.7);
    for (let i = 0; i < 3; i++) {
      const z = 8.5 + i * 1.8;
      m.box(0x354734, side * 3.86, 4.45, z, 0.17, 1.59, 1.02);
      m.box(stone, side * 3.86, 3.61, z, 0.38, 0.14, 1.21);
    }
  }
  // Hanging lamps, louvres and the shipwright's oak lifting frame.
  for (const x of [-12.78, -9.69, -5.83, -2.16, 2.48, 5.52, 9.76, 12.76]) {
    m.box(dark, x, 2.56, 6.62, 0.077, 0.068, 0.8);
    m.box(dark, x, 2.37, 6.29, 0.049, 0.4, 0.049);
    glass.turn(
      0xefbd66,
      x,
      6.29,
      [
        [1.92, 0.109],
        [2.22, 0.16],
      ],
      6,
    );
    m.turn(
      dark,
      x,
      6.29,
      [
        [2.2, 0.19],
        [2.31, 0.048],
        [2.31, 0],
      ],
      6,
    );
    m.turn(
      dark,
      x,
      6.29,
      [
        [1.84, 0.054],
        [1.94, 0.13],
        [1.94, 0],
      ],
      6,
    );
  }
  for (const x of [8.17, 13.89]) {
    m.box(timber, x, 1.9, 6.31, 0.24, 3.8, 0.24);
    for (const y of [0.48, 2.79, 3.55]) m.box(dark, x, y, 6.31, 0.26, 0.12, 0.26);
    m.box(timber, x, 3.78, 5.23, 0.19, 0.23, 3.64);
    for (const dir of [-1, 1]) {
      const u = x + 0.101 * dir;
      m.face(timber, [u, 1.75, 6.32], [u, 3.76, 4.03], [u, 3.76, 4.34], [u, 2.02, 6.32]);
    }
    m.turn(
      dark,
      x,
      3.85,
      [
        [3.41, 0.11],
        [3.69, 0.13],
      ],
      8,
    );
    m.turn(
      0xae864e,
      x,
      3.85,
      [
        [2.87, 0.021],
        [3.47, 0.021],
      ],
      6,
    );
    m.turn(
      dark,
      x,
      3.85,
      [
        [2.72, 0.041],
        [2.82, 0.094],
        [2.9, 0.03],
      ],
      8,
    );
  }
  m.box(timber, 11.03, 3.54, 6.29, 6, 0.24, 0.31);
  for (const x of [-13, -9]) {
    for (let j = 0; j < 3; j++) m.box(0xb9864c, x, 0.13 + j * 0.225, 6.271, 1.37, 0.19, 0.07);
    for (const side of [-1, 1]) m.box(timber, x + 0.57 * side, 0.36, 6.23, 0.088, 0.7, 0.07);
  }
  canopy(-11, 5.9, 0xc35333);
  canopy(4, 3.65, 0x376b70);
  for (const dx of [-13, -9]) {
    m.box(timber, dx, 0.37, 6.65, 1.35, 0.74, 0.72);
    m.box(0xbd8250, dx, 0.8, 6.65, 1.41, 0.2, 0.79);
    for (let i = 0; i < 20; i++) {
      const x = dx + (random() - 0.5) * 1.12,
        z = 6.4 + random() * 0.46;
      m.turn(
        dx === -13 ? 0xf3a225 : 0x9ba543,
        x,
        z,
        [
          [0.87, 0.1],
          [1, 0.132],
          [1.09, 0.1],
          [1.12, 0],
        ],
        6,
      );
    }
  }

  for (const side of [-1, 1]) {
    house(6.7 * side, 0, 14.4, 6.3, 5.5, 6.5, stucco[side < 0 ? 2 : 0], true);
    for (let i = 0; i < 3; i++) {
      house((17.86 + random()) * side, 0, 0.4 + 6 * i, 6.5, 5.85, 4.7 + random() * 3, stucco[i]!, true);
      house((24.6 + random()) * side, 0, 1.3 + 6 * i, 6.5, 5.9, 6.7 + random() * 3, stucco[i + 1]!, false);
    }
  }
  // The hilltop chapel, its belfry and copper lantern echo the landmark seen from sea.
  m.box(0xead4b5, 0, 2.53, 22, 7, 5.06, 6.6);
  m.box(stone, 0, 5.05, 22, 7.3, 0.3, 7);
  for (const x of [-3, -1.7, 1.7, 3]) {
    m.turn(
      stone,
      x,
      18.55,
      [
        [0, 0.32],
        [0.36, 0.32],
        [0.44, 0.22],
        [4.32, 0.19],
        [4.55, 0.32],
        [4.89, 0.32],
      ],
      10,
    );
  }
  door(0, 18.65, 1.07);
  windowAt(0, 4.05, 18.62, 0x925847);
  m.turn(
    0xb76643,
    0,
    22,
    [
      [5.2, 3.13],
      [6.59, 2.87],
      [7.6, 2.19],
      [8.49, 0.94],
      [8.58, 0],
    ],
    24,
  );
  m.turn(stone, 0, 22, [
    [8.22, 0.93],
    [9.69, 0.75],
    [9.9, 0.89],
    [9.9, 0],
  ]);
  m.turn(
    0x446e66,
    0,
    22,
    [
      [9.9, 1.01],
      [10.61, 0.62],
      [11.27, 0.1],
    ],
    12,
  );
  m.box(0xc89136, 0, 11.48, 22, 0.12, 1.45, 0.12);
  m.box(0xc89136, 0, 11.78, 22, 0.77, 0.13, 0.12);
  m.box(stone, -5, 5, 21, 2.8, 10, 2.8);
  m.box(stone, -5, 9.95, 21, 3.2, 0.35, 3.2);
  for (const x of [-6.15, -3.85]) for (const z of [19.85, 22.15]) m.box(stone, x, 11.35, z, 0.44, 2.6, 0.44);
  m.turn(0x957038, -5, 21, [
    [10.7, 0.72],
    [11.1, 0.44],
    [11.92, 0.34],
    [12.52, 0.11],
  ]);
  m.box(stone, -5, 12.76, 21, 3.2, 0.35, 3.2);
  m.turn(
    0xaa5033,
    -5,
    21,
    [
      [12.93, 2.05],
      [15.4, 0],
    ],
    8,
  );
  for (let row = 0; row < 4; row++) {
    const y = 2 + 3.1 * row,
      z = 26 + row * 6;
    m.box(0x9c9168, 0, y - 3, z + 3, 88, 6, 6.1);
    for (let i = -6; i <= 6; i++) {
      house(
        i * 6.45,
        y,
        z + 0.45,
        5.73,
        5.36,
        3.69 + random() * 3,
        stucco[Math.floor(random() * stucco.length)]!,
        false,
      );
    }
  }
}
