import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { type Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { angleDelta, clamp, ramp, type ShipVisualSpec } from '@aos/contracts';
import { Paint, paintedMesh } from './distressBoat';
import { armPivot, gripOffset, paintSurvivor, type Pose, reach, rungPitch, stations } from './distressFigure';

type Size = Pick<ShipVisualSpec, 'lengthM' | 'beamM'>;
export const boardingStation = (size: Size) => -size.lengthM * 0.09;
const ladderZ = (size: Size) => -size.lengthM * 0.08;
const ladderX = (size: Size) => size.beamM / 2 + 0.31;
const scaleY = (size: Size) => Math.max(0.6, size.lengthM / 30);
/** The sheer of `rushRails.ts`: it rises aft and, less, towards the bow. */
const railHeight = (size: Size, z: number) => {
  const s = (2 * z) / size.lengthM;
  return (3.18 + 1.96 * Math.max(0, -s) ** 1.4 + 0.89 * Math.max(0, s) ** 2) * scaleY(size);
};
const top = (size: Size) => railHeight(size, ladderZ(size)) + 0.08;
const sole = 0.14;

export function rescuePaint(scene: Scene) {
  const paint = new StandardMaterial('sun-faded oak and canvas', scene);
  paint.specularColor.setAll(0.052);
  paint.backFaceCulling = false;
  paint.twoSidedLighting = true;
  paint.emissiveColor.set(0.085, 0.077, 0.064);
  return paint;
}

// A single pilot ladder between the two aft fittings. Local +X is outboard.
// The top step bridges the tumblehome and two turns of line bind it to the rail.
function makeLadder(size: Size, paint: StandardMaterial) {
  const b = new Paint();
  const tie = size.beamM * 0.479 - ladderX(size);
  const count = Math.ceil(top(size) / rungPitch);
  for (const z of [-gripOffset, gripOffset]) {
    // Short grab posts and a return line keep both hands supported above the last tread.
    b.spar([0, -count * rungPitch - 0.12, z], [0, 0, z], 0.036, 0xffdf9a);
    b.spar([0, 0, z], [0, 1.09, z], 0.043, 0xba7135);
    b.spar([0, 1.02, z], [tie, 0.04, z], 0.03, 0xffdf9a);
    b.spar([0, 0.95, z], [0, 1.06, z], 0.054, 0xffdf9a);
    b.spar([0, 0.036, z], [tie, 0.036, z], 0.036, 0xffdf9a);
    for (const dz of [-0.038, 0.038]) b.spar([tie, -0.21, z + dz], [tie, 0.054, z + dz], 0.046, 0xf0bf73);
  }
  for (let i = 0; i <= count; i++) {
    const y = -i * rungPitch;
    b.board(i ? 0 : tie / 2, y - 0.04, 0, i ? 0.21 : 0.21 - tie, 0.08, 0.81, i % 2 ? 0xe9a457 : 0xffc674);
    for (const z of [-gripOffset, gripOffset]) {
      b.spar([0, y - 0.138, z], [0, y - 0.069, z], 0.054, 0x883b22, 0.07);
    }
  }
  return b.mesh('boarding ladder', paint);
}

/** Where the soles of a painted figure stand on the crowned deck. */
export function deckHeight(size: Size, x: number, z: number) {
  const crown = 0.12 * (1 - (x / (0.479 * size.beamM)) ** 2);
  return railHeight(size, z) + (crown - 0.47) * scaleY(size) - sole;
}
// Same crowned deck surface and final pose on the last step, at handoff and after a reload.
function deckPosition(size: Size, side: number, i: number, out: Vector3) {
  const z = boardingStation(size) + stations[i]!.z;
  const x = size.beamM / 2 - (i === 2 ? 1.1 : 0.88);
  return out.set(side * x, deckHeight(size, x, z), z);
}
const turns = [0.47, -0.54, 0.08];
const facing = (side: number, i: number) => -side * (Math.PI / 2 + turns[i]!);

type Topology = { indices: Uint16Array; colors: Float32Array };
function pack(part: Paint, base?: Topology, limbCoords = part.xyz.length, limbIndices = part.triangles.length) {
  const xyz = new Float32Array(part.xyz),
    normals = new Float32Array(xyz.length),
    indices = base?.indices ?? new Uint16Array(part.triangles),
    colors = base?.colors ?? new Float32Array(part.rgba);
  VertexData.ComputeNormals(part.xyz, indices, normals);
  return { xyz, normals, indices, colors, limbCoords, limbIndices };
}
type Part = ReturnType<typeof pack>;
type Figure = { body: Part; arm?: Part };

// Three stations × four poses. Only CPU arrays outlive a scene. Babylon always
// receives its own buffers, including those it can retain for context restoration.
const templates: Partial<Record<Pose, Figure>>[] = stations.map(() => ({}));
function template(i: number, pose: Pose): Figure {
  const cache = templates[i]!;
  const found = cache[pose];
  if (found) return found;
  // A reload aboard can request the standing pose first. Topology and paint
  // are identical across poses, whichever was generated first.
  const base = cache.waiting ?? cache.standing;
  const arm = i === 2 ? new Paint() : undefined;
  const body = paintSurvivor(i, pose, arm);
  return (cache[pose] = {
    body: pack(body, base?.body, body.limbCoords, body.limbIndices),
    arm: arm && pack(arm, base?.arm),
  });
}

// Spread first use over the approach, then the line throw. A camera jump or
// resumed transfer can still ask for any missing pose immediately.
let waiting = 0,
  boarding = 0;
export function prepareWaiting() {
  if (waiting < stations.length) template(waiting++, 'waiting');
}
const climb = ['standing', -1, 1] as const;

/** The voyage only needs one static draw after transfer, independent of the departing tender. */
export function createDeckGroup(ship: TransformNode, size: Size, side: number) {
  const figures = stations.map((_, i) => template(i, 'standing'));
  const count = figures.reduce((n, { body, arm }) => n + body.xyz.length + (arm?.xyz.length ?? 0), 0);
  const data = new VertexData();
  const xyz = (data.positions = new Float32Array(count));
  const normals = (data.normals = new Float32Array(count));
  const colors = (data.colors = new Float32Array((count / 3) * 4));
  const indices = (data.indices = new Uint16Array(
    figures.reduce((n, { body, arm }) => n + body.indices.length + (arm?.indices.length ?? 0), 0),
  ));
  const pos = new Vector3();
  let vertex = 0,
    index = 0;
  for (const [i, { body, arm }] of figures.entries()) {
    deckPosition(size, side, i, pos);
    const yaw = facing(side, i),
      c = Math.cos(yaw),
      s = Math.sin(yaw);
    // Reinsert the lookout's pivoted arm between the other limbs and the tunic.
    function append(part: Part, start = 0, end = part.xyz.length, first = 0, last = part.indices.length) {
      const offset = vertex - start / 3;
      colors.set(part.colors.subarray((start / 3) * 4, (end / 3) * 4), vertex * 4);
      for (let k = first; k < last; k++) indices[index++] = part.indices[k]! + offset;
      for (let j = start; j < end; j += 3) {
        const x = part.xyz[j]! + (part === arm ? armPivot[0] : 0),
          y = part.xyz[j + 1]! + (part === arm ? armPivot[1] : 0),
          z = part.xyz[j + 2]! + (part === arm ? armPivot[2] : 0);
        const k = vertex++ * 3;
        xyz[k] = pos.x + c * x + s * z;
        xyz[k + 1] = pos.y + y;
        xyz[k + 2] = pos.z + c * z - s * x;
        normals[k] = c * part.normals[j]! + s * part.normals[j + 2]!;
        normals[k + 1] = part.normals[j + 1]!;
        normals[k + 2] = c * part.normals[j + 2]! - s * part.normals[j]!;
      }
    }
    if (arm) {
      append(body, 0, body.limbCoords, 0, body.limbIndices);
      append(arm);
      append(body, body.limbCoords, undefined, body.limbIndices);
    } else append(body);
  }
  const paint = rescuePaint(ship.getScene());
  const mesh = paintedMesh('rescued passengers', paint, data);
  mesh.parent = ship;
  return {
    mesh,
    dispose() {
      mesh.dispose();
      paint.dispose();
    },
  };
}

function movingPart(name: string, paint: StandardMaterial, i: number, part: 'arm' | 'body') {
  const rest = template(i, 'waiting')[part]!;
  const data = new VertexData();
  const xyz = (data.positions = rest.xyz.slice()),
    normals = (data.normals = rest.normals.slice());
  data.indices = rest.indices.slice();
  data.colors = rest.colors.slice();
  const mesh = paintedMesh(name, paint, data, true);
  // All blends are convex. These local bounds enclose the four basis poses,
  // including the outstretched hands, without rescanning the mesh every step.
  if (part === 'arm') mesh.getBoundingInfo().reConstruct(new Vector3(-0.1, -0.75, -0.1), new Vector3(0.35, 0.45, 0.45));
  else mesh.getBoundingInfo().reConstruct(new Vector3(-0.55, 0.1, -0.2), new Vector3(0.55, 1.95, 0.55));
  const limbs = xyz.subarray(0, rest.limbCoords);
  const limbNormals = normals.subarray(0, rest.limbCoords);
  const limbIndices = rest.indices.subarray(0, rest.limbIndices);
  let lastRise = 0,
    lastGrip = 0,
    lastStride = 0;
  return {
    mesh,
    pose(rise: number, grip: number, stride: number) {
      if (!grip) stride = 0;
      if (rise === lastRise && grip === lastGrip && stride === lastStride) return;
      lastRise = rise;
      lastGrip = grip;
      lastStride = stride;
      const standing = rise ? template(i, 'standing')[part]! : rest;
      if (!grip && (rise === 0 || rise === 1)) {
        xyz.set(standing.xyz);
        normals.set(standing.normals);
      } else {
        const left = grip ? template(i, -1)[part]! : rest;
        const right = grip ? template(i, 1)[part]! : rest;
        const a = (1 - rise) * (1 - grip),
          b = rise * (1 - grip),
          c = (1 - stride) * grip,
          d = stride * grip;
        for (let j = 0; j < xyz.length; j++)
          xyz[j] = a * rest.xyz[j]! + b * standing.xyz[j]! + c * left.xyz[j]! + d * right.xyz[j]!;
        // Elbows and knees fold sharply. Recompute just the independent limb
        // sections and blend the gently turning head and tunic normals.
        VertexData.ComputeNormals(limbs, limbIndices, limbNormals);
        for (let j = limbs.length; j < normals.length; j++)
          normals[j] = a * rest.normals[j]! + b * standing.normals[j]! + c * left.normals[j]! + d * right.normals[j]!;
      }
      mesh.updateVerticesData(VertexBuffer.PositionKind, xyz);
      mesh.updateVerticesData(VertexBuffer.NormalKind, normals);
    },
  };
}

export function createPassengers(root: TransformNode, paint: StandardMaterial) {
  const people = stations.map((_, i) => {
    const person = movingPart('survivor ' + i, paint, i, 'body');
    person.mesh.parent = root;
    person.mesh.rotationQuaternion = Quaternion.Identity();
    return person;
  });
  const arm = movingPart('waving arm', paint, 2, 'arm');
  arm.mesh.position.set(...armPivot);
  arm.mesh.parent = people[2]!.mesh;
  let ladder: ReturnType<typeof makeLadder> | undefined;
  const landing = new Vector3(),
    aboard = new Quaternion(),
    facingIn = new Quaternion();
  return {
    update(
      close: boolean,
      size: Size,
      receiving: number,
      progress: number,
      shipToBoat: Matrix,
      towardShip: number,
      idle: number,
      still: boolean,
      ship: TransformNode,
    ) {
      if (close && progress > 0 && !still && boarding < stations.length * climb.length) {
        template(Math.floor(boarding / climb.length), climb[boarding % climb.length]!);
        boarding++;
      }
      const rigged = close && !still && progress > 0.48;
      if (rigged) {
        ladder ??= makeLadder(size, paint);
        ladder.parent = ship;
        ladder.position.set(receiving * ladderX(size), top(size), ladderZ(size));
        ladder.rotation.y = receiving > 0 ? 0 : Math.PI;
      }
      ladder?.setEnabled(rigged);
      const inward = (-receiving * Math.PI) / 2;
      const steps = Math.round((top(size) - 0.8) / rungPitch);
      if (close && progress > 0.515) Quaternion.FromRotationMatrixToRef(shipToBoat, aboard);
      for (let i = 0; i < people.length; i++) {
        const person = people[i]!,
          mesh = person.mesh,
          seat = stations[i]!;
        mesh.setEnabled(close);
        if (!close) continue;
        const start = 0.515 + i * 0.13;
        const step = still ? Number(progress >= start + 0.18) : clamp((progress - start) / 0.18, 0, 1);
        const rise = ramp(0, 0.3, step),
          mount = ramp(0.19, 0.34, step);
        const over = ramp(0.74, 0.93, step),
          settle = ramp(0.87, 1, step);
        const startFacing = i === 2 ? towardShip : seat.yaw;
        const rotation = mesh.rotationQuaternion!;
        Quaternion.RotationYawPitchRollToRef(startFacing + rise * angleDelta(startFacing, inward), 0, 0, rotation);
        mesh.position.set(
          seat.x * (1 - rise) - receiving * 1.04 * rise,
          0.65 * rise,
          seat.z + rise * (ladderZ(size) - boardingStation(size) - seat.z),
        );

        // Move up whole rungs. Each change of leading foot cancels the rise at the planted boot.
        const climbed = steps * clamp((step - 0.34) / 0.45, 0, 1);
        const n = Math.floor(climbed),
          phase = ramp(0, 1, climbed - n);
        const stride = n % 2 ? 1 - phase : phase;
        const grip = mount * (1 - ramp(0.66, 0.83, step));
        person.pose(rise, grip, stride);
        if (i === 2) {
          arm.pose(rise, grip, stride);
          const wave = still ? 1 - rise : 1 - ramp(0.09, 0.23, progress);
          arm.mesh.rotation.x = -2.72 * wave;
          arm.mesh.rotation.z = (0.38 + 0.48 * Math.sin(idle * 4.8)) * wave;
        }
        if (!mount) continue;
        deckPosition(size, receiving, i, landing);
        landing.x = receiving * (ladderX(size) + reach) * (1 - over) + landing.x * over;
        landing.z = ladderZ(size) * (1 - over) + landing.z * over;
        landing.y = (top(size) - sole - (steps - n - phase) * rungPitch) * (1 - settle) + landing.y * settle;
        Vector3.TransformCoordinatesToRef(landing, shipToBoat, landing);
        Vector3.LerpToRef(mesh.position, landing, mount, mesh.position);
        Quaternion.RotationYawPitchRollToRef(
          inward + settle * (facing(receiving, i) - inward),
          0.35 * Math.sin(Math.PI * over),
          0,
          facingIn,
        );
        aboard.multiplyToRef(facingIn, facingIn);
        Quaternion.SlerpToRef(rotation, facingIn, mount, rotation);
      }
    },
    dispose() {
      ladder?.dispose();
    },
  };
}
