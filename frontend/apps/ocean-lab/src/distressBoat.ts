import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TAU } from '@aos/contracts';

export type Point = [number, number, number];
type Ring = [height: number, radiusX: number, radiusZ: number, colour: number];
const dark = 0x482b22,
  honey = 0xd59851,
  ivory = 0xffe6aa,
  blue = 0x205261,
  iron = 0x322c2a;

/** One indexed vertex-colour batch per independently moving part. Metres, bow along +Z. */
export class Paint {
  readonly xyz: number[] = [];
  readonly rgba: number[] = [];
  readonly triangles: number[] = [];

  vertex([x, y, z]: Point, colour: number, value = 1, alpha = 1) {
    this.xyz.push(x, y, z);
    this.rgba.push(
      (((colour >> 16) & 255) * value) / 255,
      (((colour >> 8) & 255) * value) / 255,
      ((colour & 255) * value) / 255,
      alpha,
    );
    return this.xyz.length / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number) {
    this.triangles.push(a, b, c, a, c, d);
  }

  board(x: number, y: number, z: number, width: number, height: number, length: number, colour: number) {
    const corners: Point[] = [];
    for (const sign of [-1, 1]) {
      for (const [i, j] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        corners.push([x + (i * width) / 2, y + (sign * height) / 2, z + (j * length) / 2]);
      }
    }
    const panel = (a: number, b: number, c: number, d: number, value: number) => {
      const first = this.vertex(corners[a]!, colour, value);
      for (const k of [b, c, d]) this.vertex(corners[k]!, colour, value);
      this.quad(first, first + 1, first + 2, first + 3);
    };
    panel(4, 5, 6, 7, 1);
    panel(3, 2, 1, 0, 0.6);
    for (let i = 0; i < 4; i++) panel(i, (i + 1) % 4, ((i + 1) % 4) + 4, i + 4, 0.82);
  }

  // Join successive cross sections and cap each end with a triangle fan.
  join(start: number, rows: number, n: number) {
    const end = start + (rows - 1) * n;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      for (let k = start; k < end; k += n) this.quad(k + i, k + j, k + j + n, k + i + n);
      if (i > 0 && j !== 0) this.triangles.push(start, start + j, start + i, end, end + i, end + j);
    }
  }

  turn(x: number, z: number, rings: Ring[], n = 9) {
    const start = this.xyz.length / 3;
    for (const [y, rx, rz, colour] of rings) {
      for (let i = 0; i < n; i++) {
        const a = (i * TAU) / n;
        this.vertex([x + rx * Math.cos(a), y, z + rz * Math.sin(a)], colour, 0.96 + 0.04 * Math.sin(a * 3));
      }
    }
    this.join(start, rings.length, n);
  }

  spar(from: Point, to: Point, r: number, colour: number, tip = r, n = 6) {
    const axis = Vector3.FromArray(to).subtract(Vector3.FromArray(from)).normalize();
    // Use the same reference for arms and legs as they bend in the YZ plane.
    const u = Vector3.Cross(axis, Math.abs(axis.x) < 0.9 ? Vector3.Right() : Vector3.Up()).normalize();
    const v = Vector3.Cross(u, axis);
    const start = this.xyz.length / 3;
    for (const p of [from, to]) {
      const radius = p === from ? r : tip;
      for (let i = 0; i < n; i++) {
        const a = radius * Math.cos((i * TAU) / n),
          b = radius * Math.sin((i * TAU) / n);
        this.vertex(
          [p[0] + u.x * a + v.x * b, p[1] + u.y * a + v.y * b, p[2] + u.z * a + v.z * b],
          colour,
          p === from ? 0.84 : 1,
        );
      }
    }
    this.join(start, 2, n);
  }

  mesh(name: string, material: StandardMaterial, dynamic = false) {
    const data = new VertexData();
    data.positions = this.xyz;
    data.indices = this.triangles;
    data.colors = this.rgba;
    data.normals = new Float32Array(this.xyz.length);
    VertexData.ComputeNormals(this.xyz, this.triangles, data.normals);
    return paintedMesh(name, material, data, dynamic);
  }
}

export function paintedMesh(name: string, material: StandardMaterial, data: VertexData, dynamic = false) {
  const mesh = new Mesh(name, material.getScene());
  mesh.isPickable = false;
  mesh.material = material;
  data.applyToMesh(mesh, dynamic);
  return mesh;
}

export const staffZ = -2.35;
export const lantern: Point = [0, 2.1, staffZ + 0.39];

// From keel to gunwale. The little outboard lips catch the light along the clinker seams.
const planks: [height: number, width: number, colour: number][] = [
  [-0.46, 0.05, 0x382923],
  [-0.22, 0.7, 0x492c21],
  [-0.04, 0.84, 0x71412b],
  [0.09, 0.93, 0x8e4727],
  [0.12, 0.96, 0x4d3025],
  [0.24, 0.98, 0xb66b36],
  [0.27, 1, 0x5e3424],
  [0.39, 1.03, 0xc17b42],
  [0.415, 1.05, 0x6a3921],
  [0.53, 1.07, 0xd18c52],
  [0.55, 1.1, dark],
  [0.59, 1.1, ivory],
  [0.71, 1.11, blue],
  [0.735, 1.14, dark],
  [0.79, 1.14, honey],
  [0.79, 1.02, ivory],
];
function breadth(t: number) {
  return 1 - (t < 0 ? 0.54 : 0.97) * t * t;
}
function station(t: number, side: number, y: number, r: number): Point {
  const peak = t * t * (0.2 + 0.075 * t);
  return [side * breadth(t) * r, y + peak, (3.13 + 0.31 * y) * t + 0.09 * t * t];
}

export function paintBoat(distant: boolean) {
  const b = new Paint();
  const segments = distant ? 10 : 24;
  const profile = distant ? [planks[0]!, planks[4]!, planks[9]!, planks[12]!, planks[15]!] : planks;
  for (const side of [-1, 1]) {
    for (let row = 1; row < profile.length; row++) {
      const [y0, r0] = profile[row - 1]!,
        [y1, r1, colour] = profile[row]!;
      for (let i = 0; i <= segments; i++) {
        const t = (i * 2) / segments - 1;
        const tint = 0.93 + 0.07 * Math.sin(i * 1.57 + row * 2);
        const k = b.vertex(station(t, side, y0, r0), colour, tint * 0.79);
        b.vertex(station(t, side, y1, r1), colour, tint);
        if (i) b.quad(k - 2, k, k + 1, k - 1);
      }
      // Close the raked transom and the narrow stem.
      if (y0 === y1) continue;
      const k = b.vertex(station(side, -1, y0, r0), colour, 0.74);
      b.vertex(station(side, 1, y0, r0), colour, 0.74);
      b.vertex(station(side, 1, y1, r1), colour, 0.9);
      b.vertex(station(side, -1, y1, r1), colour, 0.9);
      b.quad(k, k + 1, k + 2, k + 3);
    }
  }
  b.spar([0, -0.36, 3.07], [0, 1.23, 3.56], 0.105, dark, 0.086);
  b.spar([0, 0.34, staffZ], [0, 4.62, staffZ], 0.079, 0x72472c, 0.044);
  if (distant) {
    b.board(0, 0.27, 0, 1.52, 0.1, 3.9, dark);
    return b;
  }

  // Floorboards, bent frames and five thwarts. Keep the centre clear for the lookout.
  for (let i = -4; i <= 4; i++)
    b.board(i * 0.158, 0.125, 0, 0.15, 0.05, 5.55 - 0.176 * i * i, i % 2 ? 0x8c5333 : 0x78442a);
  for (const side of [-1, 1]) {
    for (let i = -5; i <= 5; i++) {
      const t = i / 6;
      b.spar(station(t, side, 0.09, 0.87), station(t, side, 0.74, 1.055), 0.047, dark);
    }
    for (const z of [-1.23, 0.85]) {
      const x = side * breadth(z / 3.35);
      b.spar([1.08 * x, 0.77, z], [1.08 * x, 0.96, z], 0.04, iron);
    }
    // Shipped sweeps with leather collars and a stripe across each painted blade.
    const x = side * 0.59;
    b.spar([x, 0.67, -1.98], [x, 0.67, 1.36], 0.044, honey, 0.06);
    b.spar([x, 0.67, -1.14], [x, 0.67, -0.85], 0.055, dark);
    b.board(x, 0.67, 1.66, 0.187, 0.062, 0.78, blue);
    b.board(x, 0.67, 1.88, 0.19, 0.068, 0.086, ivory);
  }
  for (const z of [-2.4, -1.23, -0.28, 0.85, 2.06]) {
    const half = breadth(z / 3.3) * 1.06;
    b.board(0, 0.56, z, half * 2, 0.095, 0.34, 0xbc804b);
    b.board(0, 0.61, z - 0.09, half * 1.97, 0.008, 0.027, honey);
    for (const side of [-1, 1]) b.board(side * half * 0.89, 0.611, z, 0.039, 0.01, 0.044, iron);
  }
  for (const y of [0.68, 0.75, 0.82, 3.22, 4.48, 4.56]) b.spar([0, y, staffZ], [0, y + 0.048, staffZ], 0.092, ivory);
  b.spar([0, 0.91, staffZ], [0, 4.52, staffZ + 0.15], 0.015, 0xc09c6c);
  b.spar([0, 2.41, staffZ], [0, 2.41, lantern[2]], 0.043, iron);
  b.spar([0, 2.22, lantern[2]], [0, 2.41, lantern[2]], 0.02, iron);
  b.turn(0, lantern[2], [
    [1.88, 0.12, 0.12, iron],
    [1.96, 0.18, 0.18, honey],
    [1.97, 0.15, 0.15, iron],
  ]);
  b.turn(0, lantern[2], [
    [2.24, 0.2, 0.2, iron],
    [2.28, 0.18, 0.18, honey],
    [2.37, 0.049, 0.049, iron],
  ]);
  return b;
}

export function paintWreckage(i: number) {
  const b = new Paint();
  if (i === 0) {
    b.turn(
      0,
      0,
      [
        [-0.44, 0.28, 0.28, dark],
        [-0.09, 0.346, 0.346, 0x995831],
        [0.42, 0.285, 0.285, honey],
      ],
      12,
    );
    for (const y of [0.09, 0.33])
      b.turn(
        0,
        0,
        [
          [y, 0.37 - 0.13 * y, 0.37 - 0.13 * y, iron],
          [y + 0.057, 0.36 - 0.13 * y, 0.36 - 0.13 * y, iron],
        ],
        12,
      );
    b.board(0, 0.427, 0, 0.49, 0.022, 0.071, dark);
  } else {
    b.board(0, 0, 0, 0.28, 0.16, 1.87, honey);
    b.board(-0.174, 0.03, 0.19, 0.19, 0.13, 1.23, i === 1 ? blue : dark);
    b.board(-0.084, 0.13, -0.22, 0.63, 0.09, 0.14, dark);
  }
  return b;
}
