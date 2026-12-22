import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { MasonryData, PackedMasonry } from './masonry';

export { Masonry, tau } from './masonry';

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

export function masonryMesh(scene: Scene, name: string, data: MasonryData) {
  const mesh = new Mesh(name, scene);
  Object.assign(new VertexData(), data).applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}

/** A batch that a worker packed. Nothing is copied or converted on the way to the GPU. */
export function packedMesh(scene: Scene, name: string, data: PackedMasonry) {
  const mesh = new Mesh(name, scene);
  const engine = scene.getEngine();
  mesh.setVerticesData(VertexBuffer.PositionKind, data.positions);
  mesh.setVerticesData(VertexBuffer.UVKind, data.uvs);
  for (const [kind, bytes, size, type] of [
    [VertexBuffer.NormalKind, data.normals, 3, VertexBuffer.BYTE],
    [VertexBuffer.ColorKind, data.colors, 4, VertexBuffer.UNSIGNED_BYTE],
  ] as const)
    mesh.setVerticesBuffer(
      new VertexBuffer(engine, bytes, kind, false, false, 4, false, 0, size, type, true, true, 1, true),
    );
  mesh.setIndices(data.indices);
  mesh.isPickable = false;
  return mesh;
}
