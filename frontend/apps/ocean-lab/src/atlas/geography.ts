import type { Vec2, WorldQuery } from '@aos/contracts';
import movement from '@shared/data/sailing/movement.json';
import coast from '@shared/data/world/mediterranean/coast.json';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import atlas from '@shared/data/world/mediterranean/atlas.json';

export const { bounds, spawn } = manifest;
export function inChart(x: number, z: number) {
  const m = movement.edgeMarginM;
  return x >= bounds.minX + m && x <= bounds.maxX - m && z >= bounds.minZ + m && z <= bounds.maxZ - m;
}
export const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
export const ports = atlas.towns.map((town) => {
  const { landing: a, approach: b } = town;
  return { town, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, headingRad: Math.atan2(a.x - b.x, a.z - b.z) };
});
export function nearestPort(p: Vec2) {
  let nearest = ports[0]!;
  for (const port of ports) {
    if (distance(p, port) < distance(p, nearest)) nearest = port;
  }
  return nearest;
}

const cell = 1024;
type Edge = { x: number; z: number; dx: number; dz: number; inv: number; ring: number };
/** Shortlists for depth samples, and a scanline of land intervals for each mesh row.
 * Only nearby cells are cached, regardless of voyage length. */
export class Coast implements WorldQuery {
  readonly bounds = bounds;
  private bands = new Map<number, Edge[]>();
  private cells = new Map<number, Edge[]>();
  private row = NaN;
  private intervals: number[] = [];
  constructor(private readonly scanlines = false) {
    coast.coastlines.forEach((points, ring) => {
      for (let i = 1; i < points.length; i++) {
        const { x, z } = points[i - 1]!,
          b = points[i]!,
          dx = b.x - x,
          dz = b.z - z;
        if (!dx && !dz) continue;
        const edge = { x, z, dx, dz, inv: 1 / (dx * dx + dz * dz), ring };
        for (let j = Math.floor(Math.min(z, b.z) / cell); j <= Math.floor(Math.max(z, b.z) / cell); j++) {
          if (!this.bands.has(j)) this.bands.set(j, []);
          this.bands.get(j)!.push(edge);
        }
      }
    });
  }
  onLand(x: number, z: number) {
    // Hull probes rarely share a row. Edges in each band are grouped by ring, so
    // the per-tick path can do the union without sorting or allocating scanlines.
    if (!this.scanlines) {
      let inside = false,
        ring = -1;
      for (const e of this.bands.get(Math.floor(z / cell)) ?? []) {
        if (ring !== e.ring) {
          if (inside) return true;
          ring = e.ring;
        }
        if (e.z > z !== e.z + e.dz > z && x < e.x + ((z - e.z) * e.dx) / e.dz) inside = !inside;
      }
      return inside;
    }
    if (this.row !== z) {
      this.row = z;
      const crossings = new Map<number, number[]>();
      for (const e of this.bands.get(Math.floor(z / cell)) ?? []) {
        if (e.z > z === e.z + e.dz > z) continue;
        if (!crossings.has(e.ring)) crossings.set(e.ring, []);
        crossings.get(e.ring)!.push(e.x + ((z - e.z) * e.dx) / e.dz);
      }
      this.intervals = [];
      for (const xs of crossings.values()) this.intervals.push(...xs.sort((a, b) => a - b));
    }
    for (let i = 0; i < this.intervals.length; i += 2) {
      if (x >= this.intervals[i]! && x < this.intervals[i + 1]!) return true;
    }
    return false;
  }
  signedDistance(x: number, z: number) {
    const i = Math.floor(x / cell),
      j = Math.floor(z / cell),
      key = j * 8192 + i;
    let edges = this.cells.get(key);
    if (!edges) {
      const nearby = new Set<Edge>();
      for (let k = j - 1; k <= j + 1; k++)
        for (const e of this.bands.get(k) ?? []) {
          if (Math.max(e.x, e.x + e.dx) >= (i - 1) * cell && Math.min(e.x, e.x + e.dx) <= (i + 2) * cell) nearby.add(e);
        }
      edges = [...nearby];
      if (this.cells.size >= 512) this.cells.clear();
      this.cells.set(key, edges);
    }
    let d2 = cell * cell;
    for (const e of edges) {
      const u = x - e.x,
        v = z - e.z,
        t = Math.min(1, Math.max(0, (u * e.dx + v * e.dz) * e.inv));
      d2 = Math.min(d2, (u - t * e.dx) ** 2 + (v - t * e.dz) ** 2);
    }
    return (this.onLand(x, z) ? 1 : -1) * Math.sqrt(d2);
  }
  elevationAt(x: number, z: number) {
    if (!inChart(x, z)) return 1;
    const d = this.signedDistance(x, z);
    return d < 0 ? Math.max(-80, d * 0.25) : d * 0.15;
  }
}

// Clip in world space before stroking. At harbour zoom the full basin would
// otherwise extend hundreds of thousands of pixels outside the canvas.
export function clipRing(ring: Vec2[], center: Vec2, radius: number) {
  for (const axis of ['x', 'z'] as const) {
    for (const sign of [-1, 1]) {
      if (!ring.length) return ring;
      const out: Vec2[] = [];
      const limit = center[axis] + sign * radius;
      let a = ring[ring.length - 1]!;
      let inside = sign * (a[axis] - limit) <= 0;
      for (const b of ring) {
        const next = sign * (b[axis] - limit) <= 0;
        if (inside !== next) {
          const t = (limit - a[axis]) / (b[axis] - a[axis]);
          out.push({ x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) });
        }
        if (next) out.push(b);
        a = b;
        inside = next;
      }
      ring = out;
    }
  }
  return ring;
}
