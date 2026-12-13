import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';

export interface Portrait {
  skin: string;
  hair: string;
  variant: number;
  beard?: boolean;
  covered?: boolean;
  detail?: 'full' | 'sea';
}

type Sample = [x: number, y: number, z: number, colour: Color3, light?: number];
type Section = [height: number, width: number, back: number, side: number, front: number, bridge: number];

// Transverse sections in millimetres. The underside curves back from the chin into
// the neck. The brow, cheekbones and muzzle are sculpted into the same surface.
const sections: Section[] = [
  [0, 9, 63, 71, 79, 0],
  [4, 22, 38, 58, 88, 0],
  [12, 35, 7, 39, 93, 0],
  [23, 45, -21, 21, 92, 0],
  [31, 51, -38, 12, 90, 0],
  [41, 57, -51, 5, 94, 0],
  [50, 60, -60, 1, 95, 0],
  [61, 63, -69, -2, 94, 2],
  [66, 64.5, -75, -3, 93.7, 7],
  [70, 65.6, -79, -3.4, 93.5, 17],
  [76, 67, -85, -4, 93.4, 23],
  [82, 68.5, -90, -4.4, 93.5, 22.5],
  [92, 70.7, -98, -5, 94, 18.5],
  [103, 72, -104, -5, 94, 14],
  [114, 73, -108, -5, 94, 9],
  [124, 73, -111, -6, 96, 7],
  [133, 74, -113, -6, 99, 5],
  [143, 75, -114, -6, 99, 1],
  [157, 76, -113, -6, 98, 0],
  [173, 75, -110, -7, 94, 0],
  [190, 71, -102, -7, 86, 0],
  [205, 63, -91, -8, 74, 0],
  [218, 51, -75, -9, 58, 0],
  [227, 36, -56, -10, 40, 0],
  [233, 18, -34, -11, 16, 0],
  [235, 2, -13, -11, -9, 0],
];
const seaSections = sections.filter(([y]) => ![4, 31, 50, 66, 82, 103, 143, 173, 205, 227].includes(y));
const bell = (value: number, spread: number) => Math.exp(-((value / spread) ** 2));
const unit = (value: number) => Math.max(0, Math.min(1, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const tau = 2 * Math.PI;

function sectionAt(height: number): Section {
  let i = 1;
  while (i < sections.length - 1 && sections[i]![0] < height) i++;
  const a = sections[i - 1]!,
    b = sections[i]!;
  const t = unit((height - a[0]) / (b[0] - a[0]));
  return [height, mix(a[1], b[1], t), mix(a[2], b[2], t), mix(a[3], b[3], t), mix(a[4], b[4], t), mix(a[5], b[5], t)];
}

/** Shared bind-pose head for the quay and the open boat. Chin at y=0, facing +Z.
 * All the planes, hair and features share a vertex-colour draw with the clothing. */
export function portrait({
  skin,
  hair,
  variant,
  beard = false,
  covered = false,
  detail = 'full',
}: Portrait): VertexData {
  const close = detail === 'full';
  const face = Color3.FromHexString(skin),
    locks = Color3.FromHexString(hair);
  const lip = face.multiply(new Color3(0.97, 0.76, 0.79));
  const brow = Color3.Lerp(locks, face.scale(0.36), 0.46);
  const shade = face.multiply(new Color3(0.65, 0.52, 0.52));
  const lean = Math.sin(variant * 2.7 + 0.3),
    broad = Math.cos(variant * 1.72),
    age = Math.sin(variant * 1.45 + 0.7);
  const weathered = unit((age + 0.4) * 0.85);
  const smile = close ? 0.5 + 0.48 * Math.cos(variant * 2.45 + 0.35) : 0.25;
  const pupilX = 31.5 + 1.9 * lean,
    span = 14.6 + broad * 1.4;
  const xyz: number[] = [],
    indices: number[] = [],
    colors: number[] = [];
  // Parameterised patches keep the winding consistent in Babylon's left-handed scene.
  function patch(
    columns: number,
    rows: number,
    point: (u: number, v: number, i: number, j: number) => Sample,
    wrap = false,
    flip = false,
  ) {
    const start = xyz.length / 3,
      pitch = wrap ? columns : columns + 1;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i < pitch; i++) {
        const [x, y, z, colour, light = 1] = point(i / columns, j / rows, i, j);
        xyz.push(x * 0.001, y * 0.001, z * 0.001);
        colors.push(unit(colour.r * light), unit(colour.g * light), unit(colour.b * light), 1);
        if (j === 0 || (!wrap && i === columns)) continue;
        const a = start + (j - 1) * pitch + i,
          b = start + (j - 1) * pitch + ((i + 1) % pitch);
        if (flip) indices.push(a, b, b + pitch, a, b + pitch, a + pitch);
        else indices.push(a, a + pitch, b + pitch, a, b + pitch, b);
      }
  }

  const widthAt = ([y, width]: Section) =>
    width * (1 + 0.036 * broad + (0.092 * lean + (beard ? 0.059 : -0.024)) * bell(y - 42, 38));
  function relief(x: number, row: Section) {
    const [y, , , side, front, bridge] = row;
    const r = Math.abs(x);
    const curve = Math.max(0, 1 - (r / widthAt(row)) ** 2.5) ** 0.59;
    const mask = unit((y - 1) / 18) * unit((215 - y) / 27);
    const plane = mix(side, front, curve);
    const orbit = bell(r - pupilX, 17) * (3.4 * bell(y - 132, 9.5) - 5.2 * bell(y - 114, 11.6));
    const cheek =
      (4.4 + 2.2 * smile) * bell(r - 45, 17) * bell(y - 94, 20) -
      (2.1 + 1.9 * weathered) * bell(r - 43, 14) * bell(y - 61, 19);
    const nose =
      bridge * (1 + 0.13 * age) * bell(r, 10.3 + 1.7 * broad + 2.8 * bell(y - 75, 9)) +
      9.7 * bell(y - 72, 5.5) * bell(r - 13, 5);
    const muzzle =
      3.1 * bell(r, 24) * bell(y - 44, 13) -
      (1.7 + 1.1 * smile) * bell(r - 24 - (58 - y) * 0.35, 4.9) * bell(y - 53, 12);
    return plane + mask * (orbit + cheek + nose + muzzle);
  }
  const frontAt = (x: number, y: number) => relief(x, sectionAt(y));
  const head = close ? sections : seaSections;
  // Concentrate the front vertices at the nose and the corners of the eyes.
  const fractions = close
    ? [0, 0.075, 0.15, 0.215, 0.3, 0.405, 0.52, 0.645, 0.755, 0.86, 0.942, 0.984]
    : [0, 0.104, 0.21, 0.33, 0.46, 0.63, 0.81, 0.94];
  const half = fractions.length,
    count = 3 * half;
  patch(
    count,
    head.length - 1,
    (_u, _v, i, j) => {
      const row = head[j]!;
      const [y, , back, side] = row;
      const width = widthAt(row);
      if (i > half * 2) {
        const theta = ((i - half * 2) * Math.PI) / half;
        return [width * Math.cos(theta), y, mix(side, back, Math.sin(theta)), face, 0.9];
      }
      const x = (i < half ? -1 : 1) * width * (fractions[Math.abs(i - half)] ?? 1);
      const r = Math.abs(x);
      const flush = bell(y - 87, 17) * bell(r - 41, 22) + 0.6 * bell(y - 79, 10) * bell(r, 17);
      const socket = bell(r - pupilX, 20) * bell(y - 117, 12);
      const crease =
        bell(y - 102 + 0.24 * (r - 42), 4.4) * bell(r - 41, 15) +
        0.82 * bell(y - 143 - 1.2 * Math.cos(x * 0.21), 3.6) * bell(r, 42);
      const value =
        1 -
        0.18 * socket -
        0.107 * weathered * crease -
        0.105 * bell(y - 65, 5) * bell(r, 19) -
        0.18 * bell(y, 8) +
        0.052 * bell(y - 96, 7) * bell(r - 42, 20) +
        0.055 * bell(y - 81, 9) * bell(r, 6);
      const skinColour = face.multiply(new Color3(1 + 0.045 * flush, 1 - 0.075 * flush, 1 - 0.05 * flush));
      return [x, y, relief(x, row), skinColour, value];
    },
    true,
  );
  // Close the loops under the chin and at the crown without coincident poles.
  for (let i = 1; i < count - 1; i++) {
    const top = (head.length - 1) * count;
    indices.push(0, i, i + 1, top, top + i + 1, top + i);
  }

  for (const s of [-1, 1]) {
    const lid = (u: number) => {
      const x = s * (pupilX + (2 * u - 1) * span);
      const arc = Math.sin(Math.PI * u) ** 0.74;
      const baseline = 113 + (2.1 - 2.32 * age) * u + 0.98 * age + s * 0.51 * lean;
      const low = baseline - (4.1 + 0.41 * lean - 1.22 * smile) * arc,
        high = baseline + (5.8 - 1.44 * weathered + 1.59 * (0.5 - u)) * arc;
      return { x, arc, low, high };
    };
    const lash = brow.scale(0.62),
      iris = variant % 3 === 0 ? new Color3(0.19, 0.235, 0.21) : new Color3(0.245, 0.148, 0.085);
    const linen = Color3.Lerp(face, new Color3(0.83, 0.805, 0.75), 0.8);
    const eyeLod = close ? 16 : 8;
    const pupil = lash.scale(0.28);
    patch(
      close ? 22 : 8,
      close ? 8 : 3,
      (u, v) => {
        const { x, arc, low, high } = lid(u);
        const y = mix(low - 0.18, high + 0.18, v);
        const dx = x - s * pupilX + 0.35 * lean,
          dy = y - 114.6;
        const r = Math.hypot(dx, dy);
        const tone = r < 3.2 ? pupil : r < 5.85 ? iris : linen;
        const glint = close && Math.hypot(dx + 1.53, dy - 1.52) < 0.87;
        return [
          x,
          y,
          frontAt(x, y) + 1.4 + arc * (2.05 + 0.9 * Math.sin(Math.PI * v)),
          glint ? Color3.White() : tone,
          glint ? 1.2 : 1 - 0.34 * v,
        ];
      },
      false,
      s < 0,
    );
    for (const upper of [false, true]) {
      patch(
        eyeLod,
        close ? 3 : 2,
        (u, v) => {
          const { x, arc, low, high } = lid(u);
          const y = upper ? high + v * (3 + 5 * arc) : low - (1 - v) * (3 + 4.4 * arc);
          const edge = upper ? 1 - v : v;
          const tint = upper && v === 0 ? lash : !upper && v === 1 ? lip : face;
          return [
            x,
            y,
            frontAt(x, y) - 0.2 + (2.2 + 1.96 * arc) * edge + 0.77 * Math.sin(v * Math.PI),
            tint,
            0.95 - 0.09 * Number(upper) * v,
          ];
        },
        false,
        s < 0,
      );
    }
    patch(
      close ? 10 : 6,
      2,
      (u, v) => {
        const x = s * (12 + 44 * u);
        const y =
          128.5 +
          1.75 * s * smile +
          (4.6 + lean - (beard ? 1.3 : 0)) * Math.sin(3.1 * u) -
          (2.5 + 3.7 * age) * u +
          2.5 * lean * (1 - u) +
          v * (0.6 + (5.9 + (beard ? 2.1 : 0) - 5.1 * u) * unit(u * 7));
        return [
          x,
          y,
          frontAt(x, y) + 1.5 + 0.4 * Math.sin(v * Math.PI),
          Color3.Lerp(brow, face, 0.09 + 0.4 * v * v),
          0.8 + 0.16 * v,
        ];
      },
      false,
      s < 0,
    );
    if (close)
      patch(
        6,
        2,
        (u, v) => {
          const x = s * (6 + 9 * u),
            y = 68 + 2 * u + (v - 0.5) * (0.4 + 2.9 * Math.sin(u * Math.PI));
          const opening = Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
          return [x, y, frontAt(x, y) + 0.84, Color3.Lerp(face, shade, opening), 0.94 - 0.31 * opening];
        },
        false,
        s < 0,
      );
    // A curled rim around a recessed concha. The ear turns out from the temple.
    const n = close ? 12 : 8;
    const start = xyz.length / 3;
    const depths = close ? [-0.4, 2.4, -0.7, 3.8, 2, -3.3] : [0, 2.7, 0.3, -2.8];
    patch(
      n,
      depths.length - 1,
      (u, v, _i, j) => {
        const a = tau * u,
          h = Math.sin(a),
          r = 0.14 + 0.86 * v;
        const t = r * Math.cos(a) * (13 + 3.1 * h);
        const shell = depths[j]!;
        const y = 100 + r * 30 * h;
        const x = s * (76 + broad * 2.6 + 0.5 * t + shell + 4.4 * h * r);
        return [
          x,
          y,
          -4 - 0.94 * t + 0.55 * shell - 4.1 * r * h,
          Color3.Lerp(lip, face, v),
          0.74 + shell * 0.053 + 0.18 * v,
        ];
      },
      true,
      s > 0,
    );
    for (let i = 1; i < n - 1; i++) {
      if (s > 0) indices.push(start, start + i + 1, start + i);
      else indices.push(start, start + i, start + i + 1);
    }
  }
  patch(close ? 16 : 10, 6, (u, v) => {
    const k = 2 * u - 1,
      x = k * (24 + 2.3 * broad + 3.5 * smile);
    const seam = 42 + (7.2 * smile - 1.65) * k * k + (0.6 + lean) * k - 0.85 * bell(k, 0.14);
    const thick = 1 - k * k;
    const y = seam + (v - 0.5) * (0.75 + (11.4 - 1.6 * age + 2.6 * bell(Math.abs(k) - 0.27, 0.14)) * thick);
    const crease = v === 0.5;
    const tone = crease ? shade.scale(0.68) : v === 0 || v === 1 ? face : lip;
    return [
      x,
      y,
      frontAt(x, y) + 1.3 + thick * (1.1 + 1.52 * Math.abs(Math.sin(v * tau))) + 0.45 * Math.cos(v * tau),
      tone,
      v < 0.5 ? 1.06 : 0.9,
    ];
  });

  // Short, wind-combed hair. Suppress the raised part under a hat.
  const hairColumns = close ? 42 : 25;
  const hairRows = close ? 11 : 7;
  const crown = xyz.length / 3 + hairRows * hairColumns;
  const part = (variant % 2 === 0 ? 1 : -1) * 0.43;
  function comb(a: number, v: number, extra = 0): Sample {
    const c = Math.cos(a),
      t = Math.sin(a);
    const edge =
      60 +
      10 * lean +
      47 * unit((c + 0.48) / 0.54) +
      18 * bell(c, 0.22) -
      12 * bell(c - 0.37, 0.14) +
      (57 + 10 * weathered - 7 * broad) * unit((c - 0.43) / 0.43) +
      4 * Math.sin(5 * a + variant) +
      3.7 * Math.sin(9 * a);
    const y = mix(edge, 235, Math.sin((v * Math.PI) / 2));
    const row = sectionAt(y);
    const ridge = a + Math.sin(v * Math.PI) * part * (0.56 + 0.25 * age) + 0.055 * Math.cos(4 * a + 5 * v);
    const wave = Math.cos(15 * ridge + variant);
    const fringe = bell(a + part, 0.72) * bell(v - 0.37, 0.42);
    const volume = covered ? 4.7 : 8.6 + (12.2 - 5 * lean) * fringe;
    const lift = 2.2 + (volume - 1 + 2 * wave - 4 * bell(a - part, 0.096)) * unit(v * 9) * unit((1 - v) * 4) + extra;
    const x = widthAt(row) * t;
    const z = c > 0 ? relief(x, row) : mix(row[3], row[2], -c);
    const spread = Math.cos(v * Math.PI * 0.5) * lift;
    return [
      x + spread * t - 7 * v * lean,
      y + (covered ? 4.1 : 8.3) * v * v + 0.46 * lift * Math.sin(v * Math.PI),
      z + c * spread,
      locks,
      0.76 + 0.136 * wave + 0.19 * v + 0.15 * fringe - 0.22 * bell(a - part, 0.082) + 0.057 * Math.sin(29 * a + v),
    ];
  }
  patch(hairColumns, hairRows, (u, v) => comb(tau * (u - 0.5), v), true);
  for (let i = 1; i < hairColumns - 1; i++) indices.push(crown, crown + i + 1, crown + i);
  if (close) {
    // Locks taper to separate points at the hairline and curve back into the crown.
    for (const angle of [
      -2.7, -2.13, -1.29, -1.16, -0.84, -0.63, -0.43, -0.25, -0.06, 0.18, 0.54, 0.73, 1.1, 1.24, 2.2, 2.61,
    ]) {
      if (covered && Math.abs(angle) < 0.86) continue;
      patch(4, 5, (u, v) => {
        const arc = Math.sin(Math.PI * v),
          side = angle < 0 ? -1 : 1;
        const a = angle - 0.16 * v * side + 0.19 * (u - 0.5) * (0.17 + arc) + 0.08 * Math.sin(4 * v + variant);
        const yShift = 5 + 4 * bell(Math.abs(angle) - 1.21, 0.2) + 2 * Math.cos(angle * 5);
        const [x, y, z, , light] = comb(a, 0.04 + 0.44 * v, 1.2 + arc * (0.4 + 3.2 * Math.sin(u * Math.PI)));
        return [x, y - yShift * (1 - v) ** 3, z, locks, (light ?? 1) * (0.78 + 0.36 * Math.sin(u * Math.PI))];
      });
    }
  }
  if (beard) {
    patch(close ? 22 : 14, close ? 7 : 4, (u, v) => {
      const t = 2 * u - 1;
      const top =
        28 + (42 - 12 * age) * Math.abs(t) ** 1.65 + (45 + 12 * age) * Math.abs(t) ** 6 + 2.1 * Math.cos(20 * t);
      const y = 2 + v * (top - 2);
      const row = sectionAt(y);
      const x = t * widthAt(row) * 0.993;
      const curl = Math.cos(t * 39 + v * 1.65 + age);
      const depth = 2.5 + (1 - v) * (8 + 4 * lean) + 1.32 * curl;
      return [
        x + t * depth,
        y - (1 - v) * (9 + 7 * weathered + 2 * broad) * (1 - 0.51 * t * t),
        relief(x, row) + depth * (1 - t * t),
        Color3.Lerp(locks, face, Math.max(0, v - 0.85) * 1.95),
        0.69 + 0.118 * curl + 0.14 * v,
      ];
    });
    for (const s of [-1, 1])
      patch(
        close ? 10 : 6,
        3,
        (u, v) => {
          const x = s * (33 + 3 * broad) * u,
            y = 49 - (11 + 6 * age) * u * u + v * (10.4 - 6 * u) + 2.75 * Math.sin(u * Math.PI);
          return [
            x,
            y,
            frontAt(x, y) + 3.6 + Math.sin(v * Math.PI) * 2.1,
            locks,
            0.75 + 0.22 * v + 0.075 * Math.sin(u * 20 + v),
          ];
        },
        false,
        s < 0,
      );
  }
  const data = new VertexData();
  data.positions = xyz;
  data.colors = colors;
  data.indices = indices;
  data.normals = new Float32Array(xyz.length);
  VertexData.ComputeNormals(xyz, indices, data.normals);
  return data;
}
