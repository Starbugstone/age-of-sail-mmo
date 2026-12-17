import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';

type Point = [number, number, number];
export const tau = Math.PI * 2;

export function portRandom() {
  let seed = 593;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const size = 256;
let pigment: Uint8Array | undefined;

/** Seamless coarse brush dabs under a fine mineral grain. */
function paintLimewash() {
  const pixels = new Uint8Array(size * size * 4);
  const random = portRandom();
  const field = new Float32Array(size * size);
  for (const step of [32, 12, 4, 1]) {
    const radius = Math.floor(size / step);
    const spans = Array.from({ length: step }, (_, j) => Math.ceil(step * Math.sin((Math.PI * (j + 0.5)) / step)));
    for (let i = 0; i < radius * radius * 4; i++) {
      const x = Math.floor(random() * size),
        y = Math.floor(random() * size),
        shade = (random() - 0.5) * 24 * 0.55;
      for (let j = 0; j < step; j++) {
        const span = spans[j]!;
        for (let k = -span; k <= span; k++) {
          const idx = ((y + j) & 255) * size + ((x + k) & 255);
          field[idx] = field[idx]! + shade;
        }
      }
    }
  }
  for (let i = 0; i < field.length; i++) {
    const v = Math.max(138, Math.min(255, 226 + 0.59 * field[i]! + (random() - 0.5) * 28));
    pixels[4 * i] = pixels[4 * i + 1] = pixels[4 * i + 2] = v;
    pixels[4 * i + 3] = 255;
  }
  return pixels;
}

export function limewash(scene: Scene) {
  pigment ??= paintLimewash();
  const texture = RawTexture.CreateRGBATexture(pigment, size, size, scene, true);
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  return texture;
}

/** Batch the whole town by material. No scene nodes or draw calls per paving stone. */
export class Masonry {
  private positions: number[] = [];
  private colors: number[] = [];
  private normals: number[] = [];
  private uv: number[] = [];
  /** Sparse: quad number, then a shade for each of its four corners. */
  private ramps: number[] = [];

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
    const u = Math.abs(nx) > Math.max(Math.abs(ny), Math.abs(nz)) ? 2 : 0;
    const v = Math.abs(ny) > Math.max(Math.abs(nx), Math.abs(nz)) ? 2 : 1;
    this.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    this.uv.push(a[u] / 4, a[v] / 4, b[u] / 4, b[v] / 4, c[u] / 4, c[v] / 4, d[u] / 4, d[v] / 4);
    // Keep a single colour and normal per quad until the final buffers are allocated.
    if (ramp) this.ramps.push(this.colors.length / 3, ramp[0]!, ramp[1]!, ramp[2]!, ramp[3]!);
    this.colors.push(r, g, blue);
    this.normals.push(nx / length, ny / length, nz / length);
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

  data(usage: 'render' | 'collision') {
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
        colors[k * 4 + 3] = 1;
      }
    }
    for (let i = 0; i < this.ramps.length; i += 5) {
      const first = this.ramps[i]! * 16;
      for (let k = 0; k < 4; k++) {
        const shade = this.ramps[i + 1 + k]!;
        for (let at = first + k * 4; at < first + k * 4 + 3; at++) colors[at] = colors[at]! * shade;
      }
    }
    const data = new VertexData();
    // Only round after all facade transforms. Camera ray tests keep the original doubles.
    data.positions = usage === 'collision' ? this.positions : new Float32Array(this.positions);
    data.indices = indices;
    data.normals = normals;
    data.colors = colors;
    data.uvs = new Float32Array(this.uv);
    return data;
  }
}

export function masonryMesh(scene: Scene, name: string, data: VertexData) {
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}
