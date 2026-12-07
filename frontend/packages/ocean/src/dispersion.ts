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
  sample(x: number, z: number, out: Float64Array, gx?: Float64Array, gz?: Float64Array) {
    const n = this.size,
      b = this.bounds;
    const u = clamp(((x - b.minX) / (b.maxX - b.minX)) * (n - 1), 0, n - 1),
      v = clamp(((z - b.minZ) / (b.maxZ - b.minZ)) * (n - 1), 0, n - 1);
    const i = Math.min(n - 2, Math.floor(u)),
      j = Math.min(n - 2, Math.floor(v)),
      fx = u - i,
      fz = v - j;
    for (let band = 0; band < out.length; band++) {
      const p = 4 * ((Math.floor(band / 4) * n + j) * n + i) + (band % 4);
      const a = this.data[p]! * (1 - fx) + this.data[p + 4]! * fx,
        b = this.data[p + 4 * n]! * (1 - fx) + this.data[p + 4 * n + 4]! * fx;
      out[band] = a + (b - a) * fz;
      if (gx)
        gx[band] =
          u === 0 || u === n - 1
            ? 0
            : (((1 - fz) * (this.data[p + 4]! - this.data[p]!) +
                fz * (this.data[p + 4 * n + 4]! - this.data[p + 4 * n]!)) *
                (n - 1)) /
              (this.bounds.maxX - this.bounds.minX);
      if (gz) gz[band] = v === 0 || v === n - 1 ? 0 : ((b - a) * (n - 1)) / (this.bounds.maxZ - this.bounds.minZ);
    }
  }
}

export const phaseGLSL = `
uniform sampler2D phaseMap;
uniform vec4 phaseBounds;
void phaseGroup(vec2 p,int group,out vec4 phase,out vec4 gx,out vec4 gz){
  int n=textureSize(phaseMap,0).x;
  vec2 grid=clamp((p-phaseBounds.xy)*phaseBounds.zw,0.,1.)*float(n-1);
  ivec2 ij=ivec2(floor(grid)), end=ivec2(n-1);
  ivec2 tile=ivec2(0,group*n);
  vec2 f=fract(grid);
  vec4 a=texelFetch(phaseMap,tile+ij,0),b=texelFetch(phaseMap,tile+min(ij+ivec2(1,0),end),0);
  vec4 c=texelFetch(phaseMap,tile+min(ij+ivec2(0,1),end),0),d=texelFetch(phaseMap,tile+min(ij+1,end),0);
  vec4 south=mix(a,b,f.x),north=mix(c,d,f.x);
  phase=mix(south,north,f.y);
  gx=grid.x<=0.||grid.x>=float(n-1)?vec4(0.):mix(b-a,d-c,f.y)*float(n-1)*phaseBounds.z;
  gz=grid.y<=0.||grid.y>=float(n-1)?vec4(0.):(north-south)*float(n-1)*phaseBounds.w;
}`;
