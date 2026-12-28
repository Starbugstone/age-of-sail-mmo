import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';

/** Small floating things built from turned and sawn wood: wreckage and the buoy at a waypoint. */
export type Shape = { positions: number[]; indices: number[]; colors: number[] };
export const blank = (): Shape => ({ positions: [], indices: [], colors: [] });

/** A solid turned about the x axis from [x, radius, shade] rings. */
export function turned(s: Shape, rings: readonly (readonly [number, number, number])[], sides: number, wood: number[]) {
  const from = s.positions.length / 3;
  for (const [x, r, shade] of rings)
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * 2 * Math.PI;
      const grain = shade * (0.86 + 0.14 * Math.sin(i * 7.3 + x * 0.7));
      s.positions.push(x, r * Math.cos(a), r * Math.sin(a));
      s.colors.push(wood[0]! * grain, wood[1]! * grain, wood[2]! * grain, 1);
    }
  for (let j = 0; j + 1 < rings.length; j++)
    for (let i = 0; i < sides; i++) {
      const a = from + j * (sides + 1) + i,
        b = a + sides + 1;
      s.indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
}

export const OAK = [0.38, 0.26, 0.16],
  PINE = [0.6, 0.47, 0.31],
  IRON = [0.09, 0.085, 0.08];

/** Wood that has been in the sea: the colours are in the vertices. */
export function weatheredWood(name: string, scene: Scene) {
  const mat = new StandardMaterial(name, scene);
  mat.specularColor = new Color3(0.16, 0.16, 0.15);
  mat.specularPower = 42;
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  return mat;
}

export function shapeMesh(name: string, scene: Scene, shape: Shape, material: Material, updatable = false) {
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = shape.positions;
  data.indices = shape.indices;
  data.colors = shape.colors;
  data.normals = [];
  VertexData.ComputeNormals(data.positions, data.indices, data.normals);
  data.applyToMesh(mesh, updatable);
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}
