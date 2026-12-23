import { clamp, type Bounds2 } from '@aos/contracts';
import definition from '@shared/data/ocean/spectrum.json';

/** Fixed frequency, local spatial wave number. Newton iterations solve k tanh(kh) = k_deep. */
export function finiteWaveNumber(deep: number, depth: number): number {
  const h = Math.max(0.5, depth);
  if (deep * h > 9) return deep;
  let k = Math.max(deep, Math.sqrt(deep / h));
  for (let i = 0; i < 4; i++) {
    const th = Math.tanh(k * h);
    k -= (k * th - deep) / (th + k * h * (1 - th * th));
  }
  return k;
}

export function shoaling(depth: number): number {
  return Math.min(1.7, Math.max(1, (8 / Math.max(0.5, depth)) ** 0.25));
}

export const phaseCacheSlot = (ix: number, iz: number) => (Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663)) & 31;

const swellBands = definition.bands.filter((b) => !b.windSea).length;

/** How much of the open sea dies out at a point: 0.7 at most behind land, more in a landlocked reach or a port. */
export const shelter = {
  /** Share of the bearings that must meet land for a bay to calm, and for it to lie still. */
  closedFrom: 0.56,
  closedTo: 0.85,
  /** What is left of the sea in still water. */
  stillness: 0.92,
} as const;
const headlandReachesM = [45, 105, 210, 340] as const;
const bayReachesM = [...headlandReachesM, 500, 700, 940];

/**
 * Fraction of the open sea that the land keeps out: nearby bearings blocked by dry ground, with less weight on
 * distant headlands, then the calm of water that land closes in on most sides. `calmAt` adds the calm of
 * a port, from zero to one. Kept in the first unused wind-sea strip for a single vertex fetch.
 */
function coastalShelter(
  depth: Float32Array,
  n: number,
  dx: number,
  dz: number,
  data: Float32Array,
  calmAt: (x: number, z: number) => number = () => 0,
) {
  // East and north steps of each reach, a spoke after another, with none in the innermost loop to allocate.
  const spokes = 16,
    reaches = bayReachesM.length,
    steps = new Int32Array(2 * spokes * reaches);
  for (let i = 0; i < spokes; i++)
    for (let j = 0; j < reaches; j++) {
      const angle = (i * Math.PI) / 8;
      steps[2 * (i * reaches + j)] = Math.round((bayReachesM[j]! * Math.sin(angle)) / dx);
      steps[2 * (i * reaches + j) + 1] = Math.round((bayReachesM[j]! * Math.cos(angle)) / dz);
    }
  const blocked = new Float32Array(n * n);
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      let sum = 0,
        closed = 0;
      for (let i = 0; i < spokes; i++) {
        for (let j = 0, k = 2 * i * reaches; j < reaches; j++, k += 2) {
          const u = x + steps[k]!,
            v = z + steps[k + 1]!;
          if (u < 0 || v < 0 || u >= n || v >= n) break;
          if (depth[v * n + u]! <= 0) {
            if (j < headlandReachesM.length) sum += 1 - 0.22 * j;
            closed += 1 - 0.04 * j;
            break;
          }
        }
      }
      const lee = Math.min(0.7, (1.35 * sum) / spokes);
      const t = clamp((closed / spokes - shelter.closedFrom) / (shelter.closedTo - shelter.closedFrom), 0, 1);
      const open = (1 - shelter.stillness * t * t * (3 - 2 * t)) * (1 - shelter.stillness * calmAt(x, z));
      blocked[z * n + x] = 1 - (1 - lee) * open;
    }
  packPosts(blocked, n, data, 1);
}

/**
 * How open each post near the shore lies to the sea, for the breakers (surf.ts): one on a straight coast
 * or a headland, near zero in a harbour basin, a canal or a lagoon. Bearings that run free for over half
 * a kilometre count in full and short ones hardly at all. Kept in the second unused wind-sea strip.
 */
function coastalFetch(
  depth: Float32Array,
  n: number,
  dx: number,
  dz: number,
  data: Float32Array,
  passes: (x: number, z: number) => number = () => 1,
) {
  const reaches = [16, 28, 44, 66, 96, 140, 200, 290, 410, 560];
  const far = reaches.at(-1)!;
  const spokes = Array.from({ length: 16 }, (_, i) => {
    const angle = (i * Math.PI) / 8;
    return reaches.map(
      (r) => [Math.round((r * Math.sin(angle)) / dx), Math.round((r * Math.cos(angle)) / dz)] as const,
    );
  });
  const open = new Float32Array(n * n);
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      // Breakers never reach deeper water, and only the beach itself on land.
      const h = depth[z * n + x]!;
      if (h > 32 || h < -4) continue;
      let sum = 0;
      for (const ray of spokes) {
        let free = far;
        for (let j = 0; j < ray.length; j++) {
          const u = x + ray[j]![0],
            v = z + ray[j]![1];
          if (u < 0 || v < 0 || u >= n || v >= n) break;
          if (depth[v * n + u]! <= 0) {
            free = j ? reaches[j - 1]! : 0;
            break;
          }
        }
        sum += (free / far) ** 2;
      }
      open[z * n + x] = passes(x, z) * clamp((sum / spokes.length - 0.1) / 0.26, 0, 1);
    }
  packPosts(open, n, data, 2);
}

/** Store four adjacent posts together in one strip, for a bilinear reading from a single fetch. */
function packPosts(posts: Float32Array, n: number, data: Float32Array, strip: number) {
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      const at = z * n + x,
        next = Math.min(z + 1, n - 1) * n + x,
        east = Number(x + 1 < n);
      const k = 4 * (strip * n * n + at);
      data[k] = posts[at]!;
      data[k + 1] = posts[at + east]!;
      data[k + 2] = posts[next]!;
      data[k + 3] = posts[next + east]!;
    }
}

/** A stationary ray phase atlas. Four bands share each RGBA texel, atlas strips stacked vertically. */
export class PhaseAtlas {
  readonly data: Float32Array;
  constructor(
    readonly bounds: Bounds2,
    depthAt: (x: number, z: number) => number,
    readonly size = 257,
    /** The finished table of an equal patch, when a worker has already built it. It holds no position. */
    ready?: Float32Array,
    /** Share of the surf let through at a point, for harbour works the chart does not show. */
    surfAt?: (x: number, z: number) => number,
    /** Calm of a harbour at a point, zero to one, where moles and moored ships break the sea. */
    calmAt?: (x: number, z: number) => number,
  ) {
    if (ready) {
      this.data = ready;
      return;
    }
    const n = size,
      dx = (bounds.maxX - bounds.minX) / (n - 1),
      dz = (bounds.maxZ - bounds.minZ) / (n - 1);
    const depth = new Float32Array(n * n);
    this.data = new Float32Array(n * n * 4 * Math.ceil(definition.bands.length / 4));
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) depth[j * n + i] = depthAt(bounds.minX + i * dx, bounds.minZ + j * dz);
    const atPost = (query?: (x: number, z: number) => number) =>
      query && ((i: number, j: number) => query(bounds.minX + i * dx, bounds.minZ + j * dz));
    coastalShelter(depth, n, dx, dz, this.data, atPost(calmAt));
    coastalFetch(depth, n, dx, dz, this.data, atPost(surfAt));
    definition.bands.forEach((band, bandIndex) => {
      // Only fixed-heading swell propagates in from the boundary. Wind sea is locally generated.
      if (band.windSea) return;
      const angle = (band.headingDeg * Math.PI) / 180,
        vx = Math.sin(angle) / dx,
        vz = Math.cos(angle) / dz;
      const alongX = Math.abs(vx) >= Math.abs(vz);
      const step = 1 / Math.max(Math.abs(vx), Math.abs(vz));
      const across = (alongX ? vz : vx) * step,
        sign = Math.sign(alongX ? vx : vz);
      const k0 = (2 * Math.PI) / band.lengthM,
        offset = Math.floor(bandIndex / 4) * 4 * n * n + (bandIndex % 4);
      const idx = (u: number, v: number) => (alongX ? v * n + u : u * n + v);
      for (let row = 1; row < n; row++) {
        const u = sign > 0 ? row : n - 1 - row;
        for (let v = 0; v < n; v++) {
          const at = idx(u, v),
            from = clamp(v - across, 0, n - 1),
            lo = Math.floor(from),
            f = from - lo;
          const i0 = idx(u - sign, lo),
            i1 = idx(u - sign, Math.min(n - 1, lo + 1));
          const incoming = this.data[offset + 4 * i0]! * (1 - f) + this.data[offset + 4 * i1]! * f;
          const h = depth[at]!,
            upstream = depth[i0]! * (1 - f) + depth[i1]! * f;
          // Carry the incoming phase across dry terrain without accumulating further delay.
          // Resetting to zero introduces a phase cliff along the neighbouring wet ray.
          this.data[offset + 4 * at] =
            incoming + (h <= 0 ? 0 : step * (finiteWaveNumber(k0, 0.5 * (h + Math.max(0, upstream))) - k0));
        }
      }
      // Bound the cross-ray phase slope as well. A deep ray alongside a long
      // shallow bank can accumulate many more cycles than its neighbour.
      // Separable forward/backward envelopes retain linear ramps below the bound.
      const maxGradient = finiteWaveNumber(k0, 0.5) - k0;
      for (const horizontal of [true, false]) {
        const stride = horizontal ? 4 : 4 * n,
          limit = maxGradient * (horizontal ? dx : dz);
        for (let line = 0; line < n; line++) {
          const first = offset + (horizontal ? 4 * n * line : 4 * line);
          for (let t = 1; t < n; t++) {
            const at = first + t * stride;
            this.data[at] = Math.min(this.data[at]!, this.data[at - stride]! + limit);
          }
          for (let t = n - 2; t >= 0; t--) {
            const at = first + t * stride;
            this.data[at] = Math.min(this.data[at]!, this.data[at + stride]! + limit);
          }
        }
      }
    });
  }
  /** False when no shore lies in the patch, so the sea can skip its soundings. */
  get coastal(): boolean {
    const n = this.size;
    for (let k = 4 * n * n; k < 12 * n * n; k += 4) if (this.data[k]! > 0) return true;
    return false;
  }
  /** How open the coast lies at a point, as the breakers read it (coastalFetch). */
  openAt(x: number, z: number): number {
    const n = this.size,
      b = this.bounds;
    const u = Math.round(((x - b.minX) / (b.maxX - b.minX)) * (n - 1)),
      v = Math.round(((z - b.minZ) / (b.maxZ - b.minZ)) * (n - 1));
    return u < 0 || v < 0 || u >= n || v >= n ? 0 : this.data[4 * (2 * n * n + v * n + u)]!;
  }
  // Within a texel the GPU's tensor-product quadratic B-spline is a biquadratic polynomial.
  // Cache its exact coefficients for recently visited cells. Hull probes and nearby animals
  // cross cell boundaries independently, and an inverse usually stays in its starting cell.
  private readonly cacheCells = new Int32Array(32).fill(-1);
  private readonly coefficients = new Float64Array(32 * swellBands * 9);
  private readonly row = new Float64Array(9);

  private fillCell(ix: number, iz: number, slot: number): void {
    const n = this.size;
    const left = 4 * clamp(ix - 1, 0, n - 1);
    const mid = 4 * clamp(ix, 0, n - 1);
    const right = 4 * clamp(ix + 1, 0, n - 1);
    for (let band = 0; band < swellBands; band++) {
      const strip = (band >> 2) * 4 * n * n + (band % 4);
      for (let j = 0; j < 3; j++) {
        const offset = strip + 4 * n * clamp(iz + j - 1, 0, n - 1);
        const a = this.data[offset + left]!,
          b = this.data[offset + mid]!,
          c = this.data[offset + right]!;
        this.row[j * 3] = 0.125 * (a + c) + 0.75 * b;
        this.row[j * 3 + 1] = 0.5 * (c - a);
        this.row[j * 3 + 2] = 0.5 * (a + c) - b;
      }
      const start = 9 * (slot * swellBands + band);
      for (let i = 0; i < 3; i++) {
        const a = this.row[i]!,
          b = this.row[i + 3]!,
          c = this.row[i + 6]!;
        this.coefficients[start + 3 * i] = 0.125 * (a + c) + 0.75 * b;
        this.coefficients[start + 3 * i + 1] = 0.5 * (c - a);
        this.coefficients[start + 3 * i + 2] = 0.5 * (a + c) - b;
      }
    }
  }

  sample(x: number, z: number, out: Float64Array, gx?: Float64Array, gz?: Float64Array) {
    const n = this.size,
      b = this.bounds;
    const sx = (n - 1) / (b.maxX - b.minX),
      sz = (n - 1) / (b.maxZ - b.minZ);
    const u = clamp((x - b.minX) * sx, -0.5, n - 0.5),
      v = clamp((z - b.minZ) * sz, -0.5, n - 0.5);
    const cellX = clamp(Math.floor(u), 0, n - 1),
      cellZ = clamp(Math.floor(v), 0, n - 1);
    const k0 = 4 * (n * n + cellZ * n + cellX),
      tx = Math.max(0, u - cellX),
      tz = Math.max(0, v - cellZ);
    const south = this.data[k0]! * (1 - tx) + this.data[k0 + 1]! * tx;
    const north = this.data[k0 + 2]! * (1 - tx) + this.data[k0 + 3]! * tx;
    const ix = Math.floor(u + 0.5),
      iz = Math.floor(v + 0.5);
    const fx = u - ix,
      fz = v - iz;
    const cell = iz * (n + 1) + ix,
      slot = phaseCacheSlot(ix, iz);
    if (this.cacheCells[slot] !== cell) {
      this.fillCell(ix, iz, slot);
      this.cacheCells[slot] = cell;
    }
    const a = this.coefficients;
    let k = slot * swellBands * 9;
    out.fill(0, swellBands);
    gx?.fill(0, swellBands);
    gz?.fill(0, swellBands);
    for (let band = 0; band < Math.min(out.length, swellBands); band++, k += 9) {
      const p0 = a[k]! + fz * (a[k + 1]! + fz * a[k + 2]!);
      const p1 = a[k + 3]! + fz * (a[k + 4]! + fz * a[k + 5]!);
      const p2 = a[k + 6]! + fz * (a[k + 7]! + fz * a[k + 8]!);
      out[band] = p0 + fx * (p1 + fx * p2);
      if (gx) gx[band] = sx * (p1 + 2 * fx * p2);
      if (gz)
        gz[band] =
          sz *
          (a[k + 1]! +
            2 * fz * a[k + 2]! +
            fx * (a[k + 4]! + 2 * fz * a[k + 5]! + fx * (a[k + 7]! + 2 * fz * a[k + 8]!)));
    }
    return 1 - (south * (1 - tz) + north * tz);
  }
}

export const phaseGLSL = `
uniform highp sampler2D phaseMap;
uniform vec4 phaseBounds;
vec3 spline(float f){return vec3(.5*(.5-f)*(.5-f),.75-f*f,.5*(.5+f)*(.5+f));}
float phaseGroup(vec2 p,out vec4 phase,out vec4 gx,out vec4 gz){
  int n=textureSize(phaseMap,0).x;
  if(n==1){phase=vec4(0.);gx=vec4(0.);gz=vec4(0.);return 1.;}
  vec2 scale=float(n-1)*phaseBounds.zw;
  vec2 grid=clamp((p-phaseBounds.xy)*scale,-.5,float(n)-.5);
  vec2 centre=floor(grid+.5),f=grid-centre;
  vec3 wx=spline(f.x), wz=spline(f.y);
  vec3 dx=vec3(f.x-.5,-2.*f.x,f.x+.5)*scale.x;
  vec3 dz=vec3(f.y-.5,-2.*f.y,f.y+.5)*scale.y;
  phase=vec4(0.);gx=vec4(0.);gz=vec4(0.);
  for(int j=0;j<3;j++)for(int i=0;i<3;i++){
    ivec2 ij=clamp(ivec2(centre)+ivec2(i-1,j-1),ivec2(0),ivec2(n-1));
    vec4 value=texelFetch(phaseMap,ij,0);
    phase+=value*(wx[i]*wz[j]);gx+=value*(dx[i]*wz[j]);gz+=value*(wx[i]*dz[j]);
  }
  vec2 cell=max(grid,vec2(0.));
  vec4 coast=texelFetch(phaseMap,ivec2(cell)+ivec2(0,n),0);
  vec2 edge=mix(coast.xz,coast.yw,fract(cell.x));
  return 1.-mix(edge.x,edge.y,fract(cell.y));
}`;
