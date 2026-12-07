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
        // Aerial perspective, as in the concept art: blue-violet stone that pales into the haze
        // lying on the water. The key light still models the flanks.
        const wash = 0.62 + 0.16 * profile + 0.08 * Math.sin(t * 63);
        const veil = slope === 0 ? 0.55 : slope === 1 ? 0.24 : 0;
        colours.push(
          0.35 * wash + (0.62 - 0.35 * wash) * veil,
          0.45 * wash + (0.72 - 0.45 * wash) * veil,
          0.64 * wash + (0.86 - 0.64 * wash) * veil,
          1,
        );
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
  // Overlapping skylines must not show through each other while the range fades into bad weather.
  mat.forceDepthWrite = true;
  const nearest = Math.min(...region.horizon.map((ridge) => ridge.distance));
  return {
    /** Dissolve the range into the sky as visibility closes in, instead of leaving a fog-coloured cut-out. */
    update() {
      const seen = horizonVisibility(nearest * scene.fogDensity);
      mesh.setEnabled(seen > 0.01);
      mesh.visibility = seen;
      // Scattered skylight keeps the shaded flanks blue-violet against a warm or grey horizon.
      const air = scene.fogColor.b;
      mat.emissiveColor.set(0, 0.035 * air, 0.26 * air);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}

/** Opacity of the distant range from its optical depth in the scene's exponential-squared fog. */
export function horizonVisibility(opticalDepth: number): number {
  const transmitted = Math.exp(-opticalDepth * opticalDepth);
  return Math.min(1, Math.max(0, (transmitted - 0.02) / 0.3));
}
