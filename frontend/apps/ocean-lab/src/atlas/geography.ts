import type { Vec2, WorldQuery } from '@aos/contracts';
import movement from '@shared/data/sailing/movement.json';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import { towns } from '@shared/data/world/mediterranean/atlas.json';

export const { bounds, spawn } = manifest;
export function inChart(x: number, z: number) {
  const m = movement.edgeMarginM;
  return x >= bounds.minX + m && x <= bounds.maxX - m && z >= bounds.minZ + m && z <= bounds.maxZ - m;
}
export const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
export const ports = towns.map((town) => {
  const { landing: a, approach: b } = town;
  return { town, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, headingRad: Math.atan2(a.x - b.x, a.z - b.z) };
});
export function nearestPort(p: Vec2) {
  let nearest = ports[0]!;
  let best = Infinity;
  for (const port of ports) {
    const d2 = (p.x - port.x) ** 2 + (p.z - port.z) ** 2;
    if (d2 < best) {
      best = d2;
      nearest = port;
    }
  }
  return nearest;
}

const cell = 512;
const strip = 32;
/** Edges that share a box. */
const reach = 8;
const deepM = 80,
  bedSlope = 0.25,
  flatM = deepM / bedSlope;
type Chunk = { start: number; end: number; minX: number; maxX: number; minZ: number; maxZ: number };
let active: Coast | undefined;
/** A forecast can read the loaded chart without loading it on its own. */
export const loadedCoast = () => active;
export async function loadCoast() {
  if (active) return active;
  const response = await fetch(new URL('../../../../../shared/data/world/mediterranean/shore.bin', import.meta.url));
  if (!response.ok || !response.body) throw new Error('Missing Mediterranean coastline');
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  active = new Coast(new Int32Array(bytes));
  return active;
}

export function harbourRings(center: Vec2, radius: number) {
  return active?.localRings(center, radius);
}

/** Delta-coded, disjoint land rings. Store edge offsets, not a JS object per point.
 * Only nearby cells get expanded into distance probes. */
export class Coast implements WorldQuery {
  readonly bounds = bounds;
  private bands = new Map<number, number[]>();
  /** The same edges by strips of `strip` metres of latitude, sorted out when a sounding first needs them. */
  private strips = new Map<number, number[]>();
  private rings: Chunk[][] = [];
  /** Shore edges round each cell, five numbers an edge: start, run and one over the length squared.
   * Neighbours along the shore stay together, and each `reach` of them has its box: x and z, low and high. */
  private cells = new Map<number, { edges: Float64Array; boxes: Float64Array }>();
  /** The last sounding. No distance changes by more than the way between two of them. */
  private last = { x: NaN, z: NaN, d: 0 };
  private row = NaN;
  private crossings: number[] = [];
  private region?: { x: number; z: number; radius2: number; sign: number };
  constructor(private readonly points: Int32Array) {
    for (let i = 0; i < points.length;) {
      const size = points[i++]!;
      const end = i + 2 * size;
      if (size < 4 || end > points.length) throw new Error('Invalid shoreline ring');
      let x = 0,
        z = 0;
      const chunks: Chunk[] = [];
      const first = i;
      while (i < end) {
        const chunk = {
          start: i,
          end: Math.min(end, i + 256),
          minX: Infinity,
          maxX: -Infinity,
          minZ: Infinity,
          maxZ: -Infinity,
        };
        for (; i < chunk.end; i += 2) {
          const prevZ = z;
          x += points[i]!;
          z += points[i + 1]!;
          points[i] = x;
          points[i + 1] = z;
          chunk.minX = Math.min(chunk.minX, x);
          chunk.maxX = Math.max(chunk.maxX, x);
          chunk.minZ = Math.min(chunk.minZ, z);
          chunk.maxZ = Math.max(chunk.maxZ, z);
          if (i === first) continue;
          for (let j = Math.floor(Math.min(prevZ, z) / cell); j <= Math.floor(Math.max(prevZ, z) / cell); j++) {
            let band = this.bands.get(j);
            if (!band) {
              band = [];
              this.bands.set(j, band);
            }
            band.push(i - 2);
          }
        }
        chunks.push(chunk);
      }
      if (points[first] !== x || points[first + 1] !== z) throw new Error('Unclosed shoreline');
      this.rings.push(chunks);
    }
  }

  *localRings(center: Vec2, radius: number) {
    const at = (i: number) => ({ x: this.points[i]!, z: this.points[i + 1]! });
    for (const chunks of this.rings) {
      const ring: Vec2[] = [];
      for (const c of chunks) {
        // A chord through a chunk completely beyond one edge stays outside.
        if (
          c.maxX < center.x - radius ||
          c.minX > center.x + radius ||
          c.maxZ < center.z - radius ||
          c.minZ > center.z + radius
        ) {
          if (chunks.length > 1) ring.push(at(c.start), at(c.end - 2));
        } else for (let i = c.start; i < c.end; i += 2) ring.push(at(i));
      }
      if (ring.length) yield ring;
    }
  }

  private stripAt(row: number) {
    const known = this.strips.get(row);
    if (known) return known;
    // Sort out a whole band at a time: soundings come in neighbouring rows.
    const first = Math.floor((row * strip) / cell) * (cell / strip),
      sorted = Array.from({ length: cell / strip }, (): number[] => []),
      p = this.points;
    for (const i of this.bands.get((first * strip) / cell) ?? []) {
      const a = p[i + 1]!,
        b = p[i + 3]!;
      const from = Math.max(0, Math.floor(Math.min(a, b) / strip) - first),
        to = Math.min(sorted.length - 1, Math.floor(Math.max(a, b) / strip) - first);
      for (let n = from; n <= to; n++) sorted[n]!.push(i);
    }
    if (this.strips.size >= 2048) this.strips.clear();
    sorted.forEach((edges, n) => this.strips.set(first + n, edges));
    return sorted[row - first]!;
  }
  onLand(x: number, z: number) {
    if (this.row !== z) {
      this.row = z;
      const p = this.points;
      const xs = this.crossings;
      xs.length = 0;
      for (const i of this.stripAt(Math.floor(z / strip))) {
        const a = p[i + 1]!,
          b = p[i + 3]!;
        if (a > z !== b > z) xs.push(p[i]! + ((z - a) * (p[i + 2]! - p[i]!)) / (b - a));
      }
      xs.sort((a, b) => a - b);
    }
    let low = 0,
      high = this.crossings.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.crossings[mid]! > x) high = mid;
      else low = mid + 1;
    }
    return low % 2 === 1;
  }
  /** Sweep a disc along a leg, checking even tiny reefs between deep endpoints.
   * In each latitude band only inspect the longitude interval the disc visits. */
  clearLeg(a: Vec2, b: Vec2, radius: number) {
    if (!inChart(a.x, a.z) || !inChart(b.x, b.z) || this.onLand(a.x, a.z)) return false;
    const dx = b.x - a.x,
      dz = b.z - a.z,
      p = this.points;
    const low = Math.min(a.z, b.z) - radius,
      high = Math.max(a.z, b.z) + radius;
    const clamp = (t: number) => Math.max(0, Math.min(1, t));
    for (let row = Math.floor(low / cell); row <= Math.floor(high / cell); row++) {
      const left = dz ? a.x + dx * clamp((row * cell - radius - a.z) / dz) : a.x;
      const right = dz ? a.x + dx * clamp(((row + 1) * cell + radius - a.z) / dz) : b.x;
      const min = Math.min(left, right) - radius,
        max = Math.max(left, right) + radius;
      for (const i of this.bands.get(row) ?? []) {
        const x = p[i]!,
          u = p[i + 2]!;
        if ((x < min && u < min) || (x > max && u > max)) continue;
        const z = p[i + 1]!,
          v = p[i + 3]!;
        if ((z < low && v < low) || (z > high && v > high)) continue;
        if (nearSegment(a, b, x, z, u, v, radius)) return false;
      }
    }
    return true;
  }
  signedDistance(x: number, z: number) {
    const i = Math.floor(x / cell),
      j = Math.floor(z / cell),
      key = j * 8192 + i;
    let near = this.cells.get(key);
    if (!near) {
      const nearby = new Set<number>();
      const p = this.points;
      for (let k = j - 1; k <= j + 1; k++)
        for (const n of this.bands.get(k) ?? []) {
          if (Math.max(p[n]!, p[n + 2]!) >= (i - 1) * cell && Math.min(p[n]!, p[n + 2]!) <= (i + 2) * cell)
            nearby.add(n);
        }
      const edges = new Float64Array(5 * nearby.size),
        boxes = new Float64Array(4 * Math.ceil(nearby.size / reach));
      let at = 0;
      for (const n of [...nearby].sort((a, b) => a - b)) {
        const x = p[n]!,
          z = p[n + 1]!,
          dx = p[n + 2]! - x,
          dz = p[n + 3]! - z;
        edges.set([x, z, dx, dz, 1 / (dx * dx + dz * dz || 1)], at);
        const box = 4 * Math.floor(at / (5 * reach)),
          fresh = at % (5 * reach) === 0;
        boxes[box] = Math.min(fresh ? x : boxes[box]!, x, x + dx);
        boxes[box + 1] = Math.max(fresh ? x : boxes[box + 1]!, x, x + dx);
        boxes[box + 2] = Math.min(fresh ? z : boxes[box + 2]!, z, z + dz);
        boxes[box + 3] = Math.max(fresh ? z : boxes[box + 3]!, z, z + dz);
        at += 5;
      }
      near = { edges, boxes };
      if (this.cells.size >= 512) this.cells.clear();
      this.cells.set(key, near);
    }
    const { edges, boxes } = near,
      { last } = this;
    let d2 = cell * cell;
    const moved = Math.sqrt((x - last.x) ** 2 + (z - last.z) ** 2);
    // A little over, so that rounding never hides the nearest edge.
    let bound = last.d + moved < cell ? (last.d + moved + 0.01) ** 2 : d2;
    for (let n = 0, box = 0; n < edges.length; n += 5 * reach, box += 4) {
      const east = Math.max(boxes[box]! - x, x - boxes[box + 1]!, 0),
        north = Math.max(boxes[box + 2]! - z, z - boxes[box + 3]!, 0);
      if (east * east + north * north > bound) continue;
      const end = Math.min(edges.length, n + 5 * reach);
      for (let k = n; k < end; k += 5) {
        const u = x - edges[k]!,
          v = z - edges[k + 1]!,
          dx = edges[k + 2]!,
          dz = edges[k + 3]!;
        let t = (u * dx + v * dz) * edges[k + 4]!;
        t = t > 1 ? 1 : t > 0 ? t : 0;
        const a = u - t * dx,
          b = v - t * dz,
          next = a * a + b * b;
        if (next < d2) d2 = next;
      }
      if (d2 < bound) bound = d2;
    }
    last.x = x;
    last.z = z;
    last.d = Math.sqrt(d2);
    // The nearest edge bounds an open disc on one side of the coast. Successive
    // hull probes inside it need a fresh depth, but can skip the ray across the basin.
    let region = this.region;
    if (!region || (x - region.x) ** 2 + (z - region.z) ** 2 >= region.radius2) {
      region = this.region = { x, z, radius2: d2, sign: this.onLand(x, z) ? 1 : -1 };
    } else if (d2 > flatM ** 2 && !this.overFlatBed(x, z)) {
      region = this.region = { x, z, radius2: d2, sign: region.sign };
    }
    return region.sign * last.d;
  }
  /** Inside the disc around the last sounding, and still too far from its edge for any shoal. */
  private overFlatBed(x: number, z: number) {
    const region = this.region;
    if (!region || region.sign > 0) return false;
    const spare = Math.sqrt(region.radius2) - flatM;
    return spare > 0 && (x - region.x) ** 2 + (z - region.z) ** 2 < spare * spare;
  }
  elevationAt(x: number, z: number) {
    if (!inChart(x, z)) return 1;
    if (this.overFlatBed(x, z)) return -deepM;
    const d = this.signedDistance(x, z);
    return d < 0 ? Math.max(-deepM, d * bedSlope) : d * 0.15;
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

// For disjoint segments the closest pair contains at least one endpoint.
// Test the interior crossing separately, including parallel and zero-length legs.
function nearSegment(a: Vec2, b: Vec2, x: number, z: number, u: number, v: number, r: number) {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    ex = u - x,
    ez = v - z;
  const det = dx * ez - dz * ex;
  if (det !== 0) {
    const t = ((x - a.x) * ez - (z - a.z) * ex) / det,
      s = ((x - a.x) * dz - (z - a.z) * dx) / det;
    if (t >= 0 && t <= 1 && s >= 0 && s <= 1) return true;
  }
  return (
    close(x - a.x, z - a.z, dx, dz, r) ||
    close(u - a.x, v - a.z, dx, dz, r) ||
    close(a.x - x, a.z - z, ex, ez, r) ||
    close(b.x - x, b.z - z, ex, ez, r)
  );
}
function close(x: number, z: number, dx: number, dz: number, r: number) {
  const t = Math.max(0, Math.min(1, (x * dx + z * dz) / (dx * dx + dz * dz || 1)));
  return (x - t * dx) ** 2 + (z - t * dz) ** 2 <= r * r;
}
