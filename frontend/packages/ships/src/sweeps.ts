import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { clamp, type WaveSampler } from '@aos/contracts';
import type { DeckStation } from './crew';

/** Mirror the port rail stations across the crowned deck. The existing watch changes stations. */
export function sweepWatch(stations: readonly DeckStation[]) {
  const opposite = ['rail', 'watch', 'capstan'].flatMap((job) =>
    stations.filter((p) => p.job === job && (job !== 'rail' || p.x > 0)),
  );
  const seats = new Map<DeckStation, DeckStation>();
  for (const p of stations.filter((s) => s.job === 'rail' && s.x < 0)) {
    seats.set(p, { ...p, yaw: 180 });
    seats.set(opposite.shift()!, { ...p, x: -p.x, slopeX: -p.slopeX, yaw: 180 });
  }
  return seats;
}

/** One carved ash sweep, modelled along +X in ship metres. */
function sweepWood(mesh: Mesh, inboard: number, outboard: number) {
  const positions: number[] = [],
    indices: number[] = [],
    colors: number[] = [],
    normals: number[] = [];
  // Distance from the lock, half-width, thickness and wood shade. Leather protects the shaft at the lock.
  const rings = [
    [-inboard - 0.29, 0.054, 0.054, 1.15],
    [-inboard + 0.21, 0.06, 0.06, 1.12],
    [-0.16, 0.093, 0.093, 0.57],
    [0.19, 0.093, 0.093, 0.57],
    [0.2, 0.082, 0.082, 1],
    [0.65 * outboard, 0.073, 0.073, 1],
    [0.74 * outboard, 0.19, 0.055, 1.13],
    [0.95 * outboard, 0.25, 0.045, 1.15],
    [outboard, 0.21, 0.038, 0.93],
  ] as const;
  for (const [i, ring] of rings.entries()) {
    const [x, w, h, shade] = ring;
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4,
        k = i * 8 + j,
        next = i * 8 + ((j + 1) % 8);
      positions.push(x, w * Math.cos(a), h * Math.sin(a));
      const grain = shade * (j % 3 === 0 ? 0.9 : 1);
      colors.push(0.65 * grain, 0.4 * grain, 0.19 * grain, 1);
      if (i) indices.push(k - 8, k, next, k - 8, next, next - 8);
    }
  }
  const end = (rings.length - 1) * 8;
  for (let j = 1; j < 7; j++) indices.push(0, j, j + 1, end, end + j + 1, end + j);
  VertexData.ComputeNormals(positions, indices, normals);
  const wood = new VertexData();
  Object.assign(wood, { positions, indices, colors, normals });
  wood.applyToMesh(mesh);
}

export const strokePeriodSec = (calm: boolean): number => (2 * Math.PI) / (calm ? 1.25 : 2.65);

export function createSweeps(
  root: TransformNode,
  beam: number,
  watch: Map<DeckStation, DeckStation>,
  waves: WaveSampler,
) {
  const inboard = 0.17 * beam,
    outboard = 0.92 * beam + 0.85;
  const scene = root.getScene(),
    mesh = new Mesh('Working sweeps', scene);
  sweepWood(mesh, inboard, outboard);
  mesh.parent = root;
  mesh.isPickable = false;
  const material = new StandardMaterial('Oiled ash', scene);
  material.specularColor = new Color3(0.12, 0.085, 0.05);
  mesh.material = material;
  mesh.setEnabled(false);
  const matrices = new Float32Array(16 * watch.size);
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
  // Dynamic blade tips can extend well outside the bounds of the source mesh.
  mesh.alwaysSelectAsActiveMesh = true;
  const rotation = new Quaternion(),
    matrix = Matrix.Identity(),
    unit = Vector3.One();
  const lock = new Vector3(),
    tip = new Vector3(),
    worldTip = new Vector3();
  const grips = new Map([...watch].map(([p]) => [p, { reach: 0, lift: 0 }]));
  return {
    grips,
    update(on: boolean, time: number, calm: boolean) {
      mesh.setEnabled(on);
      if (!on) return;
      const world = root.computeWorldMatrix(true);
      const phase = 2 * Math.PI * (time / strokePeriodSec(calm));
      const swing = (calm ? 0.21 : 0.34) * Math.cos(phase);
      const dip = (calm ? 0.3 : 0.47) * Math.sin(phase);
      let i = 0;
      for (const [hand, seat] of watch) {
        const side = Math.sign(seat.x),
          dx = side * Math.cos(swing),
          dz = Math.sin(swing);
        lock.set(seat.x + side * inboard * 0.9, seat.y + 0.43, seat.z - 0.3);
        // Solve the vertical angle about the lock against the water under the moving blade.
        let tilt = -0.45;
        for (let iteration = 0; iteration < 3; iteration++) {
          const span = outboard * Math.cos(tilt);
          tip.set(lock.x + dx * span, lock.y + outboard * Math.sin(tilt), lock.z + dz * span);
          Vector3.TransformCoordinatesToRef(tip, world, worldTip);
          const water =
            waves.heightAt?.(worldTip.x, worldTip.z, time) ?? waves.sample(worldTip.x, worldTip.z, time).height;
          tilt = Math.asin(clamp(Math.sin(tilt) + (water - dip - worldTip.y) / outboard, -0.92, 0.25));
        }
        Quaternion.RotationYawPitchRollToRef(-Math.atan2(dz, dx), 0, tilt, rotation);
        Matrix.ComposeToRef(unit, rotation, lock, matrix);
        matrix.copyToArray(matrices, 16 * i++);
        const grip = grips.get(hand)!;
        grip.reach = dz * inboard * Math.cos(tilt);
        grip.lift = lock.y - inboard * Math.sin(tilt) - (seat.y + 1.05);
      }
      mesh.thinInstanceBufferUpdated('matrix');
    },
    dispose() {
      mesh.dispose();
      material.dispose();
    },
  };
}
