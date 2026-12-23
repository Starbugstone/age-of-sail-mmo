import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { QualityPreset } from '@aos/contracts';
import type { Terrain } from './relief';
import { radius, side, step } from './coastalMesh';
import type { coastalMaterials } from './coastalMaterial';

/** Beyond the near groves a whole tree fits on two crossed profiles. Near
 * pines and olives have a solid trunk and four spreading limbs, each with
 * its own tilted plume. The crown keeps its depth as we sail past it. */
function canopy(branching: boolean) {
  const shape = new VertexData();
  const positions: number[] = [],
    indices: number[] = [],
    normals: number[] = [],
    uv: number[] = [];
  function spray(x: number, y: number, z: number, width: number, height: number, angle: number) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const base = positions.length / 3;
    const lean = branching ? 0.079 : 0;
    for (const sign of [-1, 1]) {
      const u = (branching ? 1.5 : 0.5) + sign * 0.496;
      const dx = x + c * sign * width * 0.5,
        dz = z + s * sign * width * 0.5;
      positions.push(dx - s * lean, y - height * 0.5, dz + c * lean, dx + s * lean, y + height * 0.5, dz - c * lean);
      normals.push(dx, 0.14, dz, dx * 0.8, 0.79, dz * 0.8);
      uv.push(u, 0.996, u, 0.004);
    }
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  function limb(x: number, y: number, z: number, r: number, root: boolean) {
    const sides = root ? 5 : 3;
    const base = positions.length / 3;
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides;
      const c = Math.cos(a),
        s = Math.sin(a);
      positions.push(c * r, root ? 0 : 0.32, s * r, x + c * r * 0.45, y, z + s * r * 0.45);
      normals.push(c, 0.12, s, c, 0.2, s);
      const u = 2.1 + (0.8 * i) / sides;
      uv.push(u, 0.91, u, 0.09);
      const j = base + 2 * i,
        k = base + 2 * ((i + 1) % sides);
      indices.push(j, k, j + 1, k, k + 1, j + 1);
    }
  }
  if (branching) {
    limb(0.008, 0.75, 0.009, 0.031, true);
    for (let i = 0; i < 5; i++) {
      const angle = 1.55 * i;
      const span = i === 4 ? 0 : 0.235 + 0.029 * Math.cos(i * 2.7);
      const x = Math.cos(angle) * span,
        z = Math.sin(angle) * span;
      const y = i === 4 ? 0.821 : 0.64 + 0.067 * Math.sin(i * 4.1);
      if (i < 4) limb(x, y, z, 0.017, false);
      spray(x, y, z, 0.53, 0.42, angle + 0.36);
      spray(x, y, z, 0.55, 0.39, angle + 1.86);
    }
  } else {
    spray(0, 0.5, 0, 1, 1, 0);
    spray(0, 0.5, 0, 0.91, 1, Math.PI * 0.5);
  }
  shape.positions = positions;
  shape.normals = normals;
  shape.indices = indices;
  shape.uvs = uv;
  return shape;
}

function outcrop() {
  const shape = new VertexData();
  const positions: number[] = [],
    indices: number[] = [],
    colors: number[] = [];
  const sides = 6;
  for (const [tier, scale] of [0.91, 1, 0.75].entries()) {
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides;
      const r = scale * (0.45 + 0.097 * Math.sin(11 * i + 1.3 * tier));
      const y = [-1.2, 0.46, 0.85][tier]! + 0.22 * Math.cos(i * 2.7 + tier);
      positions.push(Math.cos(a) * r + 0.065 * tier, y, Math.sin(a) * r * 0.68);
      colors.push(0, tier * 0.5, 0, -2);
      const n = tier * sides + i,
        next = tier * sides + ((i + 1) % sides);
      if (tier < 2) indices.push(n, next, n + sides, next, next + sides, n + sides);
      else indices.push(n, next, 3 * sides);
    }
  }
  positions.push(0.04, 1, 0);
  colors.push(0, 1, 0, -2);
  shape.positions = positions;
  shape.colors = colors;
  shape.indices = indices;
  shape.normals = new Float32Array(positions.length);
  VertexData.ComputeNormals(positions, indices, shape.normals);
  return shape;
}

/** Write the three basis columns into a fresh thin-instance matrix. */
export function instanceAxes(matrix: Float32Array, m: number, data: Float32Array, i: number, rock: boolean) {
  const width = data[i + 3]!,
    height = data[i + 4]!,
    angle = data[i + 5]!;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  matrix[m] = matrix[m + 10] = width * cos;
  matrix[m + 2] = width * sin;
  matrix[m + 8] = -matrix[m + 2]!;
  matrix[m + 5] = height;
  if (!rock) return;

  const tilt = data[i + 6]!,
    depth = data[i + 7]!;
  if (depth >= 0) {
    // Loose shingle has a small random tilt along X.
    matrix[m + 1] = width * tilt;
    matrix[m + 8] = matrix[m + 8]! * depth;
    matrix[m + 10] = matrix[m + 10]! * depth;
    return;
  }
  // Ledges run along the contour (X). Rotate Z uphill and Y out of
  // the slope, keeping a right angle even on a steep face.
  const level = 1 / Math.sqrt(1 + tilt * tilt);
  const rise = tilt * level;
  const length = -depth * width;
  matrix[m + 4] = height * rise * sin;
  matrix[m + 5] = height * level;
  matrix[m + 6] = -height * rise * cos;
  matrix[m + 8] = -length * level * sin;
  matrix[m + 9] = length * rise;
  matrix[m + 10] = length * level * cos;
}

/** Taller than any tree. */
const tallM = 25;

/** One thin-instance buffer per silhouette. The worker groups placements by
 * quality so switching presets only changes the number submitted. */
export function scatter(parent: Mesh, terrain: Terrain, materials: ReturnType<typeof coastalMaterials>) {
  const batches: { mesh: Mesh; counts: number[] }[] = [];
  const { minimum, maximum } = parent.getRawBoundingInfo();
  const margin = new Vector3(tallM, tallM, tallM);
  for (const [kind, batch] of [
    ['plants', terrain.plants],
    ['trees', terrain.trees],
    ['rocks', terrain.stones],
  ] as const) {
    const { data, counts } = batch;
    if (!data.length) continue;
    const vegetation = kind !== 'rocks';
    const mesh = new Mesh(
      kind === 'trees' ? 'Stone pines and olives' : vegetation ? 'Coastal groves and reeds' : 'Limestone talus',
      parent.getScene(),
    );
    const geometry = vegetation ? canopy(kind === 'trees') : outcrop();
    geometry.applyToMesh(mesh);
    mesh.isPickable = false;
    mesh.parent = parent;
    mesh.material = vegetation ? materials.vegetation : materials.land;
    const ridges = new Float32Array(data.length / 2);
    const matrices = new Float32Array(data.length * 2);
    const styles = vegetation ? new Float32Array(data.length / 4) : undefined;
    for (let i = 0; i < data.length; i += 8) {
      const m = i * 2;
      instanceAxes(matrices, m, data, i, !vegetation);
      matrices[m + 12] = data[i]!;
      matrices[m + 13] = data[i + 1]!;
      matrices[m + 14] = data[i + 2]!;
      matrices[m + 15] = 1;
      if (styles) {
        styles[i / 4] = data[i + 6]!;
        styles[i / 4 + 1] = data[i + 7]!;
      }
      // Nearby stems and outcrops sit in the same lee as the hillside.
      const x = data[i]!,
        z = data[i + 2]!;
      const range = Math.max(Math.abs(x), Math.abs(z));
      if (range < radius) {
        const index = Math.round((x + radius) / step) + side * Math.round((z + radius) / step);
        const fade = Math.min(1, (radius - range) / 96);
        for (let j = 0; j < 4; j++) ridges[i / 2 + j] = terrain.sky[4 * index + j]! * fade;
      }
    }
    // Babylon would transform every corner of every instance to find this box.
    mesh.doNotSyncBoundingInfo = true;
    mesh.buildBoundingInfo(minimum.subtract(margin), maximum.add(margin));
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
    mesh.thinInstanceSetBuffer('ridge', ridges, 4, true);
    if (styles) mesh.thinInstanceSetBuffer('crown', styles, 2, true);
    batches.push({ mesh, counts });
  }
  const { crags } = terrain;
  let cliffs: Mesh | undefined;
  if (crags.indices.length) {
    cliffs = new Mesh('Stacks, arches and buttresses', parent.getScene());
    const shape = new VertexData();
    shape.positions = crags.positions;
    shape.normals = crags.normals;
    shape.colors = crags.colors;
    shape.indices = crags.indices;
    shape.applyToMesh(cliffs);
    cliffs.setVerticesData('sink', crags.sink, false, 1);
    cliffs.setVerticesData('ridge', crags.sky, false, 4);
    cliffs.isPickable = false;
    cliffs.parent = parent;
    cliffs.material = materials.land;
  }
  return (quality: QualityPreset) => {
    const tier = quality === 'low' ? 0 : quality === 'medium' ? 1 : 2;
    if (cliffs) {
      cliffs.subMeshes[0]!.indexCount = crags.counts[tier]!;
      cliffs.setEnabled(crags.counts[tier]! > 0);
    }
    for (const { mesh, counts } of batches) {
      mesh.thinInstanceCount = counts[tier]!;
      mesh.setEnabled(mesh.thinInstanceCount > 0);
    }
  };
}
