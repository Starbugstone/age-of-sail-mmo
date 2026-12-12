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

/** Seamless coarse brush dabs under a fine mineral grain. */
export function limewash(scene: Scene) {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  const random = portRandom();
  const field = new Float32Array(size * size);
  for (const step of [32, 12, 4, 1]) {
    const radius = Math.floor(size / step);
    for (let i = 0; i < radius * radius * 4; i++) {
      const x = Math.floor(random() * size),
        y = Math.floor(random() * size),
        shade = (random() - 0.5) * 24;
      for (let j = 0; j < step; j++) {
        const span = Math.ceil(step * Math.sin((Math.PI * (j + 0.5)) / step));
        for (let k = -span; k <= span; k++) {
          const idx = ((y + j) & 255) * size + ((x + k) & 255);
          field[idx] = field[idx]! + shade * 0.55;
        }
      }
    }
  }
  for (let i = 0; i < field.length; i++) {
    const v = Math.max(138, Math.min(255, 226 + 0.59 * field[i]! + (random() - 0.5) * 28));
    pixels.set([v, v, v, 255], i * 4);
  }
  const texture = RawTexture.CreateRGBATexture(pixels, size, size, scene, true);
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  return texture;
}

/** Batch the whole town by material. No scene nodes or draw calls per paving stone. */
export class Masonry {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];
  private normals: number[] = [];
  private uv: number[] = [];

  /** Place a group of details on a different facade without adding scene nodes. */
  place(x: number, z: number, yaw: number, draw: () => void) {
    const start = this.positions.length;
    draw();
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    for (let i = start; i < this.positions.length; i += 3) {
      const px = this.positions[i]!,
        pz = this.positions[i + 2]!,
        nx = this.normals[i]!,
        nz = this.normals[i + 2]!;
      this.positions[i] = x + c * px + s * pz;
      this.positions[i + 2] = z - s * px + c * pz;
      this.normals[i] = c * nx + s * nz;
      this.normals[i + 2] = -s * nx + c * nz;
    }
  }

  face(color: number, a: Point, b: Point, c: Point, d: Point, shade = 1) {
    const i = this.positions.length / 3;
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
    for (const [x, y, z] of [a, b, c, d]) {
      this.positions.push(x, y, z);
      this.colors.push(r, g, blue, 1);
      this.normals.push(nx / length, ny / length, nz / length);
      const u = Math.abs(nx) > Math.max(Math.abs(ny), Math.abs(nz)) ? z : x;
      const v = Math.abs(ny) > Math.max(Math.abs(nx), Math.abs(nz)) ? z : y;
      this.uv.push(u / 4, v / 4);
    }
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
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

  /** Turn a profile from bottom to top. Successive radii form steps, lips or a dome. */
  turn(color: number, x: number, z: number, profile: [number, number][], sides = 12, shade = 1) {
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
        this.face(color, point(a, lower), point(b, lower), point(b, upper), point(a, upper), shade);
      }
    }
  }

  mesh(scene: Scene, name: string) {
    const mesh = new Mesh(name, scene);
    const v = new VertexData();
    v.positions = this.positions;
    v.indices = this.indices;
    v.normals = this.normals;
    v.colors = this.colors;
    v.uvs = this.uv;
    v.applyToMesh(mesh);
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    return mesh;
  }
}
