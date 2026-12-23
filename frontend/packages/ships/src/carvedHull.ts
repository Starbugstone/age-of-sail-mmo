import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { CarvedPart } from '@aos/contracts';

const kinds = [
  [VertexBuffer.PositionKind, 'positions', 3],
  [VertexBuffer.NormalKind, 'normals', 3],
  [VertexBuffer.UVKind, 'uvs', 2],
  [VertexBuffer.ColorKind, 'colors', 4],
] as const;

/** Joins carvings to the hull's own vertices, and takes the last ones off again. */
export class CarvedHull {
  /** The hull's own buffers, as they were before the first carving. */
  private own?: Float32Array[];
  private bare?: Uint32Array;
  private joined = false;
  constructor(
    private readonly mesh: AbstractMesh,
    private readonly scale: { x: number; y: number; z: number },
  ) {}

  /**
   * One buffer a step, so that no frame waits for them all. The hull's own triangles are drawn until
   * the last step, and name none of the added vertices: she is whole after every step.
   */
  *join(parts: readonly CarvedPart[]): Generator<void> {
    const mesh = this.mesh as Mesh;
    if (!parts.length && !this.bare) return;
    if (!this.bare || !this.own) {
      this.bare = Uint32Array.from(mesh.getIndices()!);
      this.own = kinds.map(([kind]) => Float32Array.from(mesh.getVerticesData(kind)!));
      yield;
    }
    if (this.joined) {
      mesh.setIndices(this.bare);
      this.joined = false;
      yield;
    }
    const { x, y, z } = this.scale;
    let first = 0;
    for (const [i, [kind, from, size]] of kinds.entries()) {
      const own = this.own[i]!;
      const all = new Float32Array(parts.reduce((length, part) => length + part[from].length, own.length));
      all.set(own);
      let at = own.length;
      for (const part of parts) {
        all.set(part[from], at);
        at += part[from].length;
      }
      if (from === 'positions') {
        first = own.length / 3;
        for (let v = own.length; v < all.length; v++) all[v]! /= [x, y, z][v % 3]!;
      }
      mesh.setVerticesData(kind, all, false, size);
      yield;
    }
    if (!parts.length) return;
    const order = new Uint32Array(parts.reduce((length, part) => length + part.indices.length, this.bare.length));
    order.set(this.bare);
    let at = this.bare.length;
    for (const part of parts) {
      for (const index of part.indices) order[at++] = first + index;
      first += part.positions.length / 3;
    }
    mesh.setIndices(order);
    this.joined = true;
    yield;
  }
}
