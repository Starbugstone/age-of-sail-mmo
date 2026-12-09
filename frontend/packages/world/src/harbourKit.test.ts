import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import quays from '@shared/data/world/harbour-quays.json';
import manifest from '@shared/data/world/lab-region/manifest.json';
import { ElevationField, type Region } from './field';
import { harbourLayouts, type HarbourPart } from './harbourLayout';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { IGLTF } from '@babylonjs/loaders/glTF/2.0/glTFLoaderInterfaces';
import { expect, it } from 'vitest';

const file = readFileSync('apps/ocean-lab/public/assets/world/harbour-kit.glb');
const gltf = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as IGLTF;
const tolerance = 0.0001; // metres

function accessor(index: number, packedStride: number) {
  const acc = gltf.accessors![index]!;
  const view = gltf.bufferViews![acc.bufferView!]!;
  const start = 28 + file.readUInt32LE(12) + (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  return (i: number) => start + i * (view.byteStride ?? packedStride);
}

function triangle(a: Vector3, b: Vector3, c: Vector3) {
  const edges = [b.subtract(a), c.subtract(b), a.subtract(c)];
  const normal = Vector3.Cross(edges[0]!, edges[1]!).normalize();
  const min = Vector3.Minimize(a, Vector3.Minimize(b, c));
  const max = Vector3.Maximize(a, Vector3.Maximize(b, c));
  return {
    points: [a, b, c] as const,
    min,
    max,
    offset: Vector3.Dot(normal, a),
    normal,
    axes: edges.map((e) => Vector3.Cross(normal, e).normalize()),
  };
}

type Triangle = ReturnType<typeof triangle>;

function overlaps(a: Triangle, b: Triangle) {
  if (
    a.max.y < b.min.y - tolerance ||
    b.max.y < a.min.y - tolerance ||
    a.max.z < b.min.z - tolerance ||
    b.max.z < a.min.z - tolerance
  )
    return false;
  if (b.points.some((p) => Math.abs(Vector3.Dot(p, a.normal) - a.offset) > tolerance)) return false;
  // Separating axes in the shared plane. Touching at a corner or along a seam is valid.
  for (const axis of [...a.axes, ...b.axes]) {
    const u = a.points.map((p) => Vector3.Dot(p, axis));
    const v = b.points.map((p) => Vector3.Dot(p, axis));
    if (Math.min(Math.max(...u), Math.max(...v)) - Math.max(Math.min(...u), Math.min(...v)) <= tolerance) return false;
  }
  return true;
}

const kit = new Map<string, Triangle[]>();
for (const mesh of gltf.meshes!) {
  const faces: Triangle[] = [];
  for (const primitive of mesh.primitives) {
    const indices = gltf.accessors![primitive.indices!]!;
    const indexSize = Number(indices.componentType) === 5125 ? 4 : 2;
    const indexAt = accessor(primitive.indices!, indexSize);
    const vertexAt = accessor(primitive.attributes.POSITION!, 12);
    const vertex = (i: number) => {
      const o = vertexAt(file.readUIntLE(indexAt(i), indexSize));
      return new Vector3(file.readFloatLE(o), file.readFloatLE(o + 4), file.readFloatLE(o + 8));
    };
    for (let i = 0; i < indices.count; i += 3) {
      const face = triangle(vertex(i), vertex(i + 1), vertex(i + 2));
      if (!face.normal.lengthSquared()) continue;
      faces.push(face);
    }
  }
  kit.set(mesh.name!, faces);
}

interface Piece {
  name: string;
  faces: Triangle[];
}

function conflicts(pieces: Piece[]) {
  const faces = pieces.flatMap(({ name, faces }) => faces.map((face) => ({ name, face })));
  faces.sort((a, b) => a.face.min.x - b.face.min.x);
  const hits = new Map<string, number>();
  for (let i = 0; i < faces.length; i++) {
    const a = faces[i]!;
    for (let j = i + 1; j < faces.length; j++) {
      const b = faces[j]!;
      if (b.face.min.x > a.face.max.x + tolerance) break;
      if (overlaps(a.face, b.face)) {
        const pair = [a.name, b.name].sort().join(' / ');
        hits.set(pair, (hits.get(pair) ?? 0) + 1);
      }
    }
  }
  return Object.fromEntries(hits);
}

it.each([...kit.keys()])('%s has no overlapping coplanar faces', (name) => {
  expect(conflicts([{ name, faces: kit.get(name)! }])).toEqual({});
});

it.each(quays)('$id quay paving matches its obstruction footprint', (quay) => {
  const deck = kit.get(quay.id + '-quay-0')!.filter(({ points }) => points.every((p) => Math.abs(p.y) < tolerance));
  let area = 0;
  for (const { points } of deck) {
    const [a, b, c] = points;
    area += Vector3.Cross(b.subtract(a), c.subtract(a)).length() / 2;
  }
  const ends = deck.flatMap(({ points }) => points.map((p) => p.z));
  expect(Math.min(...ends)).toBeCloseTo(quay.seawardEnd);
  expect(Math.max(...ends)).toBeCloseTo(quay.inlandEnd);
  const wings = quay.yard ? (quay.yard.width - quay.width) * (quay.yard.inlandEnd - quay.yard.seawardEnd) : 0;
  expect(area).toBeCloseTo((quay.inlandEnd - quay.seawardEnd) * quay.width + wings);
});

function place(part: HarbourPart, point: Vector3) {
  const x = point.x * part.width,
    z = point.z * part.length;
  const cos = Math.cos(part.angle),
    sin = Math.sin(part.angle);
  return new Vector3(part.x + cos * x + sin * z, part.y + point.y, part.z - sin * x + cos * z);
}

const archive = gunzipSync(
  readFileSync(new URL('../../../../shared/data/world/lab-region/tiles.bin', import.meta.url)),
);
const field = new ElevationField(manifest as Region, Uint8Array.from(archive).buffer);
for (const { port, parts } of harbourLayouts(manifest.regionId, field)) {
  it.each([0, 1, 2])(port.name + ' assembled LOD %i has no overlapping coplanar faces', (lod) => {
    const placed = parts
      .filter((p) => p.maxLod >= lod)
      .map((part, i) => {
        const faces = kit.get(part.kind + '-' + lod) ?? kit.get(part.kind + '-0')!;
        return {
          name: part.kind + ' ' + i,
          faces: faces.map(({ points: [a, b, c] }) => triangle(place(part, a), place(part, b), place(part, c))),
        };
      });
    expect(conflicts(placed)).toEqual({});
  });
}

it('exports shaded masonry at grade and full pigment above the contact band at each house LOD', () => {
  for (const mesh of gltf.meshes!.filter((m) => m.name?.startsWith('white-house-') || m.name === 'terrace-0')) {
    const attr = mesh.primitives[0]!.attributes;
    const colour = gltf.accessors![attr.COLOR_0!]!;
    expect(colour.normalized).toBe(true);
    expect(colour.componentType).toBe(5123);
    const pos = accessor(attr.POSITION!, 12),
      tint = accessor(attr.COLOR_0!, 8);
    let darkFoot = false,
      paleTop = false;
    for (let i = 0; i < colour.count; i++) {
      const y = file.readFloatLE(pos(i) + 4);
      const red = file.readUInt16LE(tint(i)) / 65535;
      darkFoot ||= y < 0 && red < 0.78;
      paleTop ||= (mesh.name === 'terrace-0' ? y >= -0.01 : y >= 2.1) && red > 0.98;
    }
    expect(darkFoot, mesh.name).toBe(true);
    expect(paleTop, mesh.name).toBe(true);
  }
});
