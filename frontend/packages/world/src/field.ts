import {
  terrainCellHeight,
  type Bounds2,
  type ChartData,
  type Vec3,
  type WorldQuery,
  type WorldSystem,
} from '@aos/contracts';

export const species = ['pine', 'cypress', 'macchia', 'talus'] as const;
export type Species = (typeof species)[number];

export interface Region {
  version: number;
  regionId: string;
  bounds: Bounds2;
  chunkSize: number;
  cellsPerChunk: number;
  tiles: string;
  chart: string;
  places: ChartData['places'];
  spawn: WorldSystem['spawn'];
  placement: { seed: number } & Record<
    Species,
    { attempts: number; minHeight: number; maxHeight: number; maxSlope: number }
  >;
  horizon: { bearing: number; arc: number; distance: number; height: number; seed: number }[];
}

/** One active region. Signed decimetres and packed sand/scrub nibbles per tile, rows south to north. */
export class ElevationField implements WorldQuery {
  readonly columns: number;
  readonly rows: number;
  readonly width: number;
  readonly height: number;
  readonly spacing: number;
  readonly bounds: Bounds2;
  readonly metres: Float32Array;
  readonly surface: Uint8Array;
  readonly tileMax: Float32Array;

  constructor(
    readonly region: Region,
    bytes: ArrayBuffer,
  ) {
    const { bounds, chunkSize, cellsPerChunk: cells } = region;
    this.bounds = bounds;
    this.spacing = chunkSize / cells;
    this.columns = (bounds.maxX - bounds.minX) / chunkSize;
    this.rows = (bounds.maxZ - bounds.minZ) / chunkSize;
    const samples = (cells + 1) ** 2;
    if (
      region.version !== 1 ||
      !Number.isInteger(this.columns) ||
      !Number.isInteger(this.rows) ||
      bytes.byteLength !== this.columns * this.rows * samples * 3
    )
      throw new Error('Invalid region tile archive');
    this.width = this.columns * cells + 1;
    this.height = this.rows * cells + 1;
    this.metres = new Float32Array(this.width * this.height);
    this.surface = new Uint8Array(this.width * this.height);
    this.tileMax = new Float32Array(this.columns * this.rows);
    const data = new DataView(bytes);
    for (let tile = 0; tile < this.tileMax.length; tile++) {
      const offset = tile * samples * 3;
      let maximum = -Infinity;
      let local = 0;
      for (let z = 0; z <= cells; z++) {
        const row = (Math.floor(tile / this.columns) * cells + z) * this.width + (tile % this.columns) * cells;
        for (let x = 0; x <= cells; x++, local++) {
          const elevation = data.getInt16(offset + local * 2, true) / 10;
          this.metres[row + x] = elevation;
          this.surface[row + x] = data.getUint8(offset + samples * 2 + local);
          maximum = Math.max(maximum, elevation);
        }
      }
      this.tileMax[tile] = maximum;
    }
  }

  elevationAt(x: number, z: number): number {
    const col = Math.min(this.width - 1, Math.max(0, (x - this.bounds.minX) / this.spacing));
    const row = Math.min(this.height - 1, Math.max(0, (z - this.bounds.minZ) / this.spacing));
    const ix = Math.min(this.width - 2, Math.floor(col));
    const iz = Math.min(this.height - 2, Math.floor(row));
    const k = iz * this.width + ix;
    const tx = col - ix;
    const tz = row - iz;
    return terrainCellHeight(
      this.metres[k]!,
      this.metres[k + 1]!,
      this.metres[k + this.width]!,
      this.metres[k + this.width + 1]!,
      tx,
      tz,
    );
  }

  /** The GPU displaces flat tile meshes with this field. Sample the in-region ray segment on demand. */
  occludes(from: Vec3, to: Vec3): boolean {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const dy = to.y - from.y;
    let enter = 0;
    let exit = 1;
    for (const [origin, delta, min, max] of [
      [from.x, dx, this.bounds.minX, this.bounds.maxX],
      [from.z, dz, this.bounds.minZ, this.bounds.maxZ],
    ] as const) {
      if (delta === 0) {
        if (origin < min || origin > max) return false;
        continue;
      }
      const a = (min - origin) / delta;
      const b = (max - origin) / delta;
      enter = Math.max(enter, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
    }
    if (enter > exit) return false;
    const steps = Math.max(1, Math.ceil((Math.hypot(dx, dz) * (exit - enter)) / (this.spacing / 4)));
    for (let i = 0; i <= steps; i++) {
      const t = enter + ((exit - enter) * i) / steps;
      if (t < 1 && this.elevationAt(from.x + dx * t, from.z + dz * t) >= from.y + dy * t) return true;
    }
    return false;
  }
}
