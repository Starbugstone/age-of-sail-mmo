/**
 * Pure mapping from sailing conditions to sound layer levels. Kept separate from Web Audio so the
 * mix can be unit-tested and tuned without a browser. All numbers are tuning defaults.
 */
import { clamp, type SeaStateId } from '@aos/contracts';

export interface SoundConditions {
  /** Apparent wind felt on deck, m/s. */
  readonly apparentWindMs: number;
  /** Ship speed through the water, m/s. */
  readonly speedMs: number;
  readonly seaState: SeaStateId;
  /** 0 = sails drawing nothing, 1 = fully drawing. */
  readonly sailFill: number;
  /** 0 = open sea, 1 = right at the surf line. */
  readonly shoreProximity: number;
  /** 0 = far camera, 1 = close chase camera: close views hear the ship more than the sea. */
  readonly closeness: number;
  /** 0..1 thunderstorm strength; defaults to 1 in the storm sea state and 0 otherwise. */
  readonly stormIntensity?: number;
}

export interface LayerLevels {
  /** Gain 0..1 for each layer before the bus and master volumes. */
  readonly wind: number;
  readonly windPitchHz: number;
  readonly sea: number;
  readonly bowWash: number;
  readonly surf: number;
  readonly canvas: number;
  /** Average creaks per second. */
  readonly creakRate: number;

  // Recorded layers: equal-power splits of `sea` and `wind` (calm² + rough² = sea²).
  readonly seaCalm: number;
  readonly seaRough: number;
  readonly windLight: number;
  readonly windStrong: number;
  /** Low-pass cutoff on the recorded wind: brighter as the wind rises. */
  readonly windBrightHz: number;

  // One-shots: average events per second and gain 0..1 per event.
  readonly creakGain: number;
  readonly heavyCreakRate: number;
  readonly canvasFlapRate: number;
  readonly canvasFlapGain: number;
  readonly gullRate: number;
  readonly gullGain: number;
  readonly thunderRate: number;
  readonly thunderGain: number;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const SEA_ENERGY: Record<SeaStateId, number> = { calm: 0.15, breeze: 0.35, rough: 0.65, storm: 1 };
/** Share of the rough-sea recording in the sea mix. */
const ROUGH_MIX: Record<SeaStateId, number> = { calm: 0, breeze: 0.15, rough: 0.6, storm: 1 };

const smoothstep = (lo: number, hi: number, v: number): number => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

export function emptyLayerLevels(): LayerLevels {
  return {
    wind: 0,
    windPitchHz: 0,
    sea: 0,
    bowWash: 0,
    surf: 0,
    canvas: 0,
    creakRate: 0,
    seaCalm: 0,
    seaRough: 0,
    windLight: 0,
    windStrong: 0,
    windBrightHz: 0,
    creakGain: 0,
    heavyCreakRate: 0,
    canvasFlapRate: 0,
    canvasFlapGain: 0,
    gullRate: 0,
    gullGain: 0,
    thunderRate: 0,
    thunderGain: 0,
  };
}

/** Writes the levels for `c` into `out` and returns it: no allocation, for the audio update loop. */
export function writeLayerLevels(c: SoundConditions, out: LayerLevels): LayerLevels {
  const o = out as Mutable<LayerLevels>;
  const wind = clamp(c.apparentWindMs / 20, 0, 1);
  const sea = SEA_ENERGY[c.seaState];
  const speed = clamp(c.speedMs / 6, 0, 1);
  const close = clamp(c.closeness, 0, 1);
  const shore = clamp(c.shoreProximity, 0, 1);
  const storm = clamp(c.stormIntensity ?? (c.seaState === 'storm' ? 1 : 0), 0, 1);

  o.wind = 0.08 + 0.5 * wind ** 1.3;
  o.windPitchHz = 380 + 900 * wind;
  o.sea = 0.18 + 0.45 * sea;
  o.bowWash = speed ** 1.5 * (0.25 + 0.45 * close);
  o.surf = 0.6 * shore ** 2;
  o.canvas = clamp(c.sailFill, 0, 1) * wind * (0.15 + 0.3 * close);
  o.creakRate = (0.08 + 0.5 * sea) * (0.4 + 0.6 * close);

  const rough = (ROUGH_MIX[c.seaState] * Math.PI) / 2;
  o.seaCalm = o.sea * Math.cos(rough);
  o.seaRough = o.sea * Math.sin(rough);
  const strong = (smoothstep(0.25, 0.85, wind) * Math.PI) / 2;
  o.windLight = o.wind * Math.cos(strong);
  o.windStrong = o.wind * Math.sin(strong);
  o.windBrightHz = 1500 + 6000 * wind;

  o.creakGain = 0.35 + 0.45 * close;
  o.heavyCreakRate = 0.25 * smoothstep(0.5, 1, sea) * (0.5 + 0.5 * close);
  o.canvasFlapRate = o.canvas > 0.01 ? 0.05 + 0.6 * o.canvas : 0;
  o.canvasFlapGain = clamp(0.2 + 1.2 * o.canvas, 0, 1);
  o.gullRate = shore < 0.05 ? 0 : 0.3 * shore ** 1.5 * (1 - 0.8 * storm);
  o.gullGain = 0.25 + 0.5 * shore;
  o.thunderRate = storm / 35;
  o.thunderGain = 0.45 + 0.5 * storm;
  return o;
}

export function layerLevels(c: SoundConditions): LayerLevels {
  return writeLayerLevels(c, emptyLayerLevels());
}
