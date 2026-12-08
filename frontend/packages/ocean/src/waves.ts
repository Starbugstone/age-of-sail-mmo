import { TAU, type WaveSampler, type WaveSurfaceSample, type WeatherState, type WindState } from '@aos/contracts';
import definition from '@shared/data/ocean/spectrum.json';

import { SurfaceFootprint, gridGLSL } from './grid';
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
${gridGLSL}

const vec2 foamLag[${WAVE_COUNT}]=vec2[${WAVE_COUNT}](${foamLag.join(',')});
void surfaceBands(vec2 p, float depth, float spacing, out vec3 offset, out vec3 normal, out vec3 crests) {
  offset = vec3(0.0);
  vec3 dx = vec3(1.,0.,0.), dz = vec3(0.,0.,1.);
  float shoreBreak=0., oldFold=0., missingVariance=0.;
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
    float resolved=1.-smoothstep(.6,1.6,localK*spacing);
    float slope=a.x*scale*localK;
    missingVariance+=.5*slope*slope*(1.-resolved*resolved);
    a*=scale*resolved;
    float theta=phases[i/4][i%4]+dot(k.xy,p)-k.z*waveSeconds+k.w, s=sin(theta), c=cos(theta);
    offset += vec3(a.y*c,a.x*s,a.z*c);
    vec3 derivative=vec3(-a.y*s,a.x*c,-a.z*s);
    dx += derivative*gradient.x;
    dz += derivative*gradient.y;
    shoreBreak+=lost*max(0.,s)*waveA[i].x*resolved/max(.00001,amplitudeSum);
    #ifdef WATER_HIGH
    oldFold+=dot(a.yz,gradient)*dot(vec2(s,c),foamLag[i]);
    #endif
  }
  vec3 area=cross(dz,dx);
  normal=normalize(area);
  crests=vec3(1.-area.y+shoreBreak,oldFold,missingVariance);
}
void surface(vec2 p,float depth,out vec3 offset,out vec3 normal,out float compression){
  vec3 crests;
  surfaceBands(p,depth,gridSpacing(p),offset,normal,crests);
  compression=crests.x;
}`;

export class Spectrum implements WaveSampler {
  readonly footprint = new SurfaceFootprint();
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
      this.shaderK[j + 3] =
        (this.k[j + 3]! + this.k[j]! * this.footprint.x + this.k[j + 1]! * this.footprint.z - this.k[j + 2]! * origin) %
        TAU;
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
      const spread = b.windSea ? 0.025 + 0.975 * alignment ** 8 : 0.12 + 0.88 * alignment ** 2;
      const w = b.weight * spectralWeight * spread;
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
    this.updateSamplingWeights();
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
  private readonly gx = new Float64Array(WAVE_COUNT);
  private readonly gz = new Float64Array(WAVE_COUNT);
  private sum = 0;
  private readonly slopeLimit = new Float64Array(WAVE_COUNT);
  private readonly predictorSkip = new Uint8Array(WAVE_COUNT);
  private hasPredictorSkip = false;
  private readonly result = { height: 0, normal: { x: 0, y: 1, z: 0 } };

  get amplitudeSum() {
    return this.sum;
  }

  /** Weather transitions change amplitudes between frames. Refresh once per revision or blend step. */
  updateSamplingWeights(): void {
    let remainingOffsetM = 0.01;
    this.sum = 0;
    this.hasPredictorSkip = false;
    for (let i = 0; i < WAVE_COUNT; i++) {
      const j = 4 * i,
        amp = this.a[j]!,
        length = definition.bands[i]!.lengthM;
      this.sum += amp;
      this.slopeLimit[i] = Math.max(0.32, (amp * TAU) / length);
      // The first inverse prediction may omit at most 1 cm of horizontal displacement in total,
      // including maximum shoaling (1.7). The accepted solution always uses the complete spectrum.
      const offsetM = 1.7 * Math.hypot(this.a[j + 1]!, this.a[j + 2]!);
      const skip = length < 18 && offsetM <= remainingOffsetM;
      if (skip) remainingOffsetM -= offsetM;
      this.predictorSkip[i] = Number(skip);
      this.hasPredictorSkip ||= skip;
    }
  }

  private solve(x: number, z: number, time: number, withNormal: boolean): number {
    let px = x,
      pz = z;
    for (let pass = 0; ; pass++) {
      const depth = this.depthAt?.(px, pz) ?? 1000;
      const gain = depth >= 8 ? 1 : shoaling(depth);
      const breaker = Math.min(gain, (0.39 * Math.max(0, depth)) / Math.max(0.00001, this.sum));
      this.field?.sample(px, pz, this.phases, this.gx, this.gz);
      const spacing = this.footprint.spacing(px, pz);
      const predicting = pass === 0 && this.hasPredictorSkip;
      let rx = px - x,
        rz = pz - z,
        xx = 1,
        xz = 0,
        zx = 0,
        zz = 1,
        height = 0,
        xy = 0,
        zy = 0;
      for (let i = 0; i < WAVE_COUNT; i++) {
        if (predicting && this.predictorSkip[i]) continue;
        const j = i * 4,
          kx = this.k[j]!,
          kz = this.k[j + 1]!;
        const gx = kx + this.gx[i]!,
          gz = kz + this.gz[i]!;
        const amp = this.a[j]!,
          ax = this.a[j + 1]!,
          az = this.a[j + 2]!;
        const limit = this.slopeLimit[i]!;
        const scaledAmp = amp * breaker;
        const k2 = gx * gx + gz * gz;
        let scale = scaledAmp * scaledAmp * k2 > limit * limit ? limit / (amp * Math.sqrt(k2)) : breaker;
        if (spacing > 0) {
          const u = Math.min(1, Math.max(0, Math.sqrt(k2) * spacing - 0.6));
          scale *= 1 - u * u * (3 - 2 * u);
        }
        const theta = this.phases[i]! + kx * px + kz * pz - this.k[j + 2]! * time + this.k[j + 3]!;
        const c = scale * Math.cos(theta),
          s = scale * Math.sin(theta);
        rx += ax * c;
        rz += az * c;
        height += amp * s;
        xx -= ax * s * gx;
        xz -= ax * s * gz;
        zx -= az * s * gx;
        zz -= az * s * gz;
        if (withNormal) {
          xy += amp * c * gx;
          zy += amp * c * gz;
        }
      }
      const det = xx * zz - xz * zx;
      if ((!predicting && Math.abs(rx) + Math.abs(rz) < 0.00001) || pass === 7) {
        if (withNormal) {
          const nx = zy * zx - zz * xy,
            nz = xz * xy - xx * zy;
          const invLength = 1 / Math.hypot(nx, det, nz);
          this.result.normal.x = nx * invLength;
          this.result.normal.y = det * invLength;
          this.result.normal.z = nz * invLength;
        }
        return height;
      }
      // Newton uses the GPU's horizontal Jacobian. Near a singular fold use the fixed-point
      // correction and re-evaluate the exact local depth, shoaling and spline at the new point.
      if (det > 0.25) {
        px -= (zz * rx - xz * rz) / det;
        pz -= (xx * rz - zx * rx) / det;
      } else {
        px -= rx;
        pz -= rz;
      }
    }
  }

  heightAt(x: number, z: number, time: number): number {
    return this.solve(x, z, time, false);
  }

  sample(x: number, z: number, time: number): WaveSurfaceSample {
    this.result.height = this.solve(x, z, time, true);
    return this.result;
  }
}
