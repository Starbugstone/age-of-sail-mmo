import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { scheduleHash, type FrameContext, type Vec2, type WaveSampler } from '@aos/contracts';

const CELL_M = 1500;
const WINDOW_SEC = 3 * 3600;
const SEEN_M = 650;
/** Drawn larger than life, like the ports: at its true size a cask is lost among the waves. */
const SCALE = 1.4;

export interface Flotsam extends Vec2 {
  readonly seed: number;
}

/** The nearest patch of wreckage, the same for every captain. It has no cargo and no effect on play. */
export function nearestWreckage(
  pos: Vec2,
  utcSec: number,
  signedDistance: (x: number, z: number) => number,
): Flotsam | null {
  const window = Math.floor(utcSec / WINDOW_SEC);
  const cx = Math.floor(pos.x / CELL_M),
    cz = Math.floor(pos.z / CELL_M);
  let best: Flotsam | null = null,
    near = SEEN_M;
  for (let z = cz - 1; z <= cz + 1; z++)
    for (let x = cx - 1; x <= cx + 1; x++) {
      const seed = scheduleHash(`wreckage/${window}/${x}/${z}`);
      if (seed % 100 >= 38) continue;
      const wx = (x + ((seed >>> 8) % 100) / 100) * CELL_M,
        wz = (z + ((seed >>> 16) % 100) / 100) * CELL_M;
      const range = Math.hypot(wx - pos.x, wz - pos.z);
      if (range >= near || signedDistance(wx, wz) > -150) continue;
      near = range;
      best = { x: wx, z: wz, seed };
    }
  return best;
}

type Shape = { positions: number[]; indices: number[]; colors: number[] };
const blank = (): Shape => ({ positions: [], indices: [], colors: [] });

/** A solid turned about the x axis from [x, radius, shade] rings. */
function turned(s: Shape, rings: readonly (readonly [number, number, number])[], sides: number, wood: number[]) {
  const from = s.positions.length / 3;
  for (const [x, r, shade] of rings)
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * 2 * Math.PI;
      const grain = shade * (0.86 + 0.14 * Math.sin(i * 7.3 + x * 0.7));
      s.positions.push(x, r * Math.cos(a), r * Math.sin(a));
      s.colors.push(wood[0]! * grain, wood[1]! * grain, wood[2]! * grain, 1);
    }
  for (let j = 0; j + 1 < rings.length; j++)
    for (let i = 0; i < sides; i++) {
      const a = from + j * (sides + 1) + i,
        b = a + sides + 1;
      s.indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
}

function board(s: Shape, at: Vec2, y: number, long: number, wide: number, yaw: number, wood: number[]) {
  const from = s.positions.length / 3,
    c = Math.cos(yaw),
    n = Math.sin(yaw);
  for (const h of [-0.035, 0.035])
    for (const [u, v] of [
      [-1, -1],
      [1, -0.8],
      [0.93, 1],
      [-0.96, 0.9],
    ] as const) {
      const px = (u * long) / 2,
        pz = (v * wide) / 2,
        lit = h > 0 ? 1 : 0.55;
      s.positions.push(at.x + px * c - pz * n, y + h, at.z + px * n + pz * c);
      s.colors.push(wood[0]! * lit, wood[1]! * lit, wood[2]! * lit, 1);
    }
  const f = from;
  s.indices.push(f + 4, f + 6, f + 5, f + 4, f + 7, f + 6, f, f + 1, f + 2, f, f + 2, f + 3);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    s.indices.push(f + i, f + 4 + i, f + 4 + j, f + i, f + 4 + j, f + j);
  }
}

const OAK = [0.38, 0.26, 0.16],
  PINE = [0.6, 0.47, 0.31],
  IRON = [0.09, 0.085, 0.08];

/** A broken yard with a rag of its sail still bent to it. */
function spar() {
  const s = blank();
  turned(
    s,
    [
      [-4.6, 0.02, 0.8],
      [-4.55, 0.1, 1],
      [-1.4, 0.155, 1],
      [0.6, 0.17, 1.05],
      [3.1, 0.15, 1],
      [3.5, 0.11, 1.5],
      [3.75, 0.02, 1.7],
    ],
    9,
    PINE,
  );
  for (const x of [-2.2, 0.2, 1.9])
    turned(
      s,
      [
        [x - 0.06, 0.15, 1],
        [x - 0.06, 0.19, 1],
        [x + 0.06, 0.19, 1],
        [x + 0.06, 0.15, 1],
      ],
      9,
      IRON,
    );
  const from = s.positions.length / 3,
    columns = 10,
    rows = 5;
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) {
      const u = i / columns,
        v = j / rows;
      const torn = 0.55 + 0.45 * Math.sin(u * 9.1) * Math.sin(u * 23.7 + 1);
      s.positions.push(
        -3.6 + 4.6 * u + 0.25 * v * Math.sin(u * 8),
        0.13 - 0.24 * Math.min(1, v * 2.5),
        0.1 + v * 2.7 * torn,
      );
      const wet = 1 - 0.42 * v - 0.12 * Math.sin(u * 17);
      s.colors.push(0.62 * wet, 0.57 * wet, 0.46 * wet, 1);
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const a = from + j * (columns + 1) + i,
        b = a + columns + 1;
      s.indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  return s;
}

function cask() {
  const s = blank();
  const rings: [number, number, number][] = [
    [-0.48, 0.02, 0.6],
    [-0.48, 0.27, 0.75],
  ];
  for (let i = 0; i <= 8; i++) {
    const x = -0.5 + i / 8;
    rings.push([x, 0.29 + 0.085 * (1 - (2 * x) ** 2), 1]);
  }
  rings.push([0.48, 0.27, 0.75], [0.48, 0.02, 0.6]);
  turned(s, rings, 14, OAK);
  for (const x of [-0.4, -0.2, 0.2, 0.4]) {
    const r = 0.3 + 0.085 * (1 - (2 * x) ** 2);
    turned(
      s,
      [
        [x - 0.025, r, 1.6],
        [x + 0.025, r, 1.6],
      ],
      14,
      IRON,
    );
  }
  return s;
}

/** Deck planks still held by a beam. */
function planking() {
  const s = blank();
  for (let i = 0; i < 5; i++)
    board(
      s,
      { x: 0.35 * Math.sin(i * 2.7), z: (i - 2) * 0.31 },
      0.03,
      2.5 + 0.8 * Math.sin(i * 4.1 + 1),
      0.27,
      0.03 * Math.sin(i * 9),
      i % 2 ? OAK : PINE,
    );
  board(s, { x: -0.5, z: 0.05 }, 0.11, 1.75, 0.16, 1.52, OAK);
  board(s, { x: 0.75, z: -0.05 }, 0.11, 1.6, 0.16, 1.62, OAK);
  return s;
}

const up = Vector3.Up();
export function createWreckage(scene: Scene, sampler: WaveSampler, signedDistance: (x: number, z: number) => number) {
  const mat = new StandardMaterial('wreckage', scene);
  mat.specularColor = new Color3(0.16, 0.16, 0.15);
  mat.specularPower = 42;
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  // Where each piece lies in the patch, how deep it floats and how readily it follows the slope of the sea.
  const pieces = [
    { shape: spar(), x: 0, z: 0, sink: 0.05, spin: 0.004 },
    { shape: cask(), x: 5.2, z: 3.4, sink: 0.1, spin: 0.03 },
    { shape: cask(), x: -4.4, z: 5.1, sink: 0.14, spin: -0.02 },
    { shape: planking(), x: 2.4, z: -5.6, sink: 0, spin: 0.007 },
  ].map(({ shape, ...rest }, i) => {
    const mesh = new Mesh('wreckage ' + i, scene);
    const data = new VertexData();
    data.positions = shape.positions;
    data.indices = shape.indices;
    data.colors = shape.colors;
    data.normals = [];
    VertexData.ComputeNormals(data.positions, data.indices, data.normals);
    data.applyToMesh(mesh);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.rotationQuaternion = Quaternion.Identity();
    mesh.scaling.setAll(SCALE);
    mesh.setEnabled(false);
    return { mesh, ...rest };
  });
  const lean = new Quaternion(),
    yaw = new Quaternion(),
    normal = new Vector3(),
    axis = new Vector3();
  let found: Flotsam | null = null,
    looked = -Infinity,
    turn = 0;
  return {
    get found() {
      return found;
    },
    update(ctx: FrameContext, pos: Vec2, origin: Vec2, utcSec: number) {
      if (Math.abs(ctx.timeSec - looked) > 5) {
        looked = ctx.timeSec;
        found = nearestWreckage(pos, utcSec, signedDistance);
        for (const { mesh } of pieces) mesh.setEnabled(!!found);
      }
      if (!found) return;
      const cx = found.x - origin.x,
        cz = found.z - origin.z;
      const close = Math.hypot(found.x - pos.x, found.z - pos.z) < 260;
      // Far off, one piece a frame is enough: nobody can see it miss a wave.
      turn = (turn + 1) % pieces.length;
      for (let i = 0; i < pieces.length; i++) {
        if (!close && i !== turn) continue;
        const { mesh, x, z, sink, spin } = pieces[i]!;
        const around = (found.seed % 628) / 100;
        const px = cx + x * Math.cos(around) - z * Math.sin(around),
          pz = cz + x * Math.sin(around) + z * Math.cos(around);
        const surface = sampler.sample(px, pz, ctx.timeSec);
        mesh.position.set(px, surface.height - sink * SCALE, pz);
        normal.set(surface.normal.x, surface.normal.y, surface.normal.z);
        Vector3.CrossToRef(up, normal, axis);
        const sine = axis.length();
        if (sine > 1e-4) Quaternion.RotationAxisToRef(axis.scaleInPlace(1 / sine), Math.asin(Math.min(1, sine)), lean);
        else lean.set(0, 0, 0, 1);
        Quaternion.RotationAxisToRef(up, around + i * 1.9 + spin * ctx.timeSec, yaw);
        lean.multiplyToRef(yaw, mesh.rotationQuaternion!);
      }
    },
    dispose() {
      for (const { mesh } of pieces) mesh.dispose();
      mat.dispose();
    },
  };
}
