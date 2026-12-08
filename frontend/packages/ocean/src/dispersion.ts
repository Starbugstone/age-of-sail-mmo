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

/** A stationary ray phase atlas. Four bands share each RGBA texel, atlas strips stacked vertically. */
export class PhaseAtlas {
  readonly data: Float32Array;
  constructor(
    readonly bounds: Bounds2,
    depthAt: (x: number, z: number) => number,
    readonly size = 257,
  ) {
    const n = size,
      dx = (bounds.maxX - bounds.minX) / (n - 1),
      dz = (bounds.maxZ - bounds.minZ) / (n - 1);
    const depth = new Float32Array(n * n);
    this.data = new Float32Array(n * n * 4 * Math.ceil(definition.bands.length / 4));
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) depth[j * n + i] = depthAt(bounds.minX + i * dx, bounds.minZ + j * dz);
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
  }
}

export const phaseGLSL = `
uniform highp sampler2D phaseMap;
uniform vec4 phaseBounds;
vec3 spline(float f){return vec3(.5*(.5-f)*(.5-f),.75-f*f,.5*(.5+f)*(.5+f));}
void phaseGroup(vec2 p,int group,out vec4 phase,out vec4 gx,out vec4 gz){
  int n=textureSize(phaseMap,0).x;
  if(n==1){phase=vec4(0.);gx=vec4(0.);gz=vec4(0.);return;}
  vec2 scale=float(n-1)*phaseBounds.zw;
  vec2 grid=clamp((p-phaseBounds.xy)*scale,-.5,float(n)-.5);
  vec2 centre=floor(grid+.5),f=grid-centre;
  vec3 wx=spline(f.x), wz=spline(f.y);
  vec3 dx=vec3(f.x-.5,-2.*f.x,f.x+.5)*scale.x;
  vec3 dz=vec3(f.y-.5,-2.*f.y,f.y+.5)*scale.y;
  phase=vec4(0.);gx=vec4(0.);gz=vec4(0.);
  for(int j=0;j<3;j++)for(int i=0;i<3;i++){
    ivec2 ij=clamp(ivec2(centre)+ivec2(i-1,j-1),ivec2(0),ivec2(n-1));
    vec4 value=texelFetch(phaseMap,ij+ivec2(0,group*n),0);
    phase+=value*(wx[i]*wz[j]);gx+=value*(dx[i]*wz[j]);gz+=value*(wx[i]*dz[j]);
  }
}`;
