/**
 * A reader for the binary glTF files the wildlife models arrive in (docs/wildlife.md §9.7). It reads
 * what that contract allows and nothing else: one buffer, plain or sparse accessors, meshes, morph
 * targets and node names. It has no Babylon in it, so the same code checks an asset in a unit test
 * and loads it in the browser. Materials, images, skins and animations are never looked at.
 */

export interface GlbPrimitive {
  readonly attributes: Readonly<Record<string, number>>;
  readonly indices?: number;
  readonly mode?: number;
  readonly targets?: readonly Readonly<Record<string, number>>[];
}

export interface GlbMesh {
  readonly name?: string;
  readonly primitives: readonly GlbPrimitive[];
  readonly extras?: { readonly targetNames?: readonly string[] };
}

export interface GlbNode {
  readonly name?: string;
  readonly mesh?: number;
  readonly children?: readonly number[];
  readonly translation?: readonly number[];
  readonly rotation?: readonly number[];
  readonly scale?: readonly number[];
  readonly matrix?: readonly number[];
}

interface View {
  readonly buffer?: number;
  readonly byteOffset?: number;
  readonly byteLength: number;
  readonly byteStride?: number;
}

interface Accessor {
  readonly bufferView?: number;
  readonly byteOffset?: number;
  readonly componentType: number;
  readonly normalized?: boolean;
  readonly count: number;
  readonly type: string;
  readonly sparse?: {
    readonly count: number;
    readonly indices: { readonly bufferView: number; readonly byteOffset?: number; readonly componentType: number };
    readonly values: { readonly bufferView: number; readonly byteOffset?: number };
  };
}

export interface GlbJson {
  readonly asset?: { readonly version?: string };
  readonly extensionsRequired?: readonly string[];
  readonly extensionsUsed?: readonly string[];
  readonly bufferViews?: readonly View[];
  readonly accessors?: readonly Accessor[];
  readonly meshes?: readonly GlbMesh[];
  readonly nodes?: readonly GlbNode[];
}

const MAGIC = 0x46546c67,
  CHUNK_JSON = 0x4e4f534a,
  CHUNK_BIN = 0x004e4942;
const WIDTH: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
/** Bytes per component, and what a normalised integer divides by. */
const BYTES: Readonly<Record<number, number>> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const UNIT: Readonly<Record<number, number>> = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

export class Glb {
  private constructor(
    readonly json: GlbJson,
    private readonly bin: DataView,
  ) {}

  /** Throws with a reason when the bytes are not a version 2 glb with a JSON chunk. */
  static parse(bytes: ArrayBuffer | Uint8Array): Glb {
    const data =
      bytes instanceof Uint8Array
        ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : new DataView(bytes);
    if (data.byteLength < 20 || data.getUint32(0, true) !== MAGIC) throw new Error('not a glb file');
    if (data.getUint32(4, true) !== 2) throw new Error('not glTF version 2');
    const end = Math.min(data.getUint32(8, true), data.byteLength);
    let json: GlbJson | undefined;
    let bin: DataView = new DataView(new ArrayBuffer(0));
    for (let at = 12; at + 8 <= end;) {
      const length = data.getUint32(at, true),
        kind = data.getUint32(at + 4, true);
      const start = at + 8;
      if (start + length > end) throw new Error('a glb chunk runs past the end of the file');
      if (kind === CHUNK_JSON) {
        const text = new TextDecoder().decode(new Uint8Array(data.buffer, data.byteOffset + start, length));
        json = JSON.parse(text) as GlbJson;
      } else if (kind === CHUNK_BIN) bin = new DataView(data.buffer, data.byteOffset + start, length);
      at = start + length + ((4 - (length % 4)) % 4);
    }
    if (!json) throw new Error('the glb has no JSON chunk');
    return new Glb(json, bin);
  }

  /** Components per element of an accessor: 3 for a VEC3. */
  width(accessor: number): number {
    return WIDTH[this.accessor(accessor).type] ?? 0;
  }

  count(accessor: number): number {
    return this.accessor(accessor).count;
  }

  /** An accessor's values as floats, with normalised integers scaled to 0–1 or −1–1 and sparse values applied. */
  floats(accessor: number): Float32Array {
    const a = this.accessor(accessor);
    const width = WIDTH[a.type];
    if (!width) throw new Error(`accessor ${accessor} has the unsupported type ${a.type}`);
    const out = new Float32Array(a.count * width);
    if (a.bufferView !== undefined)
      this.read(out, a.bufferView, a.byteOffset ?? 0, a.componentType, a.count, width, !!a.normalized);
    if (a.sparse) {
      const { count, indices, values } = a.sparse;
      const at = new Float32Array(count);
      this.read(at, indices.bufferView, indices.byteOffset ?? 0, indices.componentType, count, 1, false);
      const changed = new Float32Array(count * width);
      this.read(changed, values.bufferView, values.byteOffset ?? 0, a.componentType, count, width, !!a.normalized);
      for (let i = 0; i < count; i++) {
        const target = at[i]!;
        if (target >= a.count) throw new Error(`accessor ${accessor} has a sparse index past its end`);
        for (let c = 0; c < width; c++) out[target * width + c] = changed[i * width + c]!;
      }
    }
    return out;
  }

  /** An index accessor's values. */
  indices(accessor: number): Uint32Array {
    const a = this.accessor(accessor);
    if (a.type !== 'SCALAR' || a.bufferView === undefined || a.componentType === 5126)
      throw new Error(`accessor ${accessor} is not an index list`);
    const values = new Float32Array(a.count);
    this.read(values, a.bufferView, a.byteOffset ?? 0, a.componentType, a.count, 1, false);
    return Uint32Array.from(values);
  }

  private accessor(index: number): Accessor {
    const a = this.json.accessors?.[index];
    if (!a) throw new Error(`the glb has no accessor ${index}`);
    return a;
  }

  private read(
    out: Float32Array,
    viewIndex: number,
    offset: number,
    componentType: number,
    count: number,
    width: number,
    normalized: boolean,
  ): void {
    const view = this.json.bufferViews?.[viewIndex];
    if (!view) throw new Error(`the glb has no buffer view ${viewIndex}`);
    if ((view.buffer ?? 0) !== 0) throw new Error('the glb uses more than one buffer');
    const size = BYTES[componentType];
    if (!size) throw new Error(`unsupported component type ${componentType}`);
    const stride = view.byteStride ?? size * width;
    const start = (view.byteOffset ?? 0) + offset;
    if (count > 0 && start + stride * (count - 1) + size * width > this.bin.byteLength)
      throw new Error('an accessor runs past the end of the binary chunk');
    const scale = normalized ? 1 / (UNIT[componentType] ?? 1) : 1;
    const { bin } = this;
    for (let i = 0; i < count; i++)
      for (let c = 0; c < width; c++) {
        const at = start + i * stride + c * size;
        let value: number;
        if (componentType === 5126) value = bin.getFloat32(at, true);
        else if (componentType === 5125) value = bin.getUint32(at, true);
        else if (componentType === 5123) value = bin.getUint16(at, true);
        else if (componentType === 5122) value = bin.getInt16(at, true);
        else if (componentType === 5121) value = bin.getUint8(at);
        else value = bin.getInt8(at);
        // A signed normalised value never goes below -1 (glTF 2.0, accessor data types).
        out[i * width + c] = normalized ? Math.max(-1, value * scale) : value;
      }
  }
}

/** One piece of a glb under construction: the bytes of a buffer view. */
interface Piece {
  readonly bytes: Uint8Array;
}

/**
 * Writes a glb. The game never writes one: this builds files in the contract's form for the tests
 * and for the turntable, from data the tests already trust.
 */
export class GlbWriter {
  private readonly pieces: Piece[] = [];
  private readonly views: View[] = [];
  private readonly accessors: Accessor[] = [];
  private length = 0;
  readonly meshes: GlbMesh[] = [];
  readonly nodes: GlbNode[] = [];

  /** Adds float data and returns its accessor. `width` 1 is a SCALAR, 3 a VEC3. */
  floats(values: ArrayLike<number>, width: number): number {
    const data = Float32Array.from(values);
    const type = Object.keys(WIDTH).find((name) => WIDTH[name] === width)!;
    const extra: { min?: number[]; max?: number[] } = {};
    if (width === 3) {
      extra.min = [Infinity, Infinity, Infinity];
      extra.max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < data.length; i++) {
        extra.min[i % 3] = Math.min(extra.min[i % 3]!, data[i]!);
        extra.max[i % 3] = Math.max(extra.max[i % 3]!, data[i]!);
      }
    }
    return this.accessor(new Uint8Array(data.buffer), {
      componentType: 5126,
      count: data.length / width,
      type,
      ...extra,
    });
  }

  indices(values: ArrayLike<number>): number {
    const data = Uint16Array.from(values);
    return this.accessor(new Uint8Array(data.buffer), { componentType: 5123, count: data.length, type: 'SCALAR' });
  }

  private accessor(bytes: Uint8Array, fields: Omit<Accessor, 'bufferView'> & object): number {
    this.views.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength });
    this.pieces.push({ bytes });
    this.length += bytes.byteLength + ((4 - (bytes.byteLength % 4)) % 4);
    this.accessors.push({ bufferView: this.views.length - 1, ...fields });
    return this.accessors.length - 1;
  }

  finish(extra: Partial<GlbJson> = {}): Uint8Array {
    const json: GlbJson & { buffers: { byteLength: number }[]; scenes: { nodes: number[] }[]; scene: number } = {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: this.nodes.map((_, i) => i) }],
      nodes: this.nodes,
      meshes: this.meshes,
      accessors: this.accessors,
      bufferViews: this.views,
      buffers: [{ byteLength: this.length }],
      ...extra,
    };
    let text = new TextEncoder().encode(JSON.stringify(json));
    if (text.byteLength % 4) {
      const padded = new Uint8Array(text.byteLength + 4 - (text.byteLength % 4)).fill(0x20);
      padded.set(text);
      text = padded;
    }
    const total = 12 + 8 + text.byteLength + 8 + this.length;
    const out = new Uint8Array(total);
    const view = new DataView(out.buffer);
    view.setUint32(0, MAGIC, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, total, true);
    view.setUint32(12, text.byteLength, true);
    view.setUint32(16, CHUNK_JSON, true);
    out.set(text, 20);
    let at = 20 + text.byteLength;
    view.setUint32(at, this.length, true);
    view.setUint32(at + 4, CHUNK_BIN, true);
    at += 8;
    for (const piece of this.pieces) {
      out.set(piece.bytes, at);
      at += piece.bytes.byteLength + ((4 - (piece.bytes.byteLength % 4)) % 4);
    }
    return out;
  }
}
