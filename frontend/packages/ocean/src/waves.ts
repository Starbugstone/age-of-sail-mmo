import { TAU, type WaveSampler, type WaveSurfaceSample, type WeatherState, type WindState } from '@aos/contracts';
import definition from '@shared/data/ocean/spectrum.json';

import { SurfaceFootprint, gridGLSL } from './grid';
import { type PhaseAtlas, phaseGLSL, shoaling } from './dispersion';

// Second harmonic in quadrature makes the front steeper than the back without a new trig evaluation.
const peak = 0.29,
  lean = 0.24;
const normalise = 1 / Math.sqrt(1 + (peak * peak + lean * lean) / 4);
// Second-order bound harmonic. Normalise the variance and suppress the
// harmonic offshore before its doubled wavenumber reaches the grid limit.
const swellLimit = 0.16;
export function swellElevation(s: number, steepness: number, harmonic = 1) {
  const shape = Math.min(swellLimit, steepness) * harmonic;
  return (s + shape * (s * s - 0.5)) / Math.sqrt(1 + 0.25 * shape * shape);
}
// Share of the short wind waves that rise even where no swell reaches: the ripples of a harbour.
const windSeaInLee = 0.12;
const fundamentalFade = [0.65, 1.55] as const;
const harmonicFade = [0.55, 1.35] as const;
function resolvedBand(radians: number, range: readonly [number, number]) {
  const start = range[0],
    end = range[1];
  const u = Math.min(1, Math.max(0, (radians - start) / (end - start)));
  return 1 - u * u * (3 - 2 * u);
}
export const windElevation = (s: number, c: number, harmonic = 1) =>
  normalise * (s + harmonic * (peak * (s * s - 0.5) - lean * s * c));
const windTangent = (s: number, c: number, harmonic: number) =>
  normalise * (c + harmonic * (2 * peak * s * c - lean * (c * c - s * s)));
// Two broad crossing groups bend the four long swell fronts. Their analytic phase
// gradients enter the same refraction and fold bounds as the bathymetric phase.
const groupX = [0.029, -0.011] as const;
const groupZ = [0.013, 0.023] as const;
const groupFrequency = [0.055, 0.042] as const;
const groupBendX = [12, 6] as const;
const groupBendZ = [-8, 13] as const;
const groups = [0, 1] as const;
export class SwellSpread {
  x = 0;
  z = 0;
  xx = 0;
  xz = 0;
  zx = 0;
  zz = 0;
  set(x: number, z: number, t: number) {
    this.x = this.z = this.xx = this.xz = this.zx = this.zz = 0;
    for (const i of groups) {
      const phase = groupX[i] * x + groupZ[i] * z - groupFrequency[i] * t;
      const sine = Math.sin(phase),
        cosine = Math.cos(phase);
      this.x += groupBendX[i] * sine;
      this.z += groupBendZ[i] * sine;
      this.xx += groupBendX[i] * cosine * groupX[i];
      this.xz += groupBendX[i] * cosine * groupZ[i];
      this.zx += groupBendZ[i] * cosine * groupX[i];
      this.zz += groupBendZ[i] * cosine * groupZ[i];
    }
    return this;
  }
}
export const WAVE_COUNT = definition.bands.length;
// Two past crest passages, backtracked by the drift of spent foam at the surface.
const foamLag = definition.bands.map(({ lengthM }) => {
  const k = TAU / lengthM,
    omega = Math.sqrt(definition.gravityMs2 * k) - 0.55 * k;
  const phases = [1.65, 3.9].flatMap((age) => [Math.cos(age * omega), Math.sin(age * omega)]);
  return `vec4(${phases.map((v) => v.toFixed(8)).join(',')})`;
});
const groupGLSL = `const vec2 groupX=vec2(${groupX.join(',')}),groupZ=vec2(${groupZ.join(',')});
const vec2 groupBendX=vec2(${groupBendX.map((v) => v.toFixed(1)).join(',')}),groupBendZ=vec2(${groupBendZ.map((v) => v.toFixed(1)).join(',')});`;

/**
 * The four swells again, for the light of water beyond the even mesh: the same crests, bent by the same groups.
 * Each fades in exactly as the mesh sheds it and out again as a pixel outgrows it. Returns the slope and the
 * height as a share of all four. Offshore only: it leaves out the refraction over a shoaling bed.
 */
export const farSwellGLSL = `
${groupGLSL}
uniform mat4 farSwellK;
uniform vec4 farSwellA;
uniform vec2 farSwellGroup;
// A sine from two parabolas, given in turns. The true one runs at a quarter of the speed on integrated graphics.
vec2 arch(vec2 turns){vec2 u=fract(turns+.5)-.5;return u*(8.-16.*abs(u));}
vec4 arch(vec4 turns){vec4 u=fract(turns+.5)-.5;return u*(8.-16.*abs(u));}
vec3 farSwell(vec2 p,float footprintM,float heightM){
  vec2 group=arch(farSwellGroup+p.x*vec2(${groupX.map((v) => (v / TAU).toFixed(8)).join(',')})+p.y*vec2(${groupZ.map((v) => (v / TAU).toFixed(8)).join(',')}));
  vec2 bent=p+vec2(dot(groupBendX,group),dot(groupBendZ,group));
  vec4 turns=(farSwellK[0]*bent.x+farSwellK[1]*bent.y)*${(1 / TAU).toFixed(8)}+farSwellK[3];
  float spacing=max(8.5,(max(abs(p.x),abs(p.y))-440.)*.6);
  vec4 weight=farSwellA*smoothstep(${fundamentalFade.join(',')},farSwellK[2]*spacing)*(1.-smoothstep(.45,2.3,farSwellK[2]*footprintM));
  vec4 rise=arch(turns+.25)*weight;
  return vec3(dot(rise,farSwellK[0]),dot(rise,farSwellK[1]),dot(arch(turns),weight)/heightM);
}`;

// vec4(kx, kz, omega, phase), vec3(vertical amplitude, horizontal X, horizontal Z).
// Both consumers evaluate dot(k, undisplaced world XZ) - omega * lab seconds + phase.
export const waveGLSL = `
uniform vec4 waveK[${WAVE_COUNT}];
uniform vec3 waveA[${WAVE_COUNT}];
uniform float waveSeconds, amplitudeSum, slopeHeadroom;
uniform vec2 swellOrigin;
${groupGLSL}
${phaseGLSL}
${gridGLSL}

const vec4 foamLag[${WAVE_COUNT}]=vec4[${WAVE_COUNT}](${foamLag.join(',')});
// Open-water fraction of the last point evaluated: one in the open, less in the lee of dry ground.
float shoreExposure=1.;
void surfaceBandsAt(float seconds, vec2 p, float depth, float spacing, out vec3 offset, out vec3 normal, out vec3 crests) {
  offset = vec3(0.0);
  vec3 dx = vec3(1.,0.,0.), dz = vec3(0.,0.,1.);
  vec2 groupPhase=groupX*p.x+groupZ*p.y+swellOrigin-vec2(${groupFrequency.join(',')})*seconds;
  vec2 groupSin=sin(groupPhase),groupCos=cos(groupPhase);
  float shoreBreak=0., missingVariance=0.; vec2 history=vec2(0.);
  vec4 phases,gx,gz;
  float exposure=phaseGroup(p,phases,gx,gz);
  shoreExposure=exposure;
  float gain=clamp(pow(8./max(.5,depth),.25),1.,1.7);
  float breaker=min(gain,.33*max(0.,depth)/max(.00001,amplitudeSum));
  float lost=1.-breaker/gain;
  for (int i=0; i<${WAVE_COUNT}; ++i) {
    vec4 k=waveK[i]; vec3 a=waveA[i];
    float k0=k.z*k.z/${definition.gravityMs2};
    vec2 gradient=k.xy;float spread=0.;
    float localK=k0,scale=min(breaker,slopeHeadroom);
    if(i<4){
      vec2 bend=k.x*groupBendX+k.y*groupBendZ;
      spread=dot(bend,groupSin);
      vec2 d=bend*groupCos;
      gradient+=vec2(gx[i]+dot(d,groupX),gz[i]+dot(d,groupZ));
      localK=length(gradient);
      scale=min(breaker,slopeHeadroom*k0/max(.00001,localK));
    }
    scale*=i<4?exposure:mix(${windSeaInLee},1.,exposure);
    // Radians per mesh edge. Remove each band before the mesh can alias it into a longer wave.
    float edgePhase=localK*spacing;
    float resolved=1.-smoothstep(${fundamentalFade.join(',')},edgePhase);
    float slope=a.x*scale*localK;
    missingVariance+=.5*slope*slope*(1.-resolved*resolved);
    if(resolved<=0.)continue;
    a*=scale*resolved;
    float theta=(i<4?phases[i%4]+spread:0.)+dot(k.xy,p)-k.z*seconds+k.w, s=sin(theta), c=cos(theta);
    float y=s, tangent=c;
    float harmonic=1.-smoothstep(${harmonicFade.join(',')},2.*edgePhase);
    if(i<4){
      float shape=min(${swellLimit},waveA[i].x*k0)*harmonic;
      float norm=inversesqrt(1.+.25*shape*shape);
      y=(s+shape*(s*s-.5))*norm;
      tangent=c*(1.+2.*shape*s)*norm;
    }else{
      y=${normalise}*(s+harmonic*(${peak}*(s*s-.5)-${lean}*s*c));
      tangent=${normalise}*(c+harmonic*(${2 * peak}*s*c-${lean}*(c*c-s*s)));
    }
    offset += vec3(a.y*c,a.x*y,a.z*c);
    vec3 derivative=vec3(-a.y*s,a.x*tangent,-a.z*s);
    dx += derivative*gradient.x;
    dz += derivative*gradient.y;
    shoreBreak+=lost*max(0.,s)*waveA[i].x*resolved/max(.00001,amplitudeSum);
    #ifdef WATER_MEDIUM
    history.x+=dot(a.yz,gradient)*dot(vec2(s,c),foamLag[i].xy);
    #elif defined(WATER_HIGH)
    history+=dot(a.yz,gradient)*vec2(dot(vec2(s,c),foamLag[i].xy),dot(vec2(s,c),foamLag[i].zw));
    #endif
  }
  vec3 area=cross(dz,dx);
  normal=area.y>0.?area*inversesqrt(max(1.e-12,dot(area,area))):vec3(0.,1.,0.);
  crests=vec3(1.-area.y+shoreBreak,max(history.x,.78*history.y),missingVariance);
}
void surfaceBands(vec2 p, float depth, float spacing, out vec3 offset, out vec3 normal, out vec3 crests) {
  surfaceBandsAt(waveSeconds,p,depth,spacing,offset,normal,crests);
}
void surface(vec2 p,float depth,out vec3 offset,out vec3 normal,out float compression){
  vec3 crests;
  surfaceBands(p,depth,gridSpacing(p),offset,normal,crests);
  compression=crests.x;
}`;

export class Spectrum implements WaveSampler {
  resetSerial = 0;
  readonly footprint = new SurfaceFootprint();
  readonly k: number[] = [];
  readonly a: number[] = [];
  readonly shaderK: Float32Array;
  readonly swellOrigin = { x: 0, y: 0 };
  private readonly spread = new SwellSpread();
  readonly shaderA = new Float32Array(3 * WAVE_COUNT);
  /** The four swells by component, for farSwellGLSL: wavenumber east and north, its length, and the phase now in turns. */
  readonly farSwellK = new Float32Array(16);
  readonly farSwellA = new Float32Array(4);
  readonly farSwellGroup = { x: 0, y: 0 };
  slopeHeadroom = 1;
  constructor() {
    for (const b of definition.bands) {
      const k = TAU / b.lengthM,
        heading = (b.headingDeg * Math.PI) / 180;
      this.k.push(Math.sin(heading) * k, Math.cos(heading) * k, Math.sqrt(definition.gravityMs2 * k), 0);
      this.a.push(0, 0, 0);
    }
    this.shaderK = new Float32Array(this.k);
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
    this.swellOrigin.x =
      (groupX[0] * this.footprint.x + groupZ[0] * this.footprint.z - groupFrequency[0] * origin) % TAU;
    this.swellOrigin.y =
      (groupX[1] * this.footprint.x + groupZ[1] * this.footprint.z - groupFrequency[1] * origin) % TAU;
    const seconds = timeSec - origin;
    for (let i = 0; i < 4; i++) {
      const omega = this.k[4 * i + 2]!;
      this.farSwellK[i] = this.shaderK[4 * i]!;
      this.farSwellK[4 + i] = this.shaderK[4 * i + 1]!;
      this.farSwellK[8 + i] = omega ** 2 / definition.gravityMs2;
      this.farSwellK[12 + i] = ((this.shaderK[4 * i + 3]! - omega * seconds) / TAU) % 1;
      this.farSwellA[i] = this.shaderA[3 * i]!;
    }
    this.farSwellGroup.x = ((this.swellOrigin.x - groupFrequency[0] * seconds) / TAU) % 1;
    this.farSwellGroup.y = ((this.swellOrigin.y - groupFrequency[1] * seconds) / TAU) % 1;
    return seconds;
  }

  configure(weather: WeatherState, wind: WindState, seed: number): void {
    const energy = [0, 0];
    const tuning = definition.windSea;
    const windFraction = weather.windSeaFraction;
    const rolloffM = tuning.minimumRolloffM + tuning.rolloffPerHeight * weather.significantHeightM;
    let random = seed >>> 0;
    for (const [i, b] of definition.bands.entries()) {
      const direction = b.windSea ? wind.fromRad + Math.PI : weather.swellToRad;
      const alignment = (1 + Math.cos((b.headingDeg * Math.PI) / 180 - direction)) * 0.5;
      if (b.windSea) {
        // Wind headings in the data are offsets from downwind. Swell rays retain chart headings.
        const heading = direction + (b.headingDeg * Math.PI) / 180;
        this.k[i * 4] = (Math.sin(heading) * TAU) / b.lengthM;
        this.k[i * 4 + 1] = (Math.cos(heading) * TAU) / b.lengthM;
      }
      const period = TAU / this.k[i * 4 + 2]!;
      // Mature wind waves move energy out of the shortest bands. Keep crossing seas even at the peak.
      const peak = weather.peakPeriodSec * (b.windSea ? 0.53 : 1);
      const width = b.windSea ? 2.2 : 2.6;
      const spectralWeight = Math.exp(-0.5 * ((period - peak) / width) ** 2);
      const spread = b.windSea ? 1 : 0.12 + 0.88 * alignment ** 2;
      // Short waves saturate first. Repartition their variance before normalising each train.
      const tail = b.windSea ? 1 / Math.sqrt(1 + (rolloffM / b.lengthM) ** 4) : 1;
      const w = b.weight * spectralWeight * spread * tail;
      this.a[i * 3] = w;
      energy[Number(b.windSea)]! += w * w;
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      this.k[i * 4 + 3] = (random / 4294967296) * TAU;
    }
    let xx = 0,
      xz = 0,
      zz = 0;
    for (const [i, b] of definition.bands.entries()) {
      const fraction = b.windSea ? windFraction : 1 - windFraction;
      const amp =
        this.a[3 * i]! *
        weather.significantHeightM *
        Math.sqrt(fraction / (8 * Math.max(1e-30, energy[Number(b.windSea)]!)));
      this.a[3 * i] = amp;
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
      definition.maxHorizontalSlope / Math.max(1e-12, maxSlope),
    );
    for (let i = 0; i < WAVE_COUNT; i++) {
      const j = 4 * i,
        k = TAU / definition.bands[i]!.lengthM,
        qa = q * this.a[3 * i]!;
      this.a[3 * i + 1] = (qa * this.k[j]!) / k;
      this.a[3 * i + 2] = (qa * this.k[j + 1]!) / k;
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
  private readonly result = { height: 0, normal: { x: 0, y: 1, z: 0 } };

  get amplitudeSum() {
    return this.sum;
  }

  /** Weather transitions change amplitudes between frames. Refresh once per revision or blend step. */
  updateSamplingWeights(): void {
    this.sum = 0;
    let horizontalSlope = 0;
    for (let i = 0; i < WAVE_COUNT; i++) {
      const j = 3 * i,
        k0 = TAU / definition.bands[i]!.lengthM;
      this.sum += this.a[j]!;
      horizontalSlope += Math.hypot(this.a[j + 1]!, this.a[j + 2]!) * k0;
    }
    // The operator norm of the sum of horizontal derivatives is at most the sum
    // of their norms. Bound it even when refraction turns all gradients together.
    this.slopeHeadroom = 0.85 / Math.max(1e-8, horizontalSlope);
    for (let i = 0; i < WAVE_COUNT; i++) this.slopeLimit[i] = (this.slopeHeadroom * TAU) / definition.bands[i]!.lengthM;
    this.shaderK.set(this.k);
    this.shaderA.set(this.a);
  }

  private solve(x: number, z: number, time: number, withNormal: boolean): number {
    let px = x,
      pz = z;
    for (let pass = 0; ; pass++) {
      const depth = this.depthAt?.(px, pz) ?? 1000;
      const gain = depth >= 8 ? 1 : shoaling(depth);
      const breaker = Math.min(gain, (0.33 * Math.max(0, depth)) / Math.max(0.00001, this.sum));
      const exposure = this.field?.sample(px, pz, this.phases, this.gx, this.gz) ?? 1;
      const spacing = this.footprint.spacing(px, pz);
      const bend = this.spread.set(px, pz, time);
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
        const j = i * 4,
          kx = this.k[j]!,
          kz = this.k[j + 1]!;
        let gx = kx + this.gx[i]!,
          gz = kz + this.gz[i]!,
          spread = 0;
        if (i < 4) {
          spread = kx * bend.x + kz * bend.z;
          gx += kx * bend.xx + kz * bend.zx;
          gz += kx * bend.xz + kz * bend.zz;
        }
        const amp = this.a[3 * i]!,
          ax = this.a[3 * i + 1]!,
          az = this.a[3 * i + 2]!;
        const limit = this.slopeLimit[i]!;
        const k2 = gx * gx + gz * gz;
        let scale = breaker * breaker * k2 > limit * limit ? limit / Math.sqrt(k2) : breaker;
        scale *= i < 4 ? exposure : windSeaInLee + (1 - windSeaInLee) * exposure;
        const edgePhase = spacing > 0 ? Math.sqrt(k2) * spacing : 0;
        if (edgePhase > fundamentalFade[0]) scale *= resolvedBand(edgePhase, fundamentalFade);
        if (scale === 0) continue;
        const harmonic = 2 * edgePhase > harmonicFade[0] ? resolvedBand(2 * edgePhase, harmonicFade) : 1;
        const theta = this.phases[i]! + spread + kx * px + kz * pz - this.k[j + 2]! * time + this.k[j + 3]!;
        const cos = Math.cos(theta),
          sin = Math.sin(theta);
        const c = scale * cos,
          s = scale * sin;
        rx += ax * c;
        rz += az * c;
        const shape = i < 4 ? Math.min(swellLimit, (amp * this.k[j + 2]! ** 2) / definition.gravityMs2) * harmonic : 0;
        height += amp * scale * (i < 4 ? swellElevation(sin, shape) : windElevation(sin, cos, harmonic));
        xx -= ax * s * gx;
        xz -= ax * s * gz;
        zx -= az * s * gx;
        zz -= az * s * gz;
        if (withNormal) {
          const tangent =
            amp *
            scale *
            (i < 4
              ? (cos * (1 + 2 * shape * sin)) / Math.sqrt(1 + 0.25 * shape * shape)
              : windTangent(sin, cos, harmonic));
          xy += tangent * gx;
          zy += tangent * gz;
        }
      }
      const det = xx * zz - xz * zx;
      if (Math.abs(rx) + Math.abs(rz) < 0.00001 || pass === 7) {
        if (withNormal) {
          const nx = zy * zx - zz * xy,
            nz = xz * xy - xx * zy;
          const invLength = det > 0 ? 1 / Math.max(1e-6, Math.sqrt(nx * nx + det * det + nz * nz)) : 0;
          this.result.normal.x = nx * invLength;
          this.result.normal.y = det > 0 ? det * invLength : 1;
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
