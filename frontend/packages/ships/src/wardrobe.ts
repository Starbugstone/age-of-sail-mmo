import { unpack } from '@aos/contracts';
import { joint } from './figure';
import type { Outfit } from './crewCast';

/** Interleaved exactly as the GPU reads it: position, normal, UV, joints and dye. */
export const VERTEX_BYTES = 28;
/** Joint number that marks a vertex of a worked line instead of a figure. */
export const LINE_JOINT = 255;

interface Garment {
  readonly vertices: Uint8Array;
  readonly indices: Uint16Array;
}
export type Wardrobe = ReadonlyMap<string, Garment>;

/** The export has one fixed layout, so a full glTF loader would only undo its packing. */
export function readWardrobe(file: ArrayBuffer): Wardrobe {
  const view = new DataView(file);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('The crew wardrobe is not a GLB');
  const head = view.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, head))) as {
    meshes: { name: string; primitives: [{ attributes: { POSITION: number }; indices: number }] }[];
    accessors: { bufferView: number }[];
    bufferViews: { byteOffset: number; byteLength: number; byteStride?: number }[];
  };
  const start = 28 + head;
  const parts = new Map<string, Garment>();
  for (const mesh of doc.meshes) {
    const [{ attributes, indices }] = mesh.primitives;
    const v = doc.bufferViews[doc.accessors[attributes.POSITION]!.bufferView]!;
    const i = doc.bufferViews[doc.accessors[indices]!.bufferView]!;
    if (v.byteStride !== VERTEX_BYTES) throw new Error(`Unexpected vertex layout in ${mesh.name}`);
    parts.set(mesh.name, {
      vertices: new Uint8Array(file, start + v.byteOffset, v.byteLength),
      indices: new Uint16Array(file, start + i.byteOffset, i.byteLength / 2),
    });
  }
  return parts;
}

const cache = new Map<string, Promise<Wardrobe>>();
/** One download serves every ship in sight. */
export function loadWardrobe(url: string): Promise<Wardrobe> {
  let wardrobe = cache.get(url);
  if (!wardrobe) {
    wardrobe = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error(`Crew wardrobe: HTTP ${response.status}`);
      return readWardrobe(await unpack(await response.arrayBuffer()));
    });
    wardrobe.catch(() => cache.delete(url));
    cache.set(url, wardrobe);
  }
  return wardrobe;
}

const LIMBS = ['clavicle', 'upper', 'thigh', 'shin', 'fore'].flatMap((bone) =>
  (['L', 'R'] as const).map((side) => joint(`${bone}${side}` as 'foreL')),
);
const TRUNK = ['pelvis', 'spine', 'chest'].map((bone) => joint(bone as 'pelvis'));
const HEAD = joint('head');
// The atlas holds a second, older face one quarter of its height above the first.
const FACE_LEFT = 0.75 * 65535,
  FACE_TOP = 0.25 * 65535,
  FACE_END = 0.5 * 65535;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Fit a modelled vertex to its wearer. Heights are those of the standing figure. */
function tailor(p: Float32Array, n: Int8Array, bone: number, who: Outfit) {
  const trunk = TRUNK.includes(bone);
  if (trunk || LIMBS.includes(bone)) {
    const out = (who.girth - 1) * (trunk ? 0.2 : 0.1);
    p[0]! += (out * n[0]!) / 127;
    p[2]! += (out * n[2]!) / 127;
    if (trunk) p[2]! += who.belly * Math.exp(-(((p[1]! - 1.07) / 0.12) ** 2)) * smooth(0.02, 0.13, p[2]!);
  }
  if (!who.female) return;
  if (bone === HEAD) {
    // A narrower jaw and a finer nose under the same brow.
    const jaw = (1 - smooth(1.464, 1.551, p[1]!)) * smooth(0.015, 0.086, p[2]!);
    const nose = (1 - smooth(0.011, 0.028, Math.abs(p[1]! - 1.528))) * smooth(0.111, 0.143, p[2]!);
    p[0]! *= 1 - 0.145 * jaw - 0.08 * nose;
    p[1]! += 0.015 * jaw;
    p[2]! -= 0.0105 * jaw + 0.013 * nose;
  } else if (trunk) {
    const fitted = smooth(0.8, 1.0, p[1]!) * (1 - smooth(1.2, 1.34, p[1]!));
    p[0]! *= 1 - 0.1 * fitted;
    p[2]! += 0.024 * smooth(0.05, 0.13, p[2]!) * (1 - smooth(0, 0.15, Math.abs(p[1]! - 1.22)));
  }
}

export interface Muster {
  readonly vertices: Uint8Array;
  readonly indices: Uint32Array;
}

/** Sew the whole watch and its lines into one mesh. Each vertex carries its wearer's row. */
export function musterCrew(
  wardrobe: Wardrobe,
  outfits: readonly Outfit[],
  far: boolean,
  lines: readonly number[],
  rope: readonly number[],
): Muster {
  const garments = outfits.map((who) =>
    who.parts.map((name) => {
      const part = wardrobe.get(far ? `${name} far` : name);
      if (!part) throw new Error(`Missing ${name} in the crew wardrobe`);
      return part;
    }),
  );
  const RINGS = 16,
    SIDES = far ? 3 : 5;
  const all = garments.flat();
  const vertexCount =
    all.reduce((n, g) => n + g.vertices.byteLength / VERTEX_BYTES, 0) + lines.length * RINGS * (SIDES + 1);
  const indexCount = all.reduce((n, g) => n + g.indices.length, 0) + lines.length * (RINGS - 1) * SIDES * 6;
  const vertices = new Uint8Array(vertexCount * VERTEX_BYTES);
  const view = new DataView(vertices.buffer);
  const indices = new Uint32Array(indexCount);
  const p = new Float32Array(3),
    n = new Int8Array(3);
  let base = 0,
    next = 0;
  garments.forEach((parts, row) => {
    const who = outfits[row]!;
    for (const part of parts) {
      vertices.set(part.vertices, base * VERTEX_BYTES);
      const count = part.vertices.byteLength / VERTEX_BYTES;
      for (let i = 0; i < count; i++) {
        const o = (base + i) * VERTEX_BYTES;
        const heavier = vertices[o + 22]! < 128 ? vertices[o + 21]! : vertices[o + 20]!;
        for (let k = 0; k < 3; k++) {
          p[k] = view.getFloat32(o + 4 * k, true);
          n[k] = view.getInt8(o + 12 + k);
        }
        tailor(p, n, heavier, who);
        for (let k = 0; k < 3; k++) view.setFloat32(o + 4 * k, p[k]!, true);
        if (who.weathered && heavier === HEAD) {
          const u = view.getUint16(o + 16, true),
            v = view.getUint16(o + 18, true);
          if (u >= FACE_LEFT && v >= FACE_TOP && v <= FACE_END) view.setUint16(o + 18, v - FACE_TOP, true);
        }
        vertices[o + 26] = row;
      }
      for (const k of part.indices) indices[next++] = base + k;
      base += count;
    }
  });
  const [l, b, r, t] = rope as [number, number, number, number];
  for (const row of lines) {
    for (let k = 0; k < RINGS; k++) {
      for (let j = 0; j <= SIDES; j++) {
        const o = (base + k * (SIDES + 1) + j) * VERTEX_BYTES;
        view.setFloat32(o, (2 * Math.PI * j) / SIDES, true);
        view.setFloat32(o + 4, k, true);
        view.setUint16(o + 16, 65535 * (l + ((r - l) * j) / SIDES), true);
        // The lay repeats back and forth between neighbouring rings.
        view.setUint16(o + 18, 65535 * (1 - (k % 2 ? t : b)), true);
        vertices[o + 20] = vertices[o + 21] = LINE_JOINT;
        vertices[o + 25] = 230;
        vertices[o + 26] = row;
      }
      if (!k) continue;
      for (let j = 0; j < SIDES; j++) {
        const a = base + (k - 1) * (SIDES + 1) + j,
          c = a + SIDES + 1;
        for (const corner of [a, c, a + 1, a + 1, c, c + 1]) indices[next++] = corner;
      }
    }
    base += RINGS * (SIDES + 1);
  }
  return { vertices, indices };
}
