import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';

const identity = { sx: 1, sy: 1, sz: 1, cos: 1, sin: 0 };

/** Each LOD owns one fixed buffer. The selector writes only on crossing a selection cell. */
export class InstanceBatch {
  readonly matrices: Float32Array;
  readonly ranges: Float32Array;
  count = 0;

  constructor(
    readonly mesh: Mesh,
    capacity: number,
  ) {
    this.matrices = new Float32Array(capacity * 16);
    this.ranges = new Float32Array(capacity * 4);
    mesh.thinInstanceSetBuffer('sceneryRange', this.ranges, 4, false);
    mesh.doNotSyncBoundingInfo = true;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isPickable = false;
    mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    mesh.setEnabled(false);
    // Babylon keeps no copy of a partly updated buffer, so a restored context starts without these.
    const { onContextRestoredObservable: restored } = mesh.getEngine();
    const upload = restored.add(() => this.apply());
    mesh.onDisposeObservable.add(() => restored.remove(upload));
  }

  add(
    x: number,
    y: number,
    z: number,
    morphEnd: number,
    lift = 0,
    split = 0,
    end = 0,
    { sx, sy, sz, cos, sin } = identity,
  ) {
    const k = this.count * 16;
    if (k >= this.matrices.length) return;
    const j = this.count * 4;
    this.ranges[j] = morphEnd;
    this.ranges[j + 1] = lift;
    this.ranges[j + 2] = split;
    this.ranges[j + 3] = end;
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
    if (this.count) {
      this.mesh.thinInstanceBufferUpdated('matrix');
      this.mesh.thinInstanceBufferUpdated('sceneryRange');
    }
  }
}
