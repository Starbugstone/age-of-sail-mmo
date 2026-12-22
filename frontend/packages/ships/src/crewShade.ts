import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { DeckStation } from './crew';
import type { Sole, Stance } from './figure';

const RIM = 10;
const PATCHES = 3;
const COUNT = RIM + 1;

/** Soft shade where soles press on the planks, and the wider shade of the body over them. One draw a ship. */
export function createCrewShade(scene: Scene, men: number) {
  const mesh = new Mesh('Crew shade', scene);
  const positions = new Float32Array(men * PATCHES * COUNT * 3);
  const colors = new Float32Array(men * PATCHES * COUNT * 4);
  const indices: number[] = [];
  for (let patch = 0; patch < men * PATCHES; patch++) {
    const base = patch * COUNT;
    colors[base * 4 + 3] = patch % PATCHES === 2 ? 0.34 : 0.6;
    for (let i = 0; i < RIM; i++) indices.push(base, base + 1 + i, base + 1 + ((i + 1) % RIM));
  }
  const data = new VertexData();
  Object.assign(data, { positions, colors, indices });
  data.applyToMesh(mesh, true);
  mesh.hasVertexAlpha = true;
  mesh.isPickable = false;
  const material = new StandardMaterial('Crew shade', scene);
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.disableLighting = true;
  material.backFaceCulling = false;
  material.zOffset = -3;
  mesh.material = material;

  function patch(at: number, x: number, z: number, long: number, wide: number, yaw: number, on: DeckStation) {
    const s = Math.sin(yaw),
      c = Math.cos(yaw);
    for (let i = 0; i < COUNT; i++) {
      const a = (2 * Math.PI * i) / RIM;
      const u = i ? wide * Math.cos(a) : 0,
        v = i ? long * Math.sin(a) : 0;
      const px = x + u * c + v * s,
        pz = z - u * s + v * c;
      const o = 3 * (at * COUNT + i);
      positions[o] = px;
      positions[o + 1] = on.y + (px - on.x) * on.slopeX + (pz - on.z) * on.slopeZ + 0.012;
      positions[o + 2] = pz;
    }
  }
  return {
    mesh,
    /** Lift gives how far the man is off the planks, 0 to 1. */
    place(man: number, p: Stance, on: DeckStation, lift: number) {
      const close = 1 - lift;
      const sole = (foot: Sole, at: number) => {
        const plank = on.y + (foot.x - on.x) * on.slopeX + (foot.z - on.z) * on.slopeZ;
        const near = close * Math.max(0, 1 - 7 * Math.max(0, foot.y - plank));
        const s = Math.sin(foot.yaw),
          c = Math.cos(foot.yaw);
        patch(at, foot.x + 0.04 * s, foot.z + 0.04 * c, 0.2 * near, 0.105 * near, foot.yaw, on);
      };
      sole(p.feet.port, man * PATCHES);
      sole(p.feet.starboard, man * PATCHES + 1);
      const { port, starboard } = p.feet;
      patch(
        man * PATCHES + 2,
        (port.x + starboard.x + p.root.x) / 3,
        (port.z + starboard.z + p.root.z) / 3,
        0.4 * close,
        0.36 * close,
        p.root.yaw,
        on,
      );
    },
    upload() {
      mesh.updateVerticesData('position', positions, false);
    },
  };
}
