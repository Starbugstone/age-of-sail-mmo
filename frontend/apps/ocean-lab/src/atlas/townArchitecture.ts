import { coat } from './facadePaint';
import { tau, type Masonry } from '../port/masonry';
import { occlusion, type Palette } from './townStyles';

export const timber = 0x785034;
export const iron = 0x382f2a;

export function panel(
  m: Masonry,
  color: number,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  shade = 1,
) {
  const a = x - width / 2,
    b = x + width / 2;
  m.face(color, [a, y, z], [b, y, z], [b, y + height, z], [a, y + height, z], shade);
}

/** Heights and shades of a wall from its foot to its top: darker where it meets the ground
 * and under the roof. `overhang` is a tiled roof; a flat one only has a lip. `below` carries
 * the foot down a slope. */
export function wallRungs(foot: number, top: number, overhang: boolean, below = foot) {
  const reach = (top - foot) * 0.42;
  const rungs: [number, number][] = [
    [foot, occlusion.foot],
    [foot + Math.min(occlusion.footHeight, reach), 1],
    [top - Math.min(occlusion.eaveDepth, reach), 1],
    [top, overhang ? occlusion.eave : occlusion.parapet],
  ];
  if (below < foot) rungs.unshift([below, occlusion.foot]);
  return rungs;
}

/** A retaining wall under a terrace: shaded where the street below meets it, open to the
 * sky at its top. `below` carries it into the ground. */
export function bankRungs(below: number, foot: number, top: number): [number, number][] {
  return [
    [below, occlusion.foot],
    [foot, occlusion.foot],
    [foot + Math.min(occlusion.footHeight, (top - foot) * 0.42), 1],
    [top, 1],
  ];
}

export function arch(
  m: Masonry,
  x: number,
  y: number,
  z: number,
  radius: number,
  spring: number,
  stone: number,
  steps: number,
) {
  const r = radius;
  const crown = y + spring;
  // The opening is a lit floor under a dark vault, not one flat black.
  const { arcade, arcadeFloor, arcadeVault } = occlusion;
  const depth = (height: number) => arcadeFloor + ((arcadeVault - arcadeFloor) * (height - y)) / (spring + r);
  const sill = depth(y),
    head = depth(crown);
  m.face(arcade, [x - r, y, z], [x + r, y, z], [x + r, crown, z], [x - r, crown, z], 1, [sill, sill, head, head]);
  const point = (angle: number, width: number, depth: number): [number, number, number] => [
    x + width * Math.cos(angle),
    crown + width * Math.sin(angle),
    z - depth,
  ];
  for (let i = 0; i < steps; i++) {
    const a = (i * Math.PI) / steps,
      b = ((i + 1) * Math.PI) / steps;
    const edge = r + (i * 2 + 1 === steps ? 0.3 : 0.2);
    m.face(arcade, [x, crown, z], point(a, r, 0), point(b, r, 0), [x, crown, z], 1, [
      head,
      depth(crown + r * Math.sin(a)),
      depth(crown + r * Math.sin(b)),
      head,
    ]);
    m.face(stone, point(a, r, 0.17), point(a, edge, 0.17), point(b, edge, 0.17), point(b, r, 0.17), i % 2 ? 0.88 : 1);
    if (steps > 6) m.face(stone, point(b, r, 0.17), point(a, r, 0.17), point(a, r, 0), point(b, r, 0), 0.67);
  }
  for (const s of [-1, 1]) {
    const pillar = x + s * (r + 0.1);
    m.box(stone, pillar, y + spring / 2, z - 0.09, 0.23, spring, 0.28);
    if (steps > 6) {
      m.box(stone, pillar, y + spring - 0.07, z - 0.12, 0.4, 0.18, 0.39);
      m.box(stone, pillar, y + 0.17, z - 0.12, 0.37, 0.4, 0.35);
    }
  }
}

export function tiledRoof(m: Masonry, w: number, d: number, eave: number, color: number, detail: boolean) {
  const half = w / 2 + 0.31,
    ridge = d / 2,
    height = Math.min(3.1, Math.min(w, d) * 0.27);
  const pitch = eave + height,
    peak = Math.max(0.35, half - d * 0.32);
  m.box(timber, 0, eave - 0.114, ridge, half * 2, 0.23, d + 0.59, 0.8);
  const strips = detail ? Math.ceil(w * 3.1) : 1;
  // Tiles weather darker down the slope, where the rain carries the soot to the eave.
  const slope = [occlusion.roofEave, occlusion.roofEave, 1, 1];
  for (const dir of [-1, 1]) {
    const edge = ridge + dir * (ridge + 0.36);
    for (let i = 0; i < strips; i++) {
      const u = dir * (1 - (2 * i) / strips),
        v = dir * (1 - (2 * (i + 1)) / strips);
      const shade = (dir > 0 ? 0.86 : 1) * (1 + 0.09 * Math.sin(i * 18.15 + w));
      m.face(
        color,
        [half * u, eave, edge],
        [half * v, eave, edge],
        [peak * v, pitch, ridge],
        [peak * u, pitch, ridge],
        shade,
        slope,
      );
      if (detail)
        m.face(
          color,
          [half * u, eave + 0.012, edge],
          [half * u - dir * 0.066, eave + 0.055, edge],
          [peak * u - dir * 0.036, pitch + 0.054, ridge],
          [peak * u, pitch + 0.012, ridge],
          shade * 1.28,
          slope,
        );
    }
    const a = dir * half,
      b = dir * peak;
    m.face(
      color,
      [a, eave, ridge - dir * (ridge + 0.36)],
      [a, eave, edge],
      [b, pitch, ridge],
      [b, pitch, ridge],
      0.87,
      slope,
    );
  }
  m.box(color, 0, pitch, ridge, peak * 2 + 0.2, 0.19, 0.28, 1.26);
}

export function flag(m: Masonry, x: number, y: number, z: number, scale: number, color: number) {
  m.box(timber, x, y + 1.6 * scale, z, 0.095 * scale, 3.8 * scale, 0.095 * scale);
  const point = (k: number, t: number): [number, number, number] => [
    x + 3.17 * scale * t,
    y + (3.4 - 0.32 * Math.sin(t * 5) - 0.54 * t - k * (1.55 - 0.64 * t)) * scale,
    z + 0.36 * scale * Math.sin(t * 8),
  ];
  for (let i = 0; i < 8; i++) {
    const a = i / 8,
      b = (i + 1) / 8;
    for (const [low, high, tint] of [
      [0, 0.15, 0xf4cb6c],
      [0.15, 0.9, color],
      [0.9, 1, 0xf4cb6c],
    ] as const)
      m.bays(
        tint,
        point(high, a),
        point(high, b),
        point(low, b),
        point(low, a),
        [a * 0.79 * scale, high, b * 0.79 * scale, low],
        coat.bunting,
      );
  }
  m.turn(
    0xefbb51,
    x,
    z,
    [
      [y + 3.45 * scale, 0.14 * scale],
      [y + 3.8 * scale, 0],
    ],
    6,
  );
}

export function cupola(m: Masonry, palette: Palette, x: number, y: number, z: number, r: number, detail: boolean) {
  const stone = palette.stone,
    color = palette.copper;
  m.turn(
    stone,
    x,
    z,
    [
      [y, r],
      [y + r * 0.43, r],
      [y + r * 0.43, r * 1.07],
      [y + r * 0.53, r * 1.07],
      [y + r * 0.53, 0],
    ],
    16,
  );
  const base = y + r * 0.53;
  const profile: [number, number][] = [];
  for (let i = 0; i <= 6; i++)
    profile.push([base + r * 1.12 * Math.sin((i * Math.PI) / 12), r * Math.cos((i * Math.PI) / 12)]);
  m.turn(color, x, z, profile, 24);
  for (let i = 0; i < 12; i++) {
    const a = (tau * i) / 12;
    if (detail) {
      const rib = (j: number, t: number): [number, number, number] => {
        const [h, radius] = profile[j]!;
        return [x + Math.cos(a + t) * (radius + 0.035), h + 0.04, z + Math.sin(a + t) * (radius + 0.035)];
      };
      for (let j = 0; j < 6; j++) m.face(stone, rib(j, 0), rib(j, 0.039), rib(j + 1, 0.039), rib(j + 1, 0), 0.84);
    }
    m.place(x, z, a, () => panel(m, iron, 0, y + 0.08 * r, -r - 0.02, r * 0.14, r * 0.27));
  }
  m.turn(
    stone,
    x,
    z,
    [
      [base + r, r * 0.2],
      [base + r * 1.36, r * 0.18],
      [base + r * 1.36, r * 0.24],
      [base + r * 1.42, r * 0.24],
      [base + r * 1.42, 0],
    ],
    10,
  );
  m.turn(
    0xd69b3e,
    x,
    z,
    [
      [base + r * 1.42, r * 0.22],
      [base + r * 1.58, r * 0.1],
      [base + r * 1.86, 0],
    ],
    10,
  );
}

export function belfry(
  m: Masonry,
  palette: Palette,
  x: number,
  base: number,
  z: number,
  w: number,
  h: number,
  spire: boolean,
) {
  const stone = palette.stone;
  const top = base + h;
  m.walls(spire ? palette.plaster[1]! : stone, x, z, w, w, wallRungs(base, top, false), 0.9);
  for (const y of [base + h * 0.17, top - w, top]) m.box(stone, x, y, z, w * 1.16, w * 0.09, w * 1.16);
  for (let i = 0; i < 4; i++)
    m.place(x, z, (i * Math.PI) / 2, () => {
      for (const side of [-1, 1]) {
        const offset = side * w * 0.19;
        arch(m, offset, top - w * 0.86, -w * 0.5 - 0.04, w * 0.105, w * 0.55, stone, 5);
        m.box(stone, side * w * 0.44, base + h * 0.48, -w * 0.5, w * 0.084, h * 0.93, 0.18);
      }
      for (const level of [0.27, 0.48]) panel(m, iron, 0, base + h * level, -w * 0.5 - 0.026, w * 0.1, w * 0.36);
    });
  if (spire) {
    m.turn(
      palette.copper,
      x,
      z,
      [
        [top, w * 0.68],
        [top + w * 0.24, w * 0.53],
        [top + w * 1.61, w * 0.05],
        [top + w * 1.61, 0],
      ],
      8,
    );
    m.turn(
      0xd6a147,
      x,
      z,
      [
        [top + w * 1.54, w * 0.07],
        [top + w * 1.71, w * 0.11],
        [top + w * 1.92, 0],
      ],
      8,
    );
  } else {
    for (let i = 0; i < 4; i++)
      m.place(x, z, (i * Math.PI) / 2, () => {
        for (let j = 0; j < 4; j++)
          m.box(stone, (j - 1.5) * w * 0.26, top + w * 0.145, -w * 0.48, w * 0.16, w * 0.28, w * 0.18);
      });
    flag(m, x, top, z, Math.max(1, w * 0.31), palette.banner);
  }
}

export function cypress(m: Masonry, x: number, y: number, z: number, h: number, shade: number) {
  const r = 0.107 * h;
  m.turn(
    timber,
    x,
    z,
    [
      [y, 0.19],
      [y + h * 0.46, 0.13],
    ],
    6,
  );
  m.turn(
    0x415329,
    x,
    z,
    [
      [y + h * 0.14, r * 0.4],
      [y + h * 0.29, r],
      [y + h * 0.72, r * 0.75],
      [y + h, 0],
    ],
    8,
    shade,
  );
  for (const sign of [-1, 1])
    m.turn(
      sign < 0 ? 0x4c6030 : 0x344c2e,
      x + sign * r * 0.57,
      z - r * 0.28,
      [
        [y + h * 0.18, r * 0.1],
        [y + h * 0.37, r * 0.58],
        [y + h * 0.76, r * 0.28],
        [y + h * (0.84 + sign * 0.07), 0],
      ],
      5,
      shade,
    );
}
