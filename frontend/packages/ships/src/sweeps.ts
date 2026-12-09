import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { SolidParticleSystem } from '@babylonjs/core/Particles/solidParticleSystem';
import voyage from '@shared/data/sailing/voyage.json';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { clamp, type ShipRowing, type WaveSampler } from '@aos/contracts';
import type { DeckStation } from './crew';

/** Mirror the port rail stations across the crowned deck. The existing watch changes stations. */
export function sweepWatch(stations: readonly DeckStation[]) {
  const opposite = ['rail', 'watch', 'capstan'].flatMap((job) =>
    stations.filter((p) => p.job === job && (job !== 'rail' || p.x > 0)),
  );
  const seats = new Map<DeckStation, DeckStation>();
  for (const p of stations.filter((s) => s.job === 'rail' && s.x < 0)) {
    seats.set(p, { ...p, yaw: 180 });
    opposite.sort((a, b) => Math.abs(a.z - p.z) - Math.abs(b.z - p.z));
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

function ease(from: number, to: number, value: number): number {
  const x = clamp((value - from) / (to - from), 0, 1);
  return x * x * (3 - 2 * x);
}

export interface SweepGrip {
  attendance: number;
  x: number;
  z: number;
  reach: number;
  lift: number;
}

export function createSweeps(
  root: TransformNode,
  beam: number,
  watch: Map<DeckStation, DeckStation>,
  waves: WaveSampler,
) {
  const inboard = 0.17 * beam,
    outboard = 0.92 * beam + 0.85;
  const scene = root.getScene();
  // Wood, chocks and beads of water share one opaque vertex-coloured draw.
  const batch = new SolidParticleSystem('Working sweeps', scene);
  const wood = new Mesh('sweep pattern', scene);
  sweepWood(wood, inboard, outboard);
  batch.addShape(wood, watch.size);
  wood.dispose();
  const chock = CreateBox('sweep chock pattern', { width: 0.33, height: 0.65, depth: 0.18 }, scene);
  batch.addShape(chock, 2 * watch.size);
  chock.dispose();
  const bead = CreateSphere('blade drip pattern', { diameter: 0.095, segments: 2 }, scene);
  batch.addShape(bead, 2 * watch.size);
  bead.dispose();
  const mesh = batch.buildMesh();
  mesh.parent = root;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  const material = new StandardMaterial('Oiled ash', scene);
  material.specularColor = new Color3(0.12, 0.085, 0.05);
  mesh.material = material;
  const worldTip = new Vector3(),
    tip = new Vector3();
  const grips = new Map<DeckStation, SweepGrip>();
  const stations = [...watch].map(([hand, seat], i) => {
    const side = Math.sign(seat.x),
      aftRack = seat.z < 0;
    const rackX = side * beam * (aftRack ? 0.39 : 0.32);
    const lockZ = seat.z - 0.3;
    const rackZ = lockZ - (aftRack ? 0 : 0.24 * beam);
    const rackY = seat.y + 0.42;
    const rackTilt = aftRack ? -0.066 : 0.055;
    const sweep = batch.particles[i]!;
    sweep.color = null; // Preserve the carved wood and leather vertex colours.
    sweep.rotationQuaternion = Quaternion.Identity();
    for (let j = 0; j < 2; j++) {
      const block = batch.particles[watch.size + 2 * i + j]!;
      const along = outboard * (j ? 0.68 : 0.02);
      block.position.set(rackX, rackY + along * Math.sin(rackTilt) - 0.4, rackZ + along * Math.cos(rackTilt));
      block.color = new Color4(0.32, 0.19, 0.09, 1);
    }
    const drops = batch.particles.slice(3 * watch.size + 2 * i, 3 * watch.size + 2 * i + 2);
    for (const drop of drops) {
      drop.color = new Color4(0.66, 0.83, 0.88, 1);
      drop.scaling.set(0.67, 1.5, 0.67);
    }
    const grip = { attendance: 0, x: seat.x, z: seat.z, reach: 0, lift: 0 };
    grips.set(hand, grip);
    return {
      seat,
      side,
      lockZ,
      rackX,
      rackY,
      rackZ,
      rackTilt,
      sweep,
      drops,
      grip,
      wet: false,
      delay: (i * 0.037) % 0.13,
    };
  });
  const feather = new Quaternion();
  let parked = false;
  let previousDeployment = 0;
  let firstCatchTime = -Infinity;
  return {
    grips,
    update(rowing: ShipRowing, time: number, calm: boolean, visible = true) {
      mesh.setEnabled(visible);
      if (!visible || (parked && rowing.deployment === 0)) return;
      parked = rowing.deployment === 0;
      if (previousDeployment <= voyage.firstSweepCatch && rowing.deployment > voyage.firstSweepCatch) {
        // A single jump to fully out can be a loaded or frame-stepped, already settled watch.
        firstCatchTime = rowing.deployment === 1 ? -Infinity : time;
      }
      previousDeployment = rowing.deployment;
      const ragged = 1 - ease(0, 2 * strokePeriodSec(calm), time - firstCatchTime);
      const world = root.computeWorldMatrix(true);
      const beat = 2 * Math.PI * (time / strokePeriodSec(calm));
      for (const station of stations) {
        const { seat, side, lockZ, rackX, rackY, rackZ, rackTilt, sweep, drops, grip, delay } = station;
        const p = clamp((rowing.deployment - delay) / (1 - delay), 0, 1);
        // In calm mode the long change of bearing occupies more of the available time.
        const lift = calm ? ease(0.08, 0.39, p) : ease(0.15, 0.32, p);
        const turn = ease(calm ? 0.18 : 0.29, calm ? 0.69 : 0.58, p);
        const slide = ease(0.35, 0.67, p);
        const lower = ease(calm ? 0.5 : 0.54, voyage.firstSweepCatch, p);
        const stroke = ease(voyage.firstSweepCatch, 1, p);
        const phase = beat + ragged * (calm ? 9 : 23) * delay;
        const swing = (calm ? 0.21 : 0.34) * Math.cos(phase) * stroke;
        const angle = (Math.PI / 2) * (1 - turn) + swing * turn;
        const dx = side * Math.cos(angle),
          dz = Math.sin(angle);
        const lock = sweep.position;
        lock.set(
          rackX + (seat.x + side * inboard * 0.95 - rackX) * slide,
          rackY + 0.65 * lift - 0.48 * lower,
          rackZ + (lockZ - rackZ) * slide,
        );
        let tilt = rackTilt * (1 - lift) + 0.04 * lift;
        if (lower > 0) {
          const dip = (calm ? 0.3 : 0.47) * Math.sin(phase) * stroke;
          let wetTilt = -0.45;
          for (let n = 0; n < 3; n++) {
            const span = outboard * Math.cos(wetTilt);
            tip.set(lock.x + dx * span, lock.y + outboard * Math.sin(wetTilt), lock.z + dz * span);
            Vector3.TransformCoordinatesToRef(tip, world, worldTip);
            const water =
              waves.heightAt?.(worldTip.x, worldTip.z, time) ?? waves.sample(worldTip.x, worldTip.z, time).height;
            wetTilt = Math.asin(clamp(Math.sin(wetTilt) + (water - dip - worldTip.y) / outboard, -0.92, 0.25));
          }
          tilt += (wetTilt - tilt) * lower;
        }
        const rotation = sweep.rotationQuaternion!;
        Quaternion.RotationYawPitchRollToRef(-Math.atan2(dz, dx), 0, tilt, rotation);
        Quaternion.RotationAxisToRef(Vector3.RightReadOnly, (Math.PI / 2) * (1 - lower), feather);
        rotation.multiplyInPlace(feather);
        grip.attendance = ease(0, 0.31, p);
        grip.x = lock.x - dx * inboard * Math.cos(tilt);
        grip.z = lock.z - dz * inboard * Math.cos(tilt) * (1 - stroke) + 0.3;
        grip.reach = dz * inboard * Math.cos(tilt) * stroke;
        grip.lift = grip.attendance * (lock.y - inboard * Math.sin(tilt) - (seat.y + 1.05));
        if (lower === 1) station.wet = true;
        if (lower === 0) station.wet = false;
        for (const [j, drop] of drops.entries()) {
          drop.isVisible =
            station.wet && rowing.phase === 'shipping' && lower > 0.05 && lower < 0.99 && (!calm || j === 0);
          if (!drop.isVisible) continue;
          const fall = (1 - lower + 0.45 * j) % 1;
          const along = outboard * (0.96 - 0.12 * j);
          drop.position.set(
            lock.x + dx * along * Math.cos(tilt),
            lock.y + along * Math.sin(tilt) - 0.12 - 1.1 * fall * fall,
            lock.z + dz * along * Math.cos(tilt),
          );
        }
      }
      batch.setParticles();
    },
    dispose() {
      batch.dispose();
      material.dispose();
    },
  };
}
