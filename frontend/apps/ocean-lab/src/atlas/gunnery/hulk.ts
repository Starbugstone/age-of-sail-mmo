import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type WaveSampler } from '@aos/contracts';
import type { Damage, Mark } from './drill';

/** Sewn bolt widths, painted roundel and salt-stained edges. Repaint only on a hit. */
function targetCloth(scene: Scene, stripe: string) {
  const panel = document.createElement('canvas');
  panel.width = 512;
  panel.height = 320;
  const c = panel.getContext('2d')!;
  const texture = new DynamicTexture('Painted canvas', panel, scene, true);
  texture.hasAlpha = true;
  function paint(damage: number) {
    let seed = 94;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    c.fillStyle = '#edd7aa';
    c.fillRect(0, 0, 512, 320);
    c.fillStyle = stripe;
    for (const x of [18, 469]) c.fillRect(x, 0, 25, 320);
    for (const r of [131, 91, 53, 19]) {
      c.fillStyle = r === 131 || r === 53 ? stripe : '#f7e6be';
      c.beginPath();
      c.arc(256, 160, r, 0, 2 * Math.PI);
      c.fill();
    }
    const shade = c.createLinearGradient(0, 0, 0, 320);
    shade.addColorStop(0, '#49251175');
    shade.addColorStop(0.26, '#ffffee15');
    shade.addColorStop(0.72, '#af712320');
    shade.addColorStop(1, '#29150975');
    c.fillStyle = shade;
    c.fillRect(0, 0, 512, 320);
    for (let i = 0; i < 512; i += 32) {
      c.fillStyle = '#37241845';
      c.fillRect(i, 0, 1.8, 320);
      c.fillStyle = '#fffbea48';
      c.fillRect(i + 2, 0, 1.2, 320);
      c.fillStyle = i % 64 ? '#fff9e70a' : '#6a36180a';
      c.fillRect(i, 0, 32, 320);
    }
    for (let i = 0; i < 4500; i++) {
      c.fillStyle = i % 2 ? '#ffe7c224' : '#67433321';
      c.fillRect(512 * random(), 320 * random(), random() * 3, 1 + random() * 11);
    }
    for (let i = 0; i < damage; i += 3) {
      const x = 136 + random() * 240,
        y = 90 + random() * 140;
      c.beginPath();
      for (let j = 0; j < 20; j++) {
        const a = (j * Math.PI) / 10,
          r = 8 + random() * 19;
        c.lineTo(x + r * Math.cos(a), y + 1.6 * r * Math.sin(a));
      }
      c.closePath();
      c.strokeStyle = '#4b2f24';
      c.lineWidth = 7;
      c.stroke();
      c.globalCompositeOperation = 'destination-out';
      c.fill();
      c.globalCompositeOperation = 'source-over';
    }
    texture.update();
  }
  paint(0);
  return { texture, paint };
}

function material(scene: Scene, name: string) {
  const mat = new StandardMaterial(name, scene);
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  mat.specularColor.set(0.035, 0.025, 0.012);
  mat.emissiveColor.set(0.08, 0.06, 0.034);
  return mat;
}

function fabric(scene: Scene, colour: string) {
  const cloth = targetCloth(scene, colour);
  const mesh = new Mesh('Gunnery roundel', scene);
  const mat = material(scene, 'Stitched linen');
  mat.diffuseTexture = cloth.texture;
  mat.transparencyMode = StandardMaterial.MATERIAL_ALPHATEST;
  mesh.material = mat;
  const pos: number[] = [],
    indices: number[] = [],
    uv: number[] = [],
    normals: number[] = [];
  for (let j = 0; j <= 8; j++)
    for (let i = 0; i <= 16; i++) {
      const u = i / 16,
        v = j / 8;
      const bulge = Math.sin(Math.PI * v);
      pos.push(
        (u - 0.5) * (10 - 0.54 * bulge),
        3.65 + 6.6 * v - 0.35 * Math.sin(Math.PI * u) * (1 - v),
        -0.23 - bulge * (0.6 + 0.12 * Math.cos(8 * Math.PI * u)),
      );
      uv.push(u, v);
      if (i && j) {
        const k = j * 17 + i;
        indices.push(k - 18, k - 17, k, k - 18, k, k - 1);
      }
    }
  const geo = new VertexData();
  VertexData.ComputeNormals(pos, indices, normals);
  geo.positions = pos;
  geo.normals = normals;
  geo.indices = indices;
  geo.uvs = uv;
  geo.applyToMesh(mesh);
  mesh.isPickable = false;
  return { mesh, paint: cloth.paint };
}

/** A disused cutter with a square target bent to the spars. All the hard parts batch into one draw. */
function timber(scene: Scene, mark: Mark) {
  const parts: Mesh[] = [];
  function rod(a: number[], b: number[], width: number, tint: string) {
    const from = Vector3.FromArray(a),
      to = Vector3.FromArray(b);
    const dir = to.subtract(from);
    const mesh = CreateCylinder(
      'Standing rig',
      { height: dir.length(), diameter: width, tessellation: width < 0.12 ? 4 : 8 },
      scene,
    );
    mesh.position.copyFrom(from.add(to).scale(0.5));
    mesh.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(), dir.normalize(), new Quaternion());
    const colour = Color3.FromHexString(tint);
    const colours: number[] = [];
    for (let i = 0; i < mesh.getTotalVertices(); i++) colours.push(colour.r, colour.g, colour.b, 1);
    mesh.setVerticesData(VertexBuffer.ColorKind, colours);
    mesh.removeVerticesData(VertexBuffer.UVKind);
    parts.push(mesh);
  }
  const pos: number[] = [],
    idx: number[] = [],
    colors: number[] = [],
    normals: number[] = [];
  function board(a: number[], b: number[], c: number[], d: number[], hex: string) {
    const k = pos.length / 3,
      colour = Color3.FromHexString(hex);
    pos.push(...a, ...b, ...c, ...d);
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    for (let i = 0; i < 4; i++) colors.push(colour.r, colour.g, colour.b, 1);
  }
  const wale = [
    '#30211b',
    '#654127',
    '#885839',
    '#704329',
    '#aa7845',
    '#5f3d29',
    '#aa7345',
    '#6a402b',
    '#382822',
    mark.colour,
    mark.colour,
    '#dbad6c',
    '#32211a',
  ];
  function point(i: number, j: number, side: number) {
    const x = i / 8,
      t = j / wale.length;
    return [
      x * (7.5 + 1.1 * t),
      -1.35 + t * 3.86 + 0.78 * x ** 4,
      side * (0.45 + 1.98 * Math.sin(t * 1.95)) * (1 - 0.93 * x ** 4),
    ];
  }
  for (let i = -8; i < 8; i++) {
    const n = wale.length;
    for (const s of [-1, 1]) {
      for (let j = 0; j < n; j++)
        board(point(i, j, s), point(i + 1, j, s), point(i + 1, j + 1, s), point(i, j + 1, s), wale[j]!);
      if (i % 2 === 0) rod(point(i, 4, s), point(i, n, s), 0.11, '#443022');
    }
    board(point(i, n, -1), point(i, n, 1), point(i + 1, n, 1), point(i + 1, n, -1), i % 2 ? '#bd895a' : '#965e32');
  }
  for (const s of [-1, 1]) {
    rod([s * 7.5, 0, 0], [s * 8.6, 3.55, 0], 0.36, '#483022');
    rod([s * 7, 2.6, 0], [0, 11.8, 0], 0.074, '#30241c');
    rod([s * 6, 2.6, 0], [s * 5.25, 10.38, 0], 0.066, '#413124');
    rod([0, 12, 0], [s * 5.25, 10.38, 0], 0.072, '#422a1b');
    for (let k = 1; k <= 3; k++) rod([s * (k + 1), 2.48, -1.45], [0, 10.68, 0], 0.055, '#3a271b');
  }
  rod([0, 2.38, 0], [0, 12.95, 0], 0.34, '#714423');
  rod([-5.65, 10.42, -0.22], [5.65, 10.42, -0.22], 0.24, '#633f27');
  rod([-5.28, 3.55, -0.22], [5.28, 3.55, -0.22], 0.17, '#614327');
  rod([0, 12.8, 0], [0, 13.07, 0], 0.42, '#e1ac58');
  board([0, 12.75, 0], [0, 11.65, 0], [1.96, 11.87, 0.33], [1.96, 12.89, 0.33], mark.colour);
  board([1.96, 12.89, 0.33], [1.96, 11.87, 0.33], [3.3, 12.42, 0.08], [4.4, 12.96, 0.08], mark.colour);
  const skin = new Mesh('Strakes', scene);
  const geo = new VertexData();
  VertexData.ComputeNormals(pos, idx, normals);
  geo.positions = pos;
  geo.normals = normals;
  geo.indices = idx;
  geo.colors = colors;
  geo.applyToMesh(skin);
  parts.push(skin);
  const mesh = Mesh.MergeMeshes(parts, true)!;
  mesh.material = material(scene, 'Tar, oak and brass');
  mesh.isPickable = false;
  return mesh;
}

export function createHulk(scene: Scene, mark: Mark, sampler: WaveSampler) {
  const root = new TransformNode(mark.name, scene);
  root.rotation.y = mark.bearing;
  root.position.set(mark.x, 0, mark.z);
  const hull = timber(scene, mark);
  const cloth = fabric(scene, mark.colour);
  hull.parent = root;
  cloth.mesh.parent = root;
  let paint = 0;
  const alongX = Math.cos(mark.bearing),
    alongZ = -Math.sin(mark.bearing);
  return {
    update(t: number, damage: Damage, reduced: boolean) {
      const age = damage.brokenAt === null ? 0 : t - damage.brokenAt;
      const sink = damage.hull >= mark.hull ? clamp(age / 3.2, 0, 1) : 0;
      root.setEnabled(sink < 1);
      if (sink >= 1) return;
      const a = sampler.sample(mark.x - 6 * alongX, mark.z - 6 * alongZ, t).height;
      const b = sampler.sample(mark.x + 6 * alongX, mark.z + 6 * alongZ, t).height;
      const mid = sampler.sample(mark.x, mark.z, t);
      const wear = damage.hull / mark.hull;
      root.position.y = 0.36 * mid.height + 0.32 * (a + b) - wear * 0.54 - sink * sink * 15.8;
      root.rotation.z = Math.atan2(b - a, 12) + (reduced ? 0 : 0.055 * wear + 0.49 * sink);
      root.rotation.x = reduced ? 0 : -0.54 * (mid.normal.x * -alongZ + mid.normal.z * alongX) + 0.4 * sink;
      if (paint !== damage.sail) {
        paint = damage.sail;
        cloth.paint(paint);
      }
      cloth.mesh.scaling.y = 1 - 0.78 * (damage.sail >= mark.sail ? clamp(age / 0.8, 0, 1) : 0);
      cloth.mesh.position.y = (1 - cloth.mesh.scaling.y) * 3.65;
    },
    dispose() {
      root.dispose(false, true);
    },
  };
}
