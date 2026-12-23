import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { plasterCoat } from '../atlas/facadePaint';

// Nothing here loads Babylon: the terrain worker builds whole towns with the same code.
type Point = [number, number, number];
export const tau = Math.PI * 2;

/** The buffers of one batch, ready for `masonryMesh` or for a transfer out of a worker. */
export type MasonryData = Pick<VertexData, 'positions' | 'indices' | 'normals' | 'colors' | 'uvs'>;

/** The same buffers packed for a transfer: signed-byte normals, byte colours. */
export interface PackedMasonry {
  positions: Float32Array;
  indices: Uint16Array | Uint32Array;
  normals: Int8Array;
  colors: Uint8Array;
  uvs: Float32Array;
  /** Quads up to the end of each part. */
  quads: number[];
}

/** Batch the whole town by material. No scene nodes or draw calls per paving stone. */
export class Masonry {
  private positions: number[] = [];
  private colors: number[] = [];
  private normals: number[] = [];
  private uv: number[] = [];
  /** Sparse: quad number, then a shade for each of its four corners. */
  private ramps: number[] = [];
  /** What is painted on each quad: see `atlas/facadePaint.ts`. */
  private coats: number[] = [];
  /** The coat of the quads drawn from here on. 255 is bare limewash. */
  coat = 255;
  /** First of the two quads of every window and door, for whoever lights them. */
  readonly openings: number[] = [];

  /** Place a group of details on a different facade without adding scene nodes. */
  place(x: number, z: number, yaw: number, draw: () => void, elevation = 0) {
    const start = this.positions.length;
    const normalStart = this.normals.length;
    draw();
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    for (let i = start; i < this.positions.length; i += 3) {
      const px = this.positions[i]!,
        pz = this.positions[i + 2]!;
      this.positions[i] = x + c * px + s * pz;
      if (elevation) this.positions[i + 1] = this.positions[i + 1]! + elevation;
      this.positions[i + 2] = z - s * px + c * pz;
    }
    for (let i = normalStart; i < this.normals.length; i += 3) {
      const nx = this.normals[i]!,
        nz = this.normals[i + 2]!;
      this.normals[i] = c * nx + s * nz;
      this.normals[i + 2] = -s * nx + c * nz;
    }
  }

  /** `ramp` shades the four corners separately: occlusion painted into the colours,
   * which costs nothing when the town is drawn. */
  face(color: number, a: Point, b: Point, c: Point, d: Point, shade = 1, ramp?: readonly number[]) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2];
    const ex = c[0] - a[0],
      ey = c[1] - a[1],
      ez = c[2] - a[2];
    // Babylon left-handed winding.
    const nx = ey * dz - ez * dy,
      ny = ez * dx - ex * dz,
      nz = ex * dy - ey * dx;
    const length = Math.hypot(nx, ny, nz) || 1;
    const r = ((color >> 16) * shade) / 255,
      g = (((color >> 8) & 255) * shade) / 255,
      blue = ((color & 255) * shade) / 255;
    // A slope that falls along x carries its courses along z.
    const lies = Math.abs(ny) > Math.max(Math.abs(nx), Math.abs(nz));
    const u = Math.abs(nx) > Math.abs(nz) ? 2 : 0;
    const v = lies ? (u ? 0 : 2) : 1;
    this.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    this.uv.push(a[u] / 4, a[v] / 4, b[u] / 4, b[v] / 4, c[u] / 4, c[v] / 4, d[u] / 4, d[v] / 4);
    // Keep a single colour and normal per quad until the final buffers are allocated.
    if (ramp) this.ramps.push(this.colors.length / 3, ramp[0]!, ramp[1]!, ramp[2]!, ramp[3]!);
    this.colors.push(r, g, blue);
    this.normals.push(nx / length, ny / length, nz / length);
    this.coats.push(this.coat);
  }

  /** A quad whose picture runs from bay `span[0]`, floor `span[1]` to bay `span[2]`, floor `span[3]`. */
  bays(
    color: number,
    a: Point,
    b: Point,
    c: Point,
    d: Point,
    span: readonly [number, number, number, number],
    coat: number,
    shade = 1,
    ramp?: readonly number[],
  ) {
    this.face(color, a, b, c, d, shade, ramp);
    const [left, low, right, high] = span;
    this.uv.splice(-8, 8, left, low, right, low, right, high, left, high);
    this.coats[this.coats.length - 1] = coat;
  }

  /** Paint something else on a quad already drawn. */
  recoat(quad: number, coat: number) {
    this.coats[quad] = coat;
  }

  /** Plaster on the upright quads drawn since quad `from`. Their picture then starts at the
   * edge of the wall, so that the shader knows how far a corner is. */
  plaster(from: number) {
    for (let quad = from; quad < this.quads; quad++) {
      if (Math.abs(this.normals[quad * 3 + 1]!) > 0.5) continue;
      const p = this.positions,
        at = quad * 12;
      const width = Math.hypot(p[at + 3]! - p[at]!, p[at + 5]! - p[at + 2]!);
      for (let corner = 0; corner < 4; corner++)
        this.uv[quad * 8 + corner * 2] = corner === 1 || corner === 2 ? width / 4 : 0;
      this.coats[quad] = plasterCoat(width);
    }
  }

  /** Give the larger bare walls and slopes drawn since quad `from` the stone or tiles they are
   * built of. Joinery, trim and dark openings are smaller or darker and stay as they are. */
  clad(from: number, wall: (color: number) => number, slope: (color: number) => number) {
    for (let quad = from; quad < this.quads; quad++) {
      const p = this.positions,
        at = quad * 12,
        k = quad * 3;
      const [r, g, b] = [this.colors[k]!, this.colors[k + 1]!, this.colors[k + 2]!];
      if (this.coats[quad] !== 255 || r + g + b < 0.95) continue;
      const side = (i: number, j: number) =>
        Math.hypot(p[at + i]! - p[at + j]!, p[at + i + 1]! - p[at + j + 1]!, p[at + i + 2]! - p[at + j + 2]!);
      if (Math.max(side(0, 3), side(6, 9)) < 1 || side(3, 6) < 1) continue;
      const color = (Math.min(255, r * 255) << 16) | (Math.min(255, g * 255) << 8) | Math.min(255, b * 255);
      const up = this.normals[k + 1]!;
      if (Math.abs(up) < 0.3) this.coats[quad] = wall(color);
      else if (up > 0.5 && up < 0.985) this.coats[quad] = slope(color);
    }
  }

  box(color: number, x: number, y: number, z: number, w: number, h: number, l: number, shade = 1) {
    const u = x - w / 2,
      v = x + w / 2,
      b = y - h / 2,
      t = y + h / 2,
      f = z - l / 2,
      k = z + l / 2;
    this.face(color, [u, b, f], [v, b, f], [v, t, f], [u, t, f], shade);
    this.face(color, [v, b, k], [u, b, k], [u, t, k], [v, t, k], shade);
    this.face(color, [u, t, f], [v, t, f], [v, t, k], [u, t, k], shade);
    this.face(color, [u, b, k], [v, b, k], [v, b, f], [u, b, f], shade);
    this.face(color, [u, b, k], [u, b, f], [u, t, f], [u, t, k], shade);
    this.face(color, [v, b, f], [v, b, k], [v, t, k], [v, t, f], shade);
  }

  /** Four walls and a lid, split at each rung `[height, shade]` from the ground up.
   * A wall can then darken at its foot and under its eave without a second surface. */
  walls(
    color: number,
    x: number,
    z: number,
    w: number,
    l: number,
    rungs: readonly (readonly [number, number])[],
    shade = 1,
  ) {
    const u = x - w / 2,
      v = x + w / 2,
      f = z - l / 2,
      k = z + l / 2;
    for (let i = 1; i < rungs.length; i++) {
      const [b, low] = rungs[i - 1]!,
        [t, high] = rungs[i]!;
      const ramp = [low, low, high, high];
      this.face(color, [u, b, f], [v, b, f], [v, t, f], [u, t, f], shade, ramp);
      this.face(color, [v, b, k], [u, b, k], [u, t, k], [v, t, k], shade, ramp);
      this.face(color, [u, b, k], [u, b, f], [u, t, f], [u, t, k], shade, ramp);
      this.face(color, [v, b, f], [v, b, k], [v, t, k], [v, t, f], shade, ramp);
    }
    const t = rungs.at(-1)![0];
    this.face(color, [u, t, f], [v, t, f], [v, t, k], [u, t, k], shade);
  }

  /** Turn a profile from bottom to top. Successive radii form steps, lips or a dome.
   * `ramp` gives each point of the profile its own shade. */
  turn(
    color: number,
    x: number,
    z: number,
    profile: [number, number][],
    sides = 12,
    shade = 1,
    ramp?: readonly number[],
  ) {
    const point = (angle: number, [y, r]: [number, number]): Point => [
      x + Math.cos(angle) * r,
      y,
      z + Math.sin(angle) * r,
    ];
    for (let i = 0; i < sides; i++) {
      const a = (i * tau) / sides,
        b = ((i + 1) * tau) / sides;
      for (let n = 1; n < profile.length; n++) {
        const lower = profile[n - 1]!,
          upper = profile[n]!;
        const shades = ramp && [ramp[n - 1]!, ramp[n - 1]!, ramp[n]!, ramp[n]!];
        this.face(color, point(a, lower), point(b, lower), point(b, upper), point(a, upper), shade, shades);
      }
    }
  }

  /** Lamplight behind the openings drawn since quad `from`: a copy of each chosen one goes
   * into `glass`, a hand's breadth in front of the dark one. */
  light(from: number, glass: Masonry, color: number, chosen: (n: number) => boolean) {
    for (const [n, first] of this.openings.entries()) {
      if (first < from || !chosen(n)) continue;
      for (const quad of [first, first + 1]) {
        const corner = (i: number): Point => {
          const at = 3 * (4 * quad + i);
          return [0, 1, 2].map((k) => this.positions[at + k]! + 0.09 * this.normals[3 * quad + k]!) as Point;
        };
        glass.face(color, corner(0), corner(1), corner(2), corner(3));
      }
    }
  }

  /** The seaward edge of what was built since quad `from`, within `half` metres of the middle. */
  front(from: number, half: number) {
    let z = 0;
    for (let i = 12 * from; i < this.positions.length; i += 3)
      if (Math.abs(this.positions[i]!) < half) z = Math.min(z, this.positions[i + 2]!);
    return z;
  }

  data(usage: 'render' | 'collision'): MasonryData {
    const count = this.positions.length / 3;
    const indices = count > 65535 ? new Uint32Array(count * 1.5) : new Uint16Array(count * 1.5);
    const normals = new Float32Array(count * 3);
    const colors = new Float32Array(count * 4);
    for (let i = 0, j = 0, face = 0; i < count; i += 4, j += 6, face += 3) {
      indices[j] = indices[j + 3] = i;
      indices[j + 1] = i + 1;
      indices[j + 2] = indices[j + 4] = i + 2;
      indices[j + 5] = i + 3;
      for (let k = i; k < i + 4; k++) {
        normals[k * 3] = this.normals[face]!;
        normals[k * 3 + 1] = this.normals[face + 1]!;
        normals[k * 3 + 2] = this.normals[face + 2]!;
        colors[k * 4] = this.colors[face]!;
        colors[k * 4 + 1] = this.colors[face + 1]!;
        colors[k * 4 + 2] = this.colors[face + 2]!;
        colors[k * 4 + 3] = this.coats[i / 4]! / 255;
      }
    }
    for (let i = 0; i < this.ramps.length; i += 5) {
      const first = this.ramps[i]! * 16;
      for (let k = 0; k < 4; k++) {
        const shade = this.ramps[i + 1 + k]!;
        for (let at = first + k * 4; at < first + k * 4 + 3; at++) colors[at] = colors[at]! * shade;
      }
    }
    // Only round after all facade transforms. Camera ray tests keep the original doubles.
    return {
      positions: usage === 'collision' ? this.positions : new Float32Array(this.positions),
      indices,
      normals,
      colors,
      uvs: new Float32Array(this.uv),
    };
  }

  /** Join batches of one material into a single mesh a third smaller than `data`: normals
   * and colours take four bytes each. `quads` holds the running total after each part, so
   * a quality preset can draw the first parts only. */
  static pack(parts: readonly Masonry[]): PackedMasonry {
    const quads: number[] = [];
    let total = 0;
    for (const part of parts) quads.push((total += part.quads));
    const count = total * 4;
    const indices = count > 65535 ? new Uint32Array(total * 6) : new Uint16Array(total * 6);
    const positions = new Float32Array(count * 3),
      uvs = new Float32Array(count * 2),
      normals = new Int8Array(count * 4),
      colors = new Uint8Array(count * 4);
    let first = 0;
    for (const part of parts) {
      positions.set(part.positions, first * 12);
      uvs.set(part.uv, first * 8);
      let ramp = 0;
      for (let quad = 0; quad < part.quads; quad++) {
        const vertex = (first + quad) * 4,
          j = (first + quad) * 6;
        indices[j] = indices[j + 3] = vertex;
        indices[j + 1] = vertex + 1;
        indices[j + 2] = indices[j + 4] = vertex + 2;
        indices[j + 5] = vertex + 3;
        const shaded = part.ramps[ramp] === quad;
        for (let k = 0; k < 4; k++) {
          const at = (vertex + k) * 4,
            shade = shaded ? part.ramps[ramp + 1 + k]! * 255 : 255;
          for (let channel = 0; channel < 3; channel++) {
            normals[at + channel] = Math.round(part.normals[quad * 3 + channel]! * 127);
            colors[at + channel] = Math.min(255, Math.round(part.colors[quad * 3 + channel]! * shade));
          }
          colors[at + 3] = part.coats[quad]!;
        }
        if (shaded) ramp += 5;
      }
      first += part.quads;
    }
    return { positions, indices, normals, colors, uvs, quads };
  }

  /** Quads drawn so far: six indices each, in the order they were drawn. */
  get quads() {
    return this.colors.length / 3;
  }
}
