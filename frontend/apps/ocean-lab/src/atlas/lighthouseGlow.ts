import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { tau } from '../port/masonry';

/** Metres. The halo never looks smaller than `spread` times its distance, so a light still
 * reads as a point of fire ten kilometres off. Tuning defaults. */
const glow = { near: 13, spread: 0.0135, last: 15000 };

/** The brightness of a halo from its middle to its rim. */
const rings: readonly [radius: number, light: number][] = [
  [0, 1],
  [0.07, 0.95],
  [0.16, 0.34],
  [0.42, 0.09],
  [1, 0],
];

function disc() {
  const sides = 14;
  const shape = new VertexData();
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  for (const [r, light] of rings)
    for (let i = 0; i < sides; i++) {
      positions.push(r * Math.sin((i * tau) / sides), r * Math.cos((i * tau) / sides), 0);
      colors.push(1, 1, 1, light);
    }
  for (let ring = 1; ring < rings.length; ring++)
    for (let i = 0; i < sides; i++) {
      const a = (ring - 1) * sides,
        b = ring * sides,
        j = (i + 1) % sides;
      indices.push(a + i, b + i, b + j, a + i, b + j, a + j);
    }
  shape.positions = positions;
  shape.colors = colors;
  shape.indices = indices;
  return shape;
}

/** The fires of the lighthouses at night: one draw call for all of them and no scene light.
 * Oil lamps and open fires burned steadily, so they waver a little and never flash.
 * `lamps` holds tile offsets, heights and strengths, four numbers each. */
export function lighthouseGlow(scene: Scene, lamps: Float32Array, parent: TransformNode) {
  const count = lamps.length / 4;
  if (!count) return undefined;
  const mesh = new Mesh('Lighthouse fires', scene);
  disc().applyToMesh(mesh);
  mesh.parent = parent;
  mesh.isPickable = false;
  mesh.hasVertexAlpha = true;
  mesh.alwaysSelectAsActiveMesh = true;
  const fire = new StandardMaterial('Lighthouse fire', scene);
  fire.disableLighting = true;
  fire.backFaceCulling = false;
  fire.disableDepthWrite = true;
  fire.fogEnabled = false;
  fire.alphaMode = Constants.ALPHA_ADD;
  mesh.material = fire;
  const matrices = new Float32Array(16 * count),
    tint = new Float32Array(4 * count);
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
  mesh.thinInstanceSetBuffer('color', tint, 4, false);
  mesh.onDisposeObservable.addOnce(() => fire.dispose());
  mesh.setEnabled(false);
  return (level: number) => {
    const eye = scene.activeCamera?.globalPosition;
    mesh.setEnabled(level > 0.02 && !!eye);
    if (level <= 0.02 || !eye) return;
    fire.emissiveColor.set(level, level * 0.74, level * 0.4);
    const time = performance.now() / 1000;
    for (let i = 0; i < count; i++) {
      const k = 4 * i,
        power = lamps[k + 3]!;
      const x = eye.x - parent.position.x - lamps[k]!,
        y = eye.y - lamps[k + 1]!,
        z = eye.z - parent.position.z - lamps[k + 2]!;
      const range = Math.hypot(x, y, z),
        flat = Math.hypot(x, z) || 1;
      const waver = 1 + 0.05 * Math.sin(time * 5.3 + i * 2) + 0.03 * Math.sin(time * 11.9 + i);
      const size = power * waver * Math.max(glow.near, glow.spread * range);
      // Face the captain, a few metres in front of the lantern's own glazing.
      const near = Math.min(4, range / 3) / range;
      const m = 16 * i;
      matrices[m] = (size * z) / flat;
      matrices[m + 2] = (-size * x) / flat;
      matrices[m + 5] = size;
      matrices[m + 8] = x / flat;
      matrices[m + 10] = z / flat;
      matrices[m + 12] = lamps[k]! + near * x;
      matrices[m + 13] = lamps[k + 1]! + near * y;
      matrices[m + 14] = lamps[k + 2]! + near * z;
      matrices[m + 15] = 1;
      // A strong light carries farther through haze than the hill behind it.
      const haze = Math.exp(-((0.55 * scene.fogDensity * range) ** 2));
      tint[k] = tint[k + 1] = tint[k + 2] = 1;
      tint[k + 3] = haze * Math.max(0, 1 - (range / glow.last) ** 3);
    }
    mesh.thinInstanceBufferUpdated('matrix');
    mesh.thinInstanceBufferUpdated('color');
  };
}
