import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';

type Section = readonly [z: number, width: number, height: number, shade: number];

// Hand-cut cork bark lashed at either end; the fish narrows to a caudal peduncle before the fork.
const cork: Section[] = [
  [-0.32, 0.13, 0.12, 0.65],
  [-0.28, 0.18, 0.16, 0.94],
  [-0.21, 0.18, 0.16, 0.46],
  [-0.18, 0.19, 0.17, 0.95],
  [0.18, 0.2, 0.17, 1],
  [0.21, 0.19, 0.16, 0.48],
  [0.26, 0.18, 0.16, 0.93],
  [0.31, 0.13, 0.13, 0.67],
];
const fish: Section[] = [
  [-0.42, 0.034, 0.045, 0.85],
  [-0.2, 0.11, 0.15, 0.94],
  [0.08, 0.14, 0.19, 1],
  [0.27, 0.11, 0.14, 0.86],
  [0.38, 0.085, 0.095, 0.96],
  [0.49, 0.018, 0.025, 0.86],
];

export function makeNetGear(scene: Scene, kind: 'cork' | 'fish') {
  const mesh = new Mesh('net ' + kind, scene);
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const rings = kind === 'cork' ? cork : fish;
  const n = 10;
  for (const [j, [z, w, h, shade]] of rings.entries()) {
    for (let i = 0; i < n; i++) {
      const a = (i * 2 * Math.PI) / n,
        y = Math.cos(a);
      positions.push(w * Math.sin(a), h * y, z);
      const tone = shade * (0.95 + 0.05 * Math.sin(j * 13 + i * 43));
      const rgb =
        kind === 'cork'
          ? [0.84, 0.595, 0.34]
          : y > 0.6
            ? [0.16, 0.3, 0.34]
            : y > 0
              ? [0.56, 0.72, 0.76]
              : [0.87, 0.9, 0.84];
      colors.push(rgb[0]! * tone, rgb[1]! * tone, rgb[2]! * tone, 1);
      const k = j * n + i,
        l = j * n + ((i + 1) % n);
      if (j) indices.push(k - n, l - n, l, k - n, l, k);
    }
  }
  for (let i = 1; i < n - 1; i++) {
    indices.push(0, i + 1, i);
    const end = (rings.length - 1) * n;
    indices.push(end, end + i, end + i + 1);
  }
  if (kind === 'fish') {
    const k = positions.length / 3;
    const outline = [
      [0, -0.37],
      [0.19, -0.67],
      [0.015, -0.52],
      [-0.16, -0.65],
      [0.13, 0.14],
      [0.27, 0.03],
      [0.14, -0.15],
    ] as const;
    for (const [y, z] of outline) positions.push(0, y, z);
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3, k + 4, k + 5, k + 6);
    for (let i = 0; i < 7; i++) colors.push(0.27, 0.39, 0.41, 1);
  }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.colors = colors;
  data.normals = [];
  VertexData.ComputeNormals(positions, indices, data.normals);
  data.applyToMesh(mesh);
  const material = new StandardMaterial('wet ' + kind, scene);
  material.backFaceCulling = false;
  material.specularColor.setAll(kind === 'fish' ? 0.7 : 0.065);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.setEnabled(false);
  return mesh;
}
