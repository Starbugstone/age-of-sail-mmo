import { TAU, type WaveSampler, type WeatherState, type WindState } from '@aos/contracts';
import definition from '@shared/data/ocean/spectrum.json';

import { type PhaseAtlas, phaseGLSL, shoaling } from './dispersion';

export const WAVE_COUNT = definition.bands.length;
// A one-second-old crest at the same parcel, using angle addition with the current sine/cosine.
const foamLag = definition.bands.map(({ lengthM }) => {
  const angle = Math.sqrt((definition.gravityMs2 * TAU) / lengthM);
  return `vec2(${Math.cos(angle).toFixed(8)},${Math.sin(angle).toFixed(8)})`;
});
// vec4(kx, kz, omega, phase), vec4(vertical amplitude, horizontal X, horizontal Z, compression).
// Both consumers evaluate dot(k, undisplaced world XZ) - omega * lab seconds + phase.
export const waveGLSL = `
uniform vec4 waveK[${WAVE_COUNT}], waveA[${WAVE_COUNT}];
uniform float waveSeconds, amplitudeSum;
${phaseGLSL}

const vec2 foamLag[${WAVE_COUNT}]=vec2[${WAVE_COUNT}](${foamLag.join(',')});
void surfaceBands(vec2 p, float depth, float spacing, out vec3 offset, out vec3 normal, out vec2 crests) {
  offset = vec3(0.0);
  vec3 dx = vec3(1.,0.,0.), dz = vec3(0.,0.,1.);
  float shoreBreak=0., oldFold=0.;
  vec4 phases[3],gx[3],gz[3];
  for(int g=0;g<3;g++) phaseGroup(p,g,phases[g],gx[g],gz[g]);
  float gain=clamp(pow(8./max(.5,depth),.25),1.,1.7);
  float breaker=min(gain,.39*max(0.,depth)/max(.00001,amplitudeSum));
  float lost=1.-breaker/gain;
  for (int i=0; i<${WAVE_COUNT}; ++i) {
    vec4 k=waveK[i], a=waveA[i];
    float k0=length(k.xy);
    vec2 gradient=k.xy+vec2(gx[i/4][i%4],gz[i/4][i%4]);
    float localK=length(gradient);
    float scale=min(breaker,max(.32,a.x*k0)/max(.00001,a.x*localK));
    // Radians per mesh edge. Remove each band before the mesh can alias it into a longer wave.
    float resolved=1.-smoothstep(.85,2.7,localK*spacing);
    a*=scale*resolved;
    float theta=phases[i/4][i%4]+dot(k.xy,p)-k.z*waveSeconds+k.w, s=sin(theta), c=cos(theta);
    offset += vec3(a.y*c,a.x*s,a.z*c);
    vec3 derivative=vec3(-a.y*s,a.x*c,-a.z*s);
    dx += derivative*gradient.x;
    dz += derivative*gradient.y;
    shoreBreak+=lost*max(0.,s)*waveA[i].x*resolved/max(.00001,amplitudeSum);
    oldFold+=dot(a.yz,gradient)*dot(vec2(s,c),foamLag[i]);
  }
  vec3 area=cross(dz,dx);
  normal=normalize(area);
  crests=vec2(1.-area.y+shoreBreak,oldFold);
}
void surface(vec2 p,float depth,out vec3 offset,out vec3 normal,out float compression){
  vec2 crests;
  surfaceBands(p,depth,0.,offset,normal,crests);
  compression=crests.x;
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
      // Mature wind waves move energy out of the shortest bands. Keep crossing seas even at the peak.
      const peak = weather.peakPeriodSec * (b.windSea ? 0.53 : 1);
      const width = b.windSea ? 1.65 : 2.6;
      const spectralWeight = Math.exp(-0.5 * ((period - peak) / width) ** 2);
      const w = b.weight * spectralWeight * (0.32 + 0.68 * alignment ** 2);
      this.a[i * 4] = w;
      energy[Number(b.windSea)]! += w * w;
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      this.k[i * 4 + 3] = (random / 4294967296) * TAU;
    }
    let xx = 0,
      xz = 0,
      zz = 0;
    for (const [i, b] of definition.bands.entries()) {
      const fraction = b.windSea ? weather.windSeaFraction : 1 - weather.windSeaFraction;
      const amp = this.a[4 * i]! * weather.significantHeightM * Math.sqrt(fraction / (8 * energy[Number(b.windSea)]!));
      this.a[4 * i] = amp;
      const k = TAU / b.lengthM;
      const dirX = this.k[4 * i]! / k,
        dirZ = this.k[4 * i + 1]! / k;
      xx += amp * k * dirX * dirX;
      xz += amp * k * dirX * dirZ;
      zz += amp * k * dirZ * dirZ;
    }
    // Largest eigenvalue bounds compression along any heading, including the all-crests case.
    const maxSlope = (xx + zz + Math.hypot(xx - zz, 2 * xz)) / 2;
    const q = Math.min(
      definition.steepness * (0.62 + 0.95 * weather.breaking),
      definition.maxHorizontalSlope / maxSlope,
    );
    for (let i = 0; i < WAVE_COUNT; i++) {
      const j = 4 * i,
        k = TAU / definition.bands[i]!.lengthM,
        qa = q * this.a[j]!;
      this.a[j + 1] = (qa * this.k[j]!) / k;
      this.a[j + 2] = (qa * this.k[j + 1]!) / k;
      this.a[j + 3] = qa * k;
    }
  }

  depthAt?: (x: number, z: number) => number;
  private field?: PhaseAtlas;
  set atlas(value: PhaseAtlas | undefined) {
    this.field = value;
    if (!value) {
      this.phases.fill(0);
      this.gx.fill(0);
      this.gz.fill(0);
    }
  }
  get atlas() {
    return this.field;
  }
  private readonly phases = new Float64Array(WAVE_COUNT);
  private readonly scales = new Float64Array(WAVE_COUNT);
  private readonly gx = new Float64Array(WAVE_COUNT);
  private readonly gz = new Float64Array(WAVE_COUNT);
  get amplitudeSum() {
    let sum = 0;
    for (let j = 0; j < this.a.length; j += 4) sum += this.a[j]!;
    return sum;
  }

  private local(x: number, z: number) {
    const depth = this.depthAt?.(x, z) ?? 1000;
    this.atlas?.sample(x, z, this.phases, this.gx, this.gz);
    const breaker = Math.min(shoaling(depth), (0.39 * Math.max(0, depth)) / Math.max(0.00001, this.amplitudeSum));
    for (let i = 0; i < WAVE_COUNT; i++) {
      const localK = Math.hypot(this.k[i * 4]! + this.gx[i]!, this.k[i * 4 + 1]! + this.gz[i]!);
      this.scales[i] = Math.min(
        breaker,
        Math.max(0.32, (this.a[4 * i]! * TAU) / definition.bands[i]!.lengthM) /
          Math.max(0.00001, this.a[4 * i]! * localK),
      );
    }
  }
  private px = 0;
  private pz = 0;
  private inverse(x: number, z: number, t: number): void {
    this.px = x;
    this.pz = z;
    for (let n = 0; n < 7; n++) {
      this.local(this.px, this.pz);
      let dx = 0,
        dz = 0;
      for (let j = 0; j < this.k.length; j += 4) {
        const c =
          this.scales[j / 4]! *
          Math.cos(
            this.phases[j / 4]! + this.k[j]! * this.px + this.k[j + 1]! * this.pz - this.k[j + 2]! * t + this.k[j + 3]!,
          );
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
    this.local(this.px, this.pz);
    let height = 0;
    for (let j = 0; j < this.k.length; j += 4)
      height +=
        this.a[j]! *
        this.scales[j / 4]! *
        Math.sin(
          this.phases[j / 4]! + this.k[j]! * this.px + this.k[j + 1]! * this.pz - this.k[j + 2]! * t + this.k[j + 3]!,
        );
    return height;
  }
  sample(x: number, z: number, t: number) {
    const height = this.heightAt(x, z, t);
    let xx = 1,
      xz = 0,
      zx = 0,
      xy = 0,
      zz = 1,
      zy = 0;
    for (let j = 0; j < this.k.length; j += 4) {
      const kx = this.k[j]! + this.gx[j / 4]!,
        kz = this.k[j + 1]! + this.gz[j / 4]!,
        theta =
          this.phases[j / 4]! + this.k[j]! * this.px + this.k[j + 1]! * this.pz - this.k[j + 2]! * t + this.k[j + 3]!;
      const s = this.scales[j / 4]! * Math.sin(theta),
        c = this.scales[j / 4]! * this.a[j]! * Math.cos(theta);
      xx -= this.a[j + 1]! * s * kx;
      xz -= this.a[j + 1]! * s * kz;
      zx -= this.a[j + 2]! * s * kx;
      zz -= this.a[j + 2]! * s * kz;
      xy += c * kx;
      zy += c * kz;
    }
    const nx = zy * zx - zz * xy,
      ny = zz * xx - xz * zx,
      nz = xz * xy - xx * zy,
      len = Math.hypot(nx, ny, nz);
    return { height, normal: { x: nx / len, y: ny / len, z: nz / len } };
  }
}
