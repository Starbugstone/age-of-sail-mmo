import { Bone } from '@babylonjs/core/Bones/bone';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateDiscVertexData } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateCylinderVertexData } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphereVertexData } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec2 } from '@aos/contracts';
import { merchants } from './paths';

const boots = '#482e29',
  brass = '#eeb668',
  linen = '#f6eccf';
const vendors = [
  { coat: '#963f2a', sash: '#ffce69', hair: '#462627', skin: '#bd7855', hat: true, scale: 0.94 },
  { coat: '#305553', sash: '#df7349', hair: '#b7aa8e', skin: '#9f613d', hat: false, scale: 1.04 },
  { coat: '#713347', sash: '#eba766', hair: '#683723', skin: '#d18e69', hat: false, scale: 0.97 },
  { coat: '#9b6838', sash: '#2c494b', hair: '#422229', skin: '#935238', hat: true, scale: 1 },
];

/** One skinned mesh per shopkeeper, assembled in bind pose and coloured per vertex. */
function shopkeeper(scene: Scene, wool: StandardMaterial, vendor: (typeof vendors)[number]) {
  const { coat, sash, hair, skin, hat } = vendor;
  const rig = new Skeleton('Merchant', 'Merchant', scene);
  const pelvis = new Bone('Hips', rig);
  const chest = new Bone('Spine', rig, pelvis, Matrix.Translation(0, 1.02, 0));
  const head = new Bone('Head', rig, chest, Matrix.Translation(0, 0.455, 0));
  const arms = [-1, 1].map(
    (s) => new Bone(s < 0 ? 'Left arm' : 'Right arm', rig, chest, Matrix.Translation(s * 0.215, 0.324, 0)),
  );
  const legs = [-1, 1].map(
    (s) => new Bone(s < 0 ? 'Left leg' : 'Right leg', rig, pelvis, Matrix.Translation(s * 0.104, 0.89, 0)),
  );
  const parts: VertexData[] = [];
  let joint = pelvis;
  function add(shape: VertexData, color: string, x: number, y: number, z: number) {
    const tint = Color3.FromHexString(color);
    const colors: number[] = [],
      indices: number[] = [],
      weights: number[] = [];
    for (let i = 0; i < shape.positions!.length; i += 3) {
      const wash = 0.93 + 0.07 * Math.sin(13 * i);
      colors.push(tint.r * wash, tint.g * wash, tint.b * wash, 1);
      indices.push(joint.getIndex(), 0, 0, 0);
      weights.push(1, 0, 0, 0);
    }
    shape.colors = colors;
    shape.matricesIndices = indices;
    shape.matricesWeights = weights;
    parts.push(shape.transform(Matrix.Translation(x, y, z)));
  }
  function tube(color: string, x: number, y: number, z: number, h: number, bottom: number, top = bottom, depth = 1) {
    const shape = CreateCylinderVertexData({ height: h, diameterTop: top, diameterBottom: bottom, tessellation: 20 });
    if (depth !== 1) shape.transform(Matrix.Scaling(1, 1, depth));
    add(shape, color, x, y, z);
  }
  function oval(color: string, x: number, y: number, z: number, w: number, h: number, d: number) {
    add(CreateSphereVertexData({ segments: 6, diameterX: w, diameterY: h, diameterZ: d }), color, x, y, z);
  }
  for (const s of [-1, 1]) {
    joint = legs[s < 0 ? 0 : 1]!;
    const x = s * 0.104;
    tube('#674432', x, 0.684, 0, 0.48, 0.144, 0.202);
    tube(boots, x, 0.302, 0, 0.41, 0.133, 0.171);
    tube('#704433', x, 0.487, 0, 0.075, 0.186, 0.197);
    oval(boots, x, 0.096, 0.045, 0.16, 0.15, 0.288);
    oval('#322322', x, 0.054, 0.052, 0.172, 0.05, 0.303);
  }
  joint = pelvis;
  tube(coat, 0, 0.89, 0, 0.32, 0.51, 0.372, 0.8);
  tube(sash, 0, 0.752, 0, 0.018, 0.508, 0.504, 0.8);
  joint = chest;
  tube(coat, 0, 1.187, 0, 0.345, 0.37, 0.445, 0.8);
  oval(coat, 0, 1.338, 0, 0.495, 0.212, 0.34);
  tube(sash, 0, 1.036, 0, 0.105, 0.429, 0.409, 0.82);
  tube(boots, 0, 1.013, 0, 0.043, 0.439, 0.431, 0.82);
  oval(brass, 0, 1.012, 0.178, 0.087, 0.058, 0.023);
  oval(linen, 0, 1.315, 0.155, 0.097, 0.205, 0.061);
  for (const y of [1.124, 1.19, 1.256, 1.322]) {
    for (const s of [-1, 1]) oval(brass, s * 0.074, y, 0.142 + (y - 1.09) * 0.084, 0.025, 0.025, 0.021);
  }
  tube(linen, 0, 1.429, 0, 0.08, 0.246, 0.265);
  tube(skin, 0, 1.496, 0, 0.117, 0.14);
  for (const [i, s] of [-1, 1].entries()) {
    joint = arms[i]!;
    const x = s * 0.248;
    oval(coat, x, 1.232, 0, 0.166, 0.356, 0.193);
    oval(linen, x, 1.007, 0.027, 0.137, 0.304, 0.156);
    tube(coat, x, 0.884, 0.052, 0.08, 0.146, 0.154);
    tube(sash, x, 0.866, 0.052, 0.015, 0.15);
    oval(skin, x, 0.784, 0.064, 0.091, 0.169, 0.115);
    oval(skin, x - s * 0.039, 0.796, 0.103, 0.043, 0.079, 0.051);
  }
  joint = head;
  oval(skin, 0, 1.606, 0.022, 0.222, 0.292, 0.249);
  oval(hair, 0, 1.648, -0.036, 0.245, 0.262, 0.241);
  oval(skin, 0, 1.583, 0.146, 0.04, 0.066, 0.048);
  oval('#7b392d', 0, 1.533, 0.131, 0.066, 0.008, 0.009);
  for (const s of [-1, 1]) {
    oval(linen, s * 0.047, 1.615, 0.135, 0.038, 0.019, 0.011);
    oval('#322029', s * 0.047, 1.615, 0.139, 0.018, 0.018, 0.009);
    oval(hair, s * 0.047, 1.636, 0.132, 0.048, 0.012, 0.016);
    oval(skin, s * 0.112, 1.592, -0.002, 0.035, 0.069, 0.048);
    oval(hair, s * 0.102, 1.639, 0.039, 0.039, 0.126, 0.085);
  }
  if (hat) {
    tube('#cf994e', 0, 1.776, 0, 0.12, 0.293, 0.222);
    tube('#edbb68', 0, 1.712, 0, 0.023, 0.493);
    tube(sash, 0, 1.739, 0, 0.027, 0.293, 0.282);
  } else {
    oval(coat, 0, 1.747, -0.014, 0.287, 0.172, 0.292);
    tube(sash, 0, 1.682, 0, 0.058, 0.268, 0.279);
    oval(hair, 0, 1.513, 0.066, 0.202, 0.159, 0.153);
  }
  const mesh = new Mesh('Velastra • shopkeeper', scene);
  const [first, ...rest] = parts;
  first!.merge(rest).applyToMesh(mesh);
  mesh.skeleton = rig;
  mesh.material = wool;
  mesh.scaling.setAll(vendor.scale);
  mesh.receiveShadows = true;
  const rotation = new Vector3();
  return {
    mesh,
    stroll(distance: number) {
      const stride = Math.sin(distance * 5.2);
      for (let j = 0; j < 2; j++) {
        const swing = (j === 0 ? 1 : -1) * stride;
        legs[j]!.setRotation(rotation.set(swing * 0.34, 0, 0));
        arms[j]!.setRotation(rotation.set(-0.15 - swing * 0.32, 0, j === 0 ? -0.12 : 0.12));
      }
      chest.setRotation(rotation.set(0.03, stride * 0.08, 0));
    },
    pose(time: number) {
      chest.setRotation(rotation.set(0.018 * Math.cos(time * 1.6), 0.065 * Math.sin(time), 0));
      head.setRotation(rotation.set(0.04 * Math.sin(time * 1.8), 0.29 * Math.sin(time * 0.72), 0.04));
      arms[0]!.setRotation(rotation.set(-0.2 + 0.08 * Math.sin(time * 1.5), 0, -0.075));
      arms[1]!.setRotation(rotation.set(-0.26 - 0.65 * Math.max(0, Math.sin(time * 1.12)) ** 4, 0, 0.12));
    },
  };
}

export function createPeople(scene: Scene, shadows: ShadowGenerator) {
  const shade = new StandardMaterial('contact shadow', scene);
  shade.disableLighting = true;
  shade.emissiveColor = Color3.FromHexString('#201425');
  shade.backFaceCulling = false;
  const disc = CreateDiscVertexData({ radius: 0.54, tessellation: 24 });
  disc.colors = Array.from({ length: disc.positions!.length / 3 }, (_, i) => [1, 1, 1, i === 0 ? 0.68 : 0]).flat();
  const contact = new Mesh('Captain • contact', scene);
  disc.applyToMesh(contact);
  contact.material = shade;
  contact.hasVertexAlpha = true;
  contact.scaling.y = 0.76;
  contact.rotation.x = Math.PI / 2;
  const wool = new StandardMaterial('wool', scene);
  wool.specularColor = Color3.Black();
  const halo = new StandardMaterial('course marker', scene);
  halo.disableLighting = true;
  halo.emissiveColor = Color3.FromHexString('#ffdc83');
  const marker = CreateTorus('destination', { diameter: 0.72, thickness: 0.038, tessellation: 32 }, scene);
  marker.material = halo;
  marker.setEnabled(false);
  const crowd = merchants.map((stop, i) => {
    const vendor = shopkeeper(scene, wool, vendors[i]!);
    vendor.mesh.position.set(stop.x, 0, stop.z);
    contact.clone('Vendor • contact').position.set(stop.x, 0.038, stop.z);
    vendor.mesh.rotation.y = Math.PI + 0.58;
    shadows.addShadowCaster(vendor.mesh, false);
    return vendor;
  });
  // Straight promenades clear of the service counters and the planted beds.
  const locals = (
    [
      [-27, 3, -3, 3],
      [-9, 3.8, 12, 3.8],
      [8, -1.7, 18, -1.7],
      [-18, 4, -18, 23],
      [18, 23, 18, 4],
      [-28, 16, -3, 16],
      [3, 23, 15, 23],
      [-14, 22, 1, 22],
      [10, 17, 28, 17],
    ] as const
  ).map(([x, z, u, v], i) => {
    const dx = u - x,
      dz = v - z,
      length = Math.hypot(dx, dz);
    const person = shopkeeper(scene, wool, {
      ...vendors[i % 4]!,
      coat: ['#765947', '#4b5e70', '#677048', '#b78a5b'][i % 4]!,
    });
    shadows.addShadowCaster(person.mesh, false);
    const feet = contact.clone('Pedestrian • contact');
    return (time: number, reduced: boolean) => {
      const t = ((time * (1 + (i % 3) * 0.14) + i * 4.97 + 3) / length) % 2;
      const along = t < 1 ? t : 2 - t;
      person.mesh.position.set(x + dx * along, 0, z + dz * along);
      feet.position.copyFrom(person.mesh.position);
      feet.position.y = 0.038;
      person.mesh.rotation.y = Math.atan2(dx, dz) + (t < 1 ? 0 : Math.PI);
      if (!reduced) person.stroll(t * length);
    };
  });
  let time = 0;
  return (position: Vec2, destination: Vec2 | undefined, dt: number, reducedMotion: boolean) => {
    contact.position.set(position.x, 0.038, position.z);
    if (!reducedMotion) time += dt;
    for (const stroll of locals) stroll(time, reducedMotion);
    crowd.forEach((vendor, i) => vendor.pose(time + i * 2.7));
    marker.setEnabled(!!destination);
    if (destination) marker.position.set(destination.x, 0.064, destination.z);
  };
}
