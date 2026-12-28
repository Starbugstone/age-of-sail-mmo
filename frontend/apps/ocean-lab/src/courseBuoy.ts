import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, smooth, type FrameContext, type Vec2, type WaveSampler } from '@aos/contracts';
import { createLampHalo } from '@aos/ships';
import { blank, IRON, OAK, PINE, shapeMesh, turned, weatheredWood, type Shape } from './turned';

/** Top of the staff above the water, before scaling. */
export const STAFF_M = 5.4;
const LAMP_M = 4.05;
const FLY_M = 2.5;
const HOIST_M = 1.15;
const COLUMNS = 10;
const ROWS = 4;
const RED = [0.62, 0.1, 0.06],
  CREAM = [0.86, 0.76, 0.56],
  BRASS = [0.72, 0.5, 0.2];

/** Like the ports it is drawn larger than life, and more so far away, or the waves would hide it. */
export function buoyScale(distanceM: number): number {
  return clamp(1.15 + 0.0034 * distanceM, 1.25, 4.6);
}

/** `turned` works along x. Stand the piece up. */
function upright(s: Shape): Shape {
  for (let i = 0; i < s.positions.length; i += 3) {
    const x = s.positions[i]!;
    s.positions[i] = -s.positions[i + 1]!;
    s.positions[i + 1] = x;
  }
  return s;
}

/** A fisherman's dan buoy: a hooped cask, ballasted, with a painted staff through it. */
function timber() {
  const s = blank();
  const bulge = (y: number) => 0.44 + 0.2 * (1 - ((y - 0.15) / 0.75) ** 2);
  const staves: [number, number, number][] = [[-0.6, 0.02, 0.5]];
  for (let i = 0; i <= 10; i++) {
    const y = -0.6 + 0.15 * i;
    // The sea keeps the lower staves dark and slick.
    staves.push([y, bulge(y), 0.5 + 0.55 * smooth((y + 0.2) / 0.5)]);
  }
  staves.push([0.9, 0.38, 0.8], [0.86, 0.02, 0.7]);
  turned(s, staves, 18, OAK);
  for (const y of [-0.38, -0.08, 0.38, 0.72])
    turned(
      s,
      [
        [y - 0.045, bulge(y) + 0.004, 1.2],
        [y - 0.045, bulge(y) + 0.03, 1.5],
        [y + 0.045, bulge(y) + 0.03, 1.8],
        [y + 0.045, bulge(y) + 0.004, 1.2],
      ],
      18,
      IRON,
    );
  // The staff, banded for the eye.
  const bands = [PINE, RED, CREAM, RED, CREAM];
  const foot = 0.86,
    step = (STAFF_M - foot) / bands.length;
  bands.forEach((paint, i) => {
    const y = foot + i * step;
    const thick = (at: number) => 0.1 - 0.011 * (at - foot);
    turned(
      s,
      [
        [y, thick(y), 1],
        [y + step, thick(y + step), 1],
      ],
      10,
      paint,
    );
  });
  // A gilt ball for the truck.
  turned(
    s,
    [0, 0.2, 0.5, 0.8, 1].map((t) => [STAFF_M - 0.02 + 0.3 * t, 0.16 * Math.sin(Math.PI * (0.06 + 0.88 * t)), 1.25]),
    12,
    BRASS,
  );
  // The lantern's cage hangs on the staff.
  for (const [y, r] of [
    [LAMP_M - 0.3, 0.2],
    [LAMP_M + 0.27, 0.22],
  ] as const)
    turned(
      s,
      [
        [y - 0.05, 0.05, 1],
        [y - 0.05, r, 1.2],
        [y + 0.05, r * 0.86, 1.2],
        [y + 0.05, 0.05, 1],
      ],
      12,
      BRASS,
    );
  return upright(s);
}

function glass() {
  const s = blank();
  turned(
    s,
    [
      [LAMP_M - 0.25, 0.13, 1],
      [LAMP_M, 0.165, 1],
      [LAMP_M + 0.22, 0.13, 1],
    ],
    12,
    [1, 1, 1],
  );
  return upright(s);
}

/** A swallow-tailed pennant: red with a gilt stripe. It is bent to the staff at x = 0 and flies along +x. */
function pennant() {
  const s = blank();
  for (let j = 0; j <= ROWS; j++)
    for (let i = 0; i <= COLUMNS; i++) {
      s.positions.push(0, 0, 0);
      const middle = Math.abs((2 * j) / ROWS - 1);
      s.colors.push(...(middle < 0.3 ? [0.95, 0.68, 0.25] : [0.7, 0.09, 0.055]), 1);
    }
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLUMNS; i++) {
      const a = j * (COLUMNS + 1) + i,
        b = a + COLUMNS + 1;
      s.indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  return s;
}

/** Every point of the cloth at `phase`. `blow` 0 hangs it down the staff, 1 stands it out straight. */
export function flyPennant(positions: Float32Array, phase: number, blow: number) {
  let o = 0;
  const droop = 0.9 * (1 - blow);
  for (let j = 0; j <= ROWS; j++) {
    const v = j / ROWS,
      tail = Math.abs(2 * v - 1);
    for (let i = 0; i <= COLUMNS; i++) {
      const u = i / COLUMNS;
      // The notch cuts the fly end into two tails.
      const x = u * FLY_M * (1 - 0.34 * u * (1 - tail));
      const ripple = u * (0.12 + 0.12 * blow) * Math.sin(5.2 * u - phase + 0.7 * v);
      positions[o++] = x * Math.cos(droop);
      positions[o++] =
        STAFF_M - 0.12 - v * HOIST_M * (1 - 0.3 * u) - 0.15 * u * HOIST_M - x * Math.sin(droop) + 0.35 * ripple;
      positions[o++] = 1.6 * ripple;
    }
  }
}

/** The mark itself: it floats where the captain put it, leans with the sea and carries a light after dark. */
export function createCourseBuoy(scene: Scene, sampler: WaveSampler) {
  const root = new TransformNode('waypoint buoy', scene);
  const wood = weatheredWood('waypoint buoy', scene);
  const cloth = new StandardMaterial('waypoint pennant', scene);
  cloth.specularColor = Color3.Black();
  cloth.backFaceCulling = false;
  cloth.twoSidedLighting = true;
  // Light comes through the bunting.
  cloth.emissiveColor = new Color3(0.13, 0.05, 0.03);
  const lamp = new StandardMaterial('waypoint lantern', scene);
  lamp.specularColor = new Color3(0.4, 0.4, 0.4);
  const flag = shapeMesh('waypoint pennant', scene, pennant(), cloth, true);
  const parts = [
    shapeMesh('waypoint buoy', scene, timber(), wood),
    shapeMesh('waypoint lantern', scene, glass(), lamp),
    flag,
  ];
  for (const mesh of parts) mesh.parent = root;
  // The cloth moves by its vertices, which its bounds do not follow.
  flag.alwaysSelectAsActiveMesh = true;
  const halo = createLampHalo(root, { lamps: [{ at: { x: 0, y: LAMP_M, z: 0 }, strength: 18 }] });
  const positions = new Float32Array(3 * (COLUMNS + 1) * (ROWS + 1)),
    normals = new Float32Array(positions.length),
    faces = flag.getIndices()!;
  let phase = 0,
    leanX = 0,
    leanZ = 0;
  root.setEnabled(false);
  return {
    /** Height of the truck in the scene, for the plate above it. */
    top: 0,
    hide() {
      root.setEnabled(false);
      halo.update(0);
    },
    update(ctx: FrameContext, at: Vec2, distanceM: number, strength: number) {
      // It ducks under as the ship runs over it.
      const size = buoyScale(distanceM) * strength * smooth((distanceM - 9) / 20);
      root.setEnabled(size > 0.02);
      const { height, normal } = sampler.sample(at.x, at.z, ctx.timeSec);
      this.top = height + (STAFF_M + 0.5) * size;
      if (size <= 0.02) return halo.update(0);
      root.position.set(at.x, height - 0.12 * size, at.z);
      root.scaling.setAll(size);
      // A ballasted staff follows half the slope, and late.
      const ease = ctx.reducedMotion ? 1 : 1 - Math.exp(-ctx.dtSec / 0.45);
      const follow = ctx.reducedMotion ? 0.15 : 0.6;
      leanX += (follow * Math.atan2(normal.z, normal.y) - leanX) * ease;
      leanZ += (-follow * Math.atan2(normal.x, normal.y) - leanZ) * ease;
      root.rotation.set(leanX, 0, leanZ);
      const wind = ctx.wind,
        speed = wind?.speedMs ?? 5;
      if (!ctx.reducedMotion) phase = (phase + ctx.dtSec * (2.5 + 0.75 * speed)) % (2 * Math.PI);
      flyPennant(positions, phase, clamp(0.25 + speed / 9, 0, 1));
      flag.rotation.y = (wind?.fromRad ?? 0) + Math.PI / 2;
      flag.updateVerticesData(VertexBuffer.PositionKind, positions);
      VertexData.ComputeNormals(positions, faces, normals);
      flag.updateVerticesData(VertexBuffer.NormalKind, normals);
      const lit = ctx.lampLevel ?? 0;
      lamp.emissiveColor.set(0.1 + 0.9 * lit, 0.08 + 0.52 * lit, 0.05 + 0.17 * lit);
      // The lantern lights its own staff and cloth.
      wood.emissiveColor.set(0.62 * lit, 0.36 * lit, 0.15 * lit);
      cloth.emissiveColor.set(0.13 + 0.55 * lit, 0.05 + 0.27 * lit, 0.03 + 0.1 * lit);
      halo.update(lit * strength);
    },
    dispose() {
      halo.dispose();
      for (const mesh of parts) mesh.dispose();
      for (const mat of [wood, cloth, lamp]) mat.dispose();
      root.dispose();
    },
  };
}
