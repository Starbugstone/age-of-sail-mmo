import { angleDelta, clamp, wrapAngle, type EnvironmentState, type WeatherState } from '@aos/contracts';
import defaults from '@shared/data/ocean/weather.json';
import { Spectrum } from './waves';

const keys = Object.keys(defaults.presets.calm) as (keyof WeatherState)[];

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

  constructor(initial: EnvironmentState, seed = defaults.seed) {
    this.seed = seed;
    this.windFromRad = initial.wind.fromRad;
    this.windSpeedMs = initial.wind.speedMs;
    this.env = initial;
    this.to = this.from = defaults.presets[initial.seaState];
    this.weather = { ...this.to };
    this.waves.configure(this.to, initial.wind, seed);
  }
  set(env: EnvironmentState, immediate = false, seed = this.seed, effectiveSec = this.time): void {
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
    this.to = defaults.presets[env.seaState];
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
    this.time = t;
    this.sample(t);
  }
  private sample(t: number): void {
    if (!this.duration) return;
    const u = clamp((t - this.start) / this.duration, 0, 1),
      f = u * u * (3 - 2 * u);
    this.windFromRad = wrapAngle(this.fromAngle + angleDelta(this.fromAngle, this.env.wind.fromRad) * f);
    this.windSpeedMs = this.fromSpeed + (this.env.wind.speedMs - this.fromSpeed) * f;
    for (const key of keys) this.weather[key] = this.from[key] + (this.to[key] - this.from[key]) * f;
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
