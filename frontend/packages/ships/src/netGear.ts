import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';

type Section = readonly [z: number, width: number, height: number, shade: number];

// Hand-cut cork bark lashed at either end; the fish narrows to a caudal peduncle before the fork.
const cork: Section[] = [
  [-0.32, 0.115, 0.11, 0.48],
  [-0.292, 0.154, 0.14, 0.85],
  [-0.248, 0.176, 0.157, 1],
  [-0.218, 0.172, 0.152, 0.39],
  [-0.19, 0.177, 0.156, 0.44],
  [-0.16, 0.182, 0.165, 1],
  [0.027, 0.192, 0.17, 0.93],
  [0.16, 0.174, 0.16, 0.98],
  [0.19, 0.167, 0.15, 0.44],
  [0.22, 0.169, 0.154, 0.4],
  [0.25, 0.17, 0.158, 0.93],
  [0.31, 0.11, 0.115, 0.62],
];
const fish: Section[] = [
  [-0.45, 0.024, 0.047, 0.71],
  [-0.398, 0.031, 0.039, 0.96],
  [-0.32, 0.052, 0.065, 0.85],
  [-0.15, 0.116, 0.152, 0.98],
  [0.03, 0.147, 0.192, 1],
  [0.15, 0.142, 0.187, 0.94],
  [0.228, 0.126, 0.168, 0.71],
  [0.25, 0.128, 0.166, 0.98],
  [0.34, 0.093, 0.117, 0.87],
  [0.43, 0.058, 0.073, 0.93],
  [0.515, 0.012, 0.021, 0.71],
];

export function makeNetGear(scene: Scene, kind: 'cork' | 'fish') {
  const mesh = new Mesh('net ' + kind, scene);
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const rings = kind === 'cork' ? cork : fish;
  const n = kind === 'fish' ? 16 : 9;
  for (const [j, [z, w, h, shade]] of rings.entries()) {
    for (let i = 0; i < n; i++) {
      const a = (i * 2 * Math.PI) / n,
        y = Math.cos(a);
      positions.push(w * Math.sin(a), h * y, z);
      const tone = shade * (0.93 + 0.07 * Math.sin(j * 13 + i * 43));
      const rgb =
        kind === 'cork'
          ? [0.77, 0.53, 0.295]
          : y > 0.6
            ? [0.055, 0.19, 0.265]
            : y > 0.21
              ? [0.28, 0.54, 0.63]
              : y > -0.21
                ? [0.81, 0.92, 0.93]
                : [0.76, 0.78, 0.68];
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
    // Swept lobes around a narrow tail, a dorsal and two long pectorals.
    function fin(...outline: [number, number, number][]) {
      const k = positions.length / 3;
      for (const [i, p] of outline.entries()) {
        positions.push(...p);
        colors.push(0.085 + 0.042 * i, 0.21 + 0.05 * i, 0.26 + 0.048 * i, 1);
        if (i > 1) indices.push(k, k + i - 1, k + i);
      }
    }
    for (const sign of [-1, 1]) {
      fin(
        [0, 0, -0.38],
        [0, 0.115 * sign, -0.521],
        [0, 0.217 * sign, -0.71],
        [0, 0.055 * sign, -0.568],
        [0, 0, -0.527],
      );
      fin(
        [0.117 * sign, 0.048, 0.224],
        [0.172 * sign, 0.008, 0.148],
        [0.244 * sign, -0.102, -0.106],
        [0.149 * sign, -0.059, 0.103],
      );
      // Silver rim around the dark eye, laid tangent to the cheek.
      const k = positions.length / 3;
      positions.push(0.096 * sign, 0.034, 0.355);
      colors.push(0.015, 0.029, 0.031, 1);
      for (let j = 0; j < 2; j++) {
        for (let i = 0; i < 8; i++) {
          const a = (Math.PI * i) / 4,
            r = j === 0 ? 0.016 : 0.024;
          const y = Math.sin(a) * r,
            z = Math.cos(a) * r;
          positions.push(sign * (0.095 - 0.41 * z - 0.16 * y), 0.034 + y, 0.355 + z);
          if (j === 0) colors.push(0.02, 0.056, 0.06, 1);
          else colors.push(0.88, 0.77, 0.44, 1);
          const p = k + 1 + j * 8 + i,
            q = k + 1 + j * 8 + ((i + 1) % 8);
          if (!j) indices.push(k, p, q);
          else indices.push(p - 8, p, q, q, q - 8, p - 8);
        }
      }
    }
    fin([0, 0.164, 0.125], [0, 0.278, 0.047], [0, 0.207, -0.028], [0, 0.126, -0.237]);
    fin([0, -0.095, -0.205], [0, -0.157, -0.296], [0, -0.083, -0.274]);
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
  material.specularColor.setAll(kind === 'fish' ? 0.49 : 0.058);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.setEnabled(false);
  return mesh;
}
