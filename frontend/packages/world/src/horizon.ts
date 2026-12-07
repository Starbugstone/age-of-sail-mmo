import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Region } from './field';

/** Two shaded flanks per skyline. Real world positions keep the parallax from a long sail. */
export function createHorizon(scene: Scene, region: Region) {
  const positions: number[] = [],
    indices: number[] = [],
    colours: number[] = [];
  const cx = (region.bounds.minX + region.bounds.maxX) / 2,
    cz = (region.bounds.minZ + region.bounds.maxZ) / 2;
  for (const ridge of region.horizon) {
    const begin = positions.length / 3;
    let seed = ridge.seed;
    const phase = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 4294967296) * Math.PI * 2;
    };
    const phases = Array.from({ length: 6 }, phase);
    for (let j = 0; j <= 180; j++) {
      const t = j / 180;
      const a = ((ridge.bearing + ridge.arc * (t - 0.5)) * Math.PI) / 180;
      let profile = 0.16;
      for (let k = 0; k < 6; k++) profile += Math.abs(Math.sin(t * (5 * 2.13 ** k) + phases[k]!)) * 0.44 * 0.55 ** k;
      const envelope = Math.min(1, Math.sin(t * Math.PI) * 3.2);
      for (let slope = 0; slope < 3; slope++) {
        const d = ridge.distance + 380 * slope + Math.sin(t * 37 + phases[1]!) * 100;
        const h = profile * envelope * ridge.height;
        positions.push(
          cx + d * Math.sin(a),
          slope === 0 ? -25 : slope === 1 ? h * (0.36 + 0.18 * Math.sin(t * 32)) : h,
          cz + d * Math.cos(a),
        );
        const wash = 0.6 + 0.18 * profile + 0.1 * Math.sin(t * 63) + slope * 0.045;
        colours.push(0.4 * wash, 0.445 * wash, 0.49 * wash, 1);
        if (j > 0 && slope > 0) {
          const i = begin + j * 3 + slope;
          indices.push(i - 4, i - 1, i, i - 4, i, i - 3);
        }
      }
    }
  }
  const mesh = new Mesh('Distant sierras', scene);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  data.normals = normals;
  data.colors = colours;
  data.applyToMesh(mesh);
  const mat = new StandardMaterial('Haze on distant stone', scene);
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  mat.specularColor = Color3.Black();
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return () => {
    mesh.dispose();
    mat.dispose();
  };
}
