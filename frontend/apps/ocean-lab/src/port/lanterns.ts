import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { tau } from './artMesh';

/** Each sconce paints a small halo and a pool on the paving. Batch the
 * translucent rings together instead of allocating lights down every street. */
export function lanterns(scene: Scene, sites: readonly (readonly [number, number])[], parent?: TransformNode) {
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  function glow(x: number, y: number, z: number, radius: number, light: number, ground = false) {
    const center = vertices.length / 3;
    vertices.push(x, y, z);
    colors.push(1, 1, 1, light);
    const sides = 12;
    let ring = 0;
    for (const [size, weight] of [
      [0.27, 0.54],
      [0.61, 0.15],
      [1, 0],
    ] as const) {
      const first = vertices.length / 3;
      for (let i = 0; i < sides; i++) {
        const a = (tau * i) / sides;
        const u = Math.sin(a) * size * radius;
        const v = Math.cos(a) * size * radius;
        vertices.push(x + u, y + (ground ? 0 : v), z + (ground ? v * 0.72 : 0));
        colors.push(1, 1, 1, weight * light);
        const j = first + i,
          next = first + ((i + 1) % sides);
        if (!ring) indices.push(center, j, next);
        else indices.push(j - sides, j, next, next, next - sides, j - sides);
      }
      ring++;
    }
  }
  for (const [x, z] of sites) {
    glow(x, 2.06, z - 0.18, 1.07, 0.83);
    glow(x, 1.89, z + 0.51, 1.97, 0.36);
    glow(x, 0.027, z - 0.69, 2.29, 0.26, true);
  }
  const data = new VertexData();
  data.positions = vertices;
  data.colors = colors;
  data.indices = indices;
  const mesh = new Mesh('Glowing lanterns', scene);
  data.applyToMesh(mesh);
  if (parent) mesh.parent = parent;
  mesh.hasVertexAlpha = true;
  mesh.isPickable = false;
  const light = new StandardMaterial('Lantern halos', scene);
  light.disableLighting = true;
  light.backFaceCulling = false;
  light.disableDepthWrite = true;
  light.alphaMode = Constants.ALPHA_ADD;
  mesh.material = light;
  return (level: number) => {
    mesh.setEnabled(level > 0.02);
    light.emissiveColor.set(level, level * 0.45, level * 0.1);
  };
}
