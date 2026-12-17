import {
  angleDelta,
  clamp,
  wrapAngle,
  type EnvironmentState,
  type SkyObservation,
  type WeatherState,
} from '@aos/contracts';
import sky from '@shared/data/ocean/sky.json';
import spectrum from '@shared/data/ocean/spectrum.json';
import defaults from '@shared/data/ocean/weather.json';
import { Spectrum } from './waves';

const keys = Object.keys(defaults.presets.calm) as (keyof WeatherState)[];
type SkyKey = 'cloudCover' | 'overcast' | 'precipitation';
export type SkyState = Pick<WeatherState, SkyKey>;
const skyKeys: readonly SkyKey[] = ['cloudCover', 'overcast', 'precipitation'];

function smooth(from: number, to: number, x: number): number {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * The painted sky for an observed cloud fraction and rain amount (docs/weather-service.md#sky-on-the-client).
 * `cloudCover` is the shader's cover parameter, measured so the deck covers the observed fraction of the
 * sky overhead. A near-full sky and rain close the grey deck (`overcast`); rain also falls (`precipitation`).
 */
export function observedSky(observation: SkyObservation): SkyState {
  const { coverCurve, overcast, rain } = sky.observed;
  const cloud = clamp(observation.cloud, 0, 1);
  let cover = coverCurve[0]![1]!;
  for (let i = 1; i < coverCurve.length; i++) {
    const [f0, c0] = coverCurve[i - 1] as [number, number];
    const [f1, c1] = coverCurve[i] as [number, number];
    if (cloud <= f1) {
      cover = c0 + ((c1 - c0) * (cloud - f0)) / (f1 - f0);
      break;
    }
  }
  const wet = smooth(rain.fromMm, rain.fullMm, Math.max(0, observation.rainMm));
  return {
    cloudCover: cover,
    overcast: Math.min(
      0.96,
      overcast.max * smooth(overcast.fromCloud, overcast.toCloud, cloud) + rain.overcast * wet * cloud,
    ),
    precipitation: rain.precipitation * wet,
  };
}

// Preset height describes the fully developed sea. A lull removes local
// chop, without transferring its energy into the persistent swell.
function seaAtWind(env: EnvironmentState): WeatherState {
  const preset = defaults.presets[env.seaState];
  const speed = clamp(env.wind.speedMs / spectrum.windSea.developmentSpeedMs, 0, 1);
  const local = preset.windSeaFraction * speed * (2 - speed);
  // Breeze spans sheltered light air and a developed fresh breeze. At
  // its quiet end half the swell height persists (a quarter of its energy).
  // Apply the same envelope to both trains so their relative share and
  // propagation directions survive the transition.
  const build = clamp((env.wind.speedMs - 2) / 7.5, 0, 1);
  const exposure = env.seaState === 'breeze' ? 0.25 + 0.75 * build * build * (3 - 2 * build) : 1;
  const energy = 1 - preset.windSeaFraction + local;
  const spilling = clamp(env.wind.speedMs / 11, 0, 1);
  return {
    ...preset,
    significantHeightM: preset.significantHeightM * Math.sqrt(energy * exposure),
    windSeaFraction: local / energy,
    breaking: preset.breaking * Math.sqrt(exposure) * (0.36 + 0.64 * spilling * spilling * (3 - 2 * spilling)),
  };
}

/** A revision blends fixed world-space modes at the same epoch. Changing wind never rotates an
 * existing wave through the hull. A second change begins at the current interpolated spectrum. */
export class MarineClimate {
  readonly waves = new Spectrum();
  readonly weather: { -readonly [K in keyof WeatherState]: WeatherState[K] };
  windFromRad: number;
  windSpeedMs: number;
  private fromAngle = 0;
  private fromSpeed = 0;
  private readonly target = new Spectrum();
  private startA: number[] = [];
  private startPhase: number[] = [];
  private from: WeatherState;
  private to: WeatherState;
  private start = 0;
  private duration = 0;
  private time = 0;
  private env: EnvironmentState;
  private seed: number;
  /** Observed sky being approached; undefined means the sea-state preset. */
  private skyTarget: SkyState | undefined;
  private skyObservation: SkyObservation | undefined;
  /** The painted sky once it has been observed at least once; before that the preset blend drives it. */
  private skyNow: { -readonly [K in SkyKey]: number } | undefined;

  constructor(initial: EnvironmentState, seed = defaults.seed) {
    this.seed = seed;
    this.windFromRad = initial.wind.fromRad;
    this.windSpeedMs = initial.wind.speedMs;
    this.env = initial;
    this.to = this.from = seaAtWind(initial);
    this.weather = { ...this.to };
    this.waves.configure(this.to, initial.wind, seed);
    this.observe(initial, true);
  }
  set(env: EnvironmentState, immediate = false, seed = this.seed, effectiveSec = this.time): void {
    this.observe(env, immediate);
    const changed =
      this.seed !== seed ||
      env.seaState !== this.env.seaState ||
      env.wind.fromRad !== this.env.wind.fromRad ||
      env.wind.speedMs !== this.env.wind.speedMs;
    this.seed = seed;
    if (!changed) return;
    this.blendTo(env, effectiveSec, defaults.transitionSec);
    if (immediate) {
      this.sample(effectiveSec + defaults.transitionSec);
      // A paused preset edit replaces the water under every hull at once.
      this.waves.resetSerial++;
    }
  }
  /** Hold the actual blend, including any wave trains partway through a direction change. */
  hold(env: EnvironmentState): void {
    this.env = env;
    this.duration = 0;
  }
  blendTo(env: EnvironmentState, effectiveSec: number, durationSec: number): void {
    this.env = env;
    this.fromAngle = this.windFromRad;
    this.fromSpeed = this.windSpeedMs;
    this.from = { ...this.weather };
    this.to = seaAtWind(env);
    this.target.configure(this.to, env.wind, this.seed);
    this.startA = this.waves.a.slice();
    this.startPhase = this.waves.k.slice();
    this.start = effectiveSec;
    this.duration = durationSec;
    this.sample(this.time);
  }
  advance(t: number): void {
    // Ocean and sky share the same climate. Sample once even on a paused render loop.
    if (t === this.time) return;
    const dt = Math.max(0, t - this.time);
    this.time = t;
    this.sample(t);
    this.approachSky(dt);
  }
  /**
   * Follow the observed sky. Each new reading only moves the target: the painted sky closes on it
   * exponentially, so readings every few seconds or minutes make one continuous change. Until the
   * first reading the sky follows the sea-state preset; a lost reading eases back to that preset.
   */
  private observe(env: EnvironmentState, immediate: boolean): void {
    const next = env.sky;
    if (next?.cloud === this.skyObservation?.cloud && next?.rainMm === this.skyObservation?.rainMm) return;
    this.skyObservation = next;
    if (!next && !this.skyNow) return;
    this.skyNow ??= {
      cloudCover: this.weather.cloudCover,
      overcast: this.weather.overcast,
      precipitation: this.weather.precipitation,
    };
    this.skyTarget = next ? observedSky(next) : undefined;
    if (immediate) this.approachSky(Infinity);
  }
  private approachSky(dt: number): void {
    if (!this.skyNow) return;
    const target = this.skyTarget ?? defaults.presets[this.env.seaState];
    const k = dt === Infinity ? 1 : 1 - Math.exp(-dt / sky.observed.approachSec);
    for (const key of skyKeys) this.skyNow[key] += (target[key] - this.skyNow[key]) * k;
    this.applySky();
  }
  private applySky(): void {
    if (this.skyNow) for (const key of skyKeys) this.weather[key] = this.skyNow[key];
  }
  private sample(t: number): void {
    if (!this.duration) return;
    const u = clamp((t - this.start) / this.duration, 0, 1),
      f = u * u * (3 - 2 * u);
    this.windFromRad = wrapAngle(this.fromAngle + angleDelta(this.fromAngle, this.env.wind.fromRad) * f);
    this.windSpeedMs = this.fromSpeed + (this.env.wind.speedMs - this.fromSpeed) * f;
    for (const key of keys) this.weather[key] = this.from[key] + (this.to[key] - this.from[key]) * f;
    this.applySky();
    for (let i = 0; i < this.startA.length; i++) {
      this.waves.a[i] = this.startA[i]! + (this.target.a[i]! - this.startA[i]!) * f;
    }
    for (let j = 0; j < this.startPhase.length; j += 4) {
      this.waves.k[j + 3] = this.startPhase[j + 3]! + angleDelta(this.startPhase[j + 3]!, this.target.k[j + 3]!) * f;
      if (this.startPhase[j] === this.target.k[j] && this.startPhase[j + 1] === this.target.k[j + 1]) continue;
      // Retire one direction at a time. Rotating a live plane wave sweeps its phase
      // arbitrarily fast across distant chart coordinates.
      const band = j / 4;
      const change = 0.13 + ((band * 5) % 8) * 0.105;
      const newTrain = u >= change;
      const visibility = Math.min(1, Math.abs(u - change) / 0.12);
      const envelope = visibility * visibility * (3 - 2 * visibility);
      const k = newTrain ? this.target.k : this.startPhase;
      const amps = newTrain ? this.target.a : this.startA;
      this.waves.k[j] = k[j]!;
      this.waves.k[j + 1] = k[j + 1]!;
      for (let d = 0; d < 3; d++) this.waves.a[3 * band + d] = amps[3 * band + d]! * envelope;
    }
    this.waves.updateSamplingWeights();
    if (u === 1) this.duration = 0;
  }
}
