import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';

/** Each LOD owns one fixed buffer. The selector writes only on crossing a selection cell. */
export class InstanceBatch {
  readonly matrices: Float32Array;
  count = 0;

  constructor(
    readonly mesh: Mesh,
    capacity: number,
  ) {
    this.matrices = new Float32Array(capacity * 16);
    mesh.doNotSyncBoundingInfo = true;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isPickable = false;
    mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    mesh.setEnabled(false);
  }

  add(x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, cos = 1, sin = 0) {
    const k = this.count * 16;
    if (k >= this.matrices.length) return;
    this.count++;
    const m = this.matrices;
    m[k] = sx * cos;
    m[k + 2] = sx * sin;
    m[k + 5] = sy;
    m[k + 8] = -sz * sin;
    m[k + 10] = sz * cos;
    m[k + 12] = x;
    m[k + 13] = y;
    m[k + 14] = z;
    m[k + 15] = 1;
  }

  apply() {
    this.mesh.setEnabled(this.count > 0);
    this.mesh.thinInstanceCount = this.count;
    if (this.count) this.mesh.thinInstanceBufferUpdated('matrix');
  }
}
