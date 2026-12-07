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
          // Waves incident from behind dry terrain start a new train at its seaward face.
          this.data[offset + 4 * at] =
            h <= 0 ? 0 : incoming + step * (finiteWaveNumber(k0, 0.5 * (h + Math.max(0, upstream))) - k0);
        }
      }
    });
  }
  // Quadratic B-spline interpolation keeps both phase and steepness continuous at cell edges.
  private wx = new Float64Array(3);
  private wz = new Float64Array(3);
  private dx = new Float64Array(3);
  private dz = new Float64Array(3);
  private axis(value: number, low: number, high: number, w: Float64Array, d: Float64Array) {
    const scale = (this.size - 1) / (high - low);
    const u = clamp((value - low) * scale, -0.5, this.size - 0.5),
      centre = Math.floor(u + 0.5),
      f = u - centre;
    w[0] = 0.5 * (0.5 - f) ** 2;
    w[1] = 0.75 - f * f;
    w[2] = 0.5 * (0.5 + f) ** 2;
    d[0] = (f - 0.5) * scale;
    d[1] = -2 * f * scale;
    d[2] = (f + 0.5) * scale;
    return centre - 1;
  }
  sample(x: number, z: number, out: Float64Array, gx?: Float64Array, gz?: Float64Array) {
    const n = this.size,
      b = this.bounds;
    const i = this.axis(x, b.minX, b.maxX, this.wx, this.dx),
      j = this.axis(z, b.minZ, b.maxZ, this.wz, this.dz);
    out.fill(0);
    gx?.fill(0);
    gz?.fill(0);
    for (let row = 0; row < 3; row++) {
      const p = clamp(j + row, 0, n - 1) * n;
      for (let col = 0; col < 3; col++) {
        const at = 4 * (p + clamp(i + col, 0, n - 1)),
          w = this.wx[col]! * this.wz[row]!;
        const sx = this.dx[col]! * this.wz[row]!,
          sz = this.wx[col]! * this.dz[row]!;
        for (let band = 0; band < out.length; band++) {
          const phase = this.data[at + (band >> 2) * 4 * n * n + (band % 4)]!;
          out[band]! += w * phase;
          if (gx) gx[band]! += sx * phase;
          if (gz) gz[band]! += sz * phase;
        }
      }
    }
  }
}

export const phaseGLSL = `
uniform highp sampler2D phaseMap;
uniform vec4 phaseBounds;
vec3 spline(float f){return vec3(.5*(.5-f)*(.5-f),.75-f*f,.5*(.5+f)*(.5+f));}
void phaseGroup(vec2 p,int group,out vec4 phase,out vec4 gx,out vec4 gz){
  int n=textureSize(phaseMap,0).x;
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
