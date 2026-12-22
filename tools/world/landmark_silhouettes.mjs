#!/usr/bin/env node
// Reduces every landmark model to an 8-cell height map for the far view of a town.
// Run from anywhere: node tools/world/landmark_silhouettes.mjs, then format the output with Prettier.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('../../frontend/apps/ocean-lab/', import.meta.url);
const models = new URL('public/assets/world/landmarks/', root);
const output = new URL('src/atlas/landmarkSilhouettes.json', root);

/** Cells along the longer side, and samples along each side of a cell. */
const CELLS = 8;
const FINE = 6;

const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const readers = {
  5121: [1, (b, at) => b[at], 255],
  5123: [2, (b, at) => b.readUInt16LE(at), 65535],
  5125: [4, (b, at) => b.readUInt32LE(at), 1],
  5126: [4, (b, at) => b.readFloatLE(at), 1],
};
const tenth = (v) => Math.round(v * 10) / 10;
const display = (v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
const clampCell = (v, count) => Math.min(count - 1, Math.max(0, Math.floor(v * count)));

/** The model's triangles as corners of position and linear colour. */
function triangles(file, name) {
  const jsonBytes = file.readUInt32LE(12);
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + jsonBytes));
  const start = 20 + jsonBytes + 8;
  const read = (index) => {
    const accessor = gltf.accessors[index];
    const view = gltf.bufferViews[accessor.bufferView];
    const n = width[accessor.type];
    const [bytes, get, full] = readers[accessor.componentType];
    const from = start + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const stride = view.byteStride ?? n * bytes;
    const scale = accessor.normalized ? full : 1;
    return Array.from({ length: accessor.count }, (_, k) =>
      Array.from({ length: n }, (_, q) => get(file, from + k * stride + q * bytes) / scale),
    );
  };
  const node = gltf.nodes.find((n) => n.name === name) ?? gltf.nodes[0];
  if (node.matrix || node.rotation || node.scale || node.translation)
    throw new Error(`${name}: apply the node transform before export`);
  return gltf.meshes[node.mesh].primitives.flatMap((part) => {
    const at = read(part.attributes.POSITION);
    const paint = part.attributes.COLOR_0 === undefined ? null : read(part.attributes.COLOR_0);
    const corners = read(part.indices).map(([v]) => ({ at: at[v], paint: paint?.[v] ?? [0.8, 0.75, 0.65] }));
    return Array.from({ length: corners.length / 3 }, (_, k) => corners.slice(3 * k, 3 * k + 3));
  });
}

function silhouette(tris) {
  // Babylon loads glTF with x mirrored.
  let [x0, x1, z0, z1, top] = [Infinity, -Infinity, Infinity, -Infinity, 0];
  for (const { at } of tris.flat()) {
    x0 = Math.min(x0, -at[0]);
    x1 = Math.max(x1, -at[0]);
    z0 = Math.min(z0, at[2]);
    z1 = Math.max(z1, at[2]);
    top = Math.max(top, at[1]);
  }
  const cell = Math.max(x1 - x0, z1 - z0) / CELLS;
  const nx = Math.max(1, Math.round((x1 - x0) / cell)),
    nz = Math.max(1, Math.round((z1 - z0) / cell));
  const fx = nx * FINE,
    fz = nz * FINE;
  // The highest surface over each fine sample.
  const heights = new Float32Array(fx * fz).fill(-1);
  const paints = [];
  for (const [a, b, c] of tris) {
    const span = (p, q) => Math.hypot(p.at[0] - q.at[0], p.at[2] - q.at[2]);
    const longest = Math.max(span(a, b), span(a, c), span(b, c));
    const steps = Math.min(120, Math.max(1, Math.ceil((longest / (cell / FINE)) * 1.6)));
    for (let i = 0; i <= steps; i++)
      for (let j = 0; j <= steps - i; j++) {
        const u = i / steps,
          v = j / steps,
          w = 1 - u - v;
        const mix = (key, q) => a[key][q] * w + b[key][q] * u + c[key][q] * v;
        const y = mix('at', 1);
        const k = clampCell((mix('at', 2) - z0) / (z1 - z0), fz) * fx + clampCell((-mix('at', 0) - x0) / (x1 - x0), fx);
        if (y <= heights[k]) continue;
        heights[k] = y;
        paints[k] = [0, 1, 2].map((q) => mix('paint', q));
      }
  }
  const cells = [];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const found = [];
      for (let a = 0; a < FINE; a++)
        for (let b = 0; b < FINE; b++) {
          const k = (j * FINE + b) * fx + i * FINE + a;
          if (heights[k] > 0) found.push({ height: heights[k], paint: paints[k] });
        }
      if (found.length < FINE * FINE * 0.3) continue;
      found.sort((a, b) => a.height - b.height);
      const { height } = found[Math.floor(found.length * 0.62)];
      if (height < 0.6) continue;
      const [r, g, b] = [0, 1, 2].map((q) => display(found.reduce((s, e) => s + e.paint[q], 0) / found.length));
      cells.push(i, j, tenth(height), (r << 16) | (g << 8) | b);
    }
  // A spire is thinner than a cell, so its place and height are kept on their own.
  const peak = heights.indexOf(Math.max(...heights));
  return {
    x: tenth(x0),
    z: tenth(z0),
    cell: tenth((x1 - x0) / nx),
    deep: tenth((z1 - z0) / nz),
    peak: [
      tenth(x0 + (((peak % fx) + 0.5) / fx) * (x1 - x0)),
      tenth(z0 + ((Math.floor(peak / fx) + 0.5) / fz) * (z1 - z0)),
      tenth(top),
    ],
    cells,
  };
}

const names = readdirSync(models)
  .filter((f) => f.endsWith('.glb'))
  .map((f) => f.slice(0, -4))
  .sort();
const all = Object.fromEntries(
  names.map((name) => [name, silhouette(triangles(readFileSync(new URL(`${name}.glb`, models)), name))]),
);
writeFileSync(output, JSON.stringify(all) + '\n');
console.log(`${names.length} silhouettes written`);
