import { TAU, type WaveSampler, type WeatherState, type WindState } from '@aos/contracts';
import definition from '@shared/data/ocean/spectrum.json';

export const WAVE_COUNT = definition.bands.length;
// vec4(kx, kz, omega, phase), vec4(vertical amplitude, horizontal X, horizontal Z, compression).
// Both consumers evaluate dot(k, undisplaced world XZ) - omega * lab seconds + phase.
export const waveGLSL = `
uniform vec4 waveK[${WAVE_COUNT}], waveA[${WAVE_COUNT}];
uniform float waveSeconds;
void surface(vec2 p, out vec3 offset, out vec3 normal, out float compression) {
  offset = vec3(0.0);
  vec3 dx = vec3(1.,0.,0.), dz = vec3(0.,0.,1.);
  compression = 0.;
  for (int i=0; i<${WAVE_COUNT}; ++i) {
    vec4 k=waveK[i], a=waveA[i];
    float theta=dot(k.xy,p)-k.z*waveSeconds+k.w, s=sin(theta), c=cos(theta);
    offset += vec3(a.y*c,a.x*s,a.z*c);
    vec3 derivative=vec3(-a.y*s,a.x*c,-a.z*s);
    dx += derivative*k.x;
    dz += derivative*k.y;
    compression += a.w*s;
  }
  normal=normalize(cross(dz,dx));
}`;

export class Spectrum implements WaveSampler {
  readonly k: number[] = [];
  readonly a: number[] = [];
  readonly shaderK: number[];
  constructor() {
    for (const b of definition.bands) {
      const k = TAU / b.lengthM,
        heading = (b.headingDeg * Math.PI) / 180;
      this.k.push(Math.sin(heading) * k, Math.cos(heading) * k, Math.sqrt(definition.gravityMs2 * k), 0);
      this.a.push(0, 0, 0, 0);
    }
    this.shaderK = this.k.slice();
  }

  /** Preserve sub-metre phase precision when lab time starts days into the regional epoch.
   * Fold complete intervals into each phase in double precision before the float32 upload. */
  shaderTime(timeSec: number): number {
    const origin = Math.floor(timeSec / 1024) * 1024;
    for (let j = 0; j < this.k.length; j += 4) {
      this.shaderK[j + 3] = (this.k[j + 3]! - this.k[j + 2]! * origin) % TAU;
    }
    return timeSec - origin;
  }

  configure(weather: WeatherState, wind: WindState, seed: number): void {
    const energy = [0, 0];
    let random = seed >>> 0;
    for (const [i, b] of definition.bands.entries()) {
      const direction = b.windSea ? wind.fromRad + Math.PI : weather.swellToRad;
      const alignment = (1 + Math.cos((b.headingDeg * Math.PI) / 180 - direction)) * 0.5;
      const period = TAU / this.k[i * 4 + 2]!;
      const spectralWeight = b.windSea ? 1 : Math.exp(-0.5 * ((period - weather.peakPeriodSec) / 2.3) ** 2);
      const w = b.weight * spectralWeight * (0.12 + 0.88 * alignment ** 2);
      this.a[i * 4] = w;
      energy[Number(b.windSea)]! += w * w;
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      this.k[i * 4 + 3] = (random / 4294967296) * TAU;
    }
    let slope = 0;
    for (const [i, b] of definition.bands.entries()) {
      const fraction = b.windSea ? weather.windSeaFraction : 1 - weather.windSeaFraction;
      const amp = this.a[4 * i]! * weather.significantHeightM * Math.sqrt(fraction / (8 * energy[Number(b.windSea)]!));
      this.a[4 * i] = amp;
      slope += (amp * TAU) / b.lengthM;
    }
    // Contractive horizontal map even with all crests aligned in a storm.
    const q = Math.min(definition.steepness, definition.maxHorizontalSlope / slope);
    for (let i = 0; i < WAVE_COUNT; i++) {
      const j = 4 * i,
        k = TAU / definition.bands[i]!.lengthM,
        qa = q * this.a[j]!;
      this.a[j + 1] = (qa * this.k[j]!) / k;
      this.a[j + 2] = (qa * this.k[j + 1]!) / k;
      this.a[j + 3] = qa * k;
    }
  }

  private px = 0;
  private pz = 0;
  private inverse(x: number, z: number, t: number): void {
    this.px = x;
    this.pz = z;
    for (let n = 0; n < 7; n++) {
      let dx = 0,
        dz = 0;
      for (let j = 0; j < this.k.length; j += 4) {
        const c = Math.cos(this.k[j]! * this.px + this.k[j + 1]! * this.pz - this.k[j + 2]! * t + this.k[j + 3]!);
        dx += this.a[j + 1]! * c;
        dz += this.a[j + 2]! * c;
      }
      const error = Math.abs(this.px - x + dx) + Math.abs(this.pz - z + dz);
      this.px = x - dx;
      this.pz = z - dz;
      if (error < 0.00015) break;
    }
  }
  heightAt(x: number, z: number, t: number): number {
    this.inverse(x, z, t);
    let height = 0;
    for (let j = 0; j < this.k.length; j += 4)
      height +=
        this.a[j]! * Math.sin(this.k[j]! * this.px + this.k[j + 1]! * this.pz - this.k[j + 2]! * t + this.k[j + 3]!);
    return height;
  }
  sample(x: number, z: number, t: number) {
    const height = this.heightAt(x, z, t);
    let xx = 1,
      xz = 0,
      xy = 0,
      zz = 1,
      zy = 0;
    for (let j = 0; j < this.k.length; j += 4) {
      const kx = this.k[j]!,
        kz = this.k[j + 1]!,
        theta = kx * this.px + kz * this.pz - this.k[j + 2]! * t + this.k[j + 3]!;
      const s = Math.sin(theta),
        c = this.a[j]! * Math.cos(theta);
      xx -= this.a[j + 1]! * s * kx;
      xz -= this.a[j + 1]! * s * kz;
      zz -= this.a[j + 2]! * s * kz;
      xy += c * kx;
      zy += c * kz;
    }
    const nx = zy * xz - zz * xy,
      ny = zz * xx - xz * xz,
      nz = xz * xy - xx * zy,
      len = Math.hypot(nx, ny, nz);
    return { height, normal: { x: nx / len, y: ny / len, z: nz / len } };
  }
}
