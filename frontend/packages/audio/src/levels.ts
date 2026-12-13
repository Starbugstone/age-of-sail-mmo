/**
 * Pure mapping from sailing conditions to sound layer levels. Kept separate from Web Audio so the
 * mix can be unit-tested and tuned without a browser. All numbers are tuning defaults.
 */
import { clamp, type SeaStateId } from '@aos/contracts';
import { boilLoudness, boilNearness } from './boil';

export interface SoundConditions {
  /** Normalised proximity to the waterfront and activity in the streets. */
  readonly town?: { waterfront: number; voices: number; yard: number } | null;
  /** Apparent wind felt on deck, m/s. */
  readonly apparentWindMs: number;
  /** Ship speed through the water, m/s. */
  readonly speedMs: number;
  /** 0 when lifting clear or in flat water, 1 for a full crest encounter at the bow. */
  readonly bowImpact?: number;
  readonly seaState: SeaStateId;
  /** 0 = sails drawing nothing, 1 = fully drawing. */
  readonly sailFill: number;
  /** 0 = open sea, 1 = right at the surf line. */
  readonly shoreProximity: number;
  /** 0 = far camera, 1 = close chase camera: close views hear the ship more than the sea. */
  readonly closeness: number;
  /** 0..1 thunderstorm strength; defaults to 1 in the storm sea state and 0 otherwise. */
  readonly stormIntensity?: number;
  /**
   * The nearest tuna boil that is drawn now (`hearBoils`): metres to the edge of its churned water
   * and its strength, 0–1. Left out, or a strength of 0, when no boil is drawn: nothing is heard.
   */
  readonly boilDistanceM?: number;
  readonly boilStrength?: number;
  /**
   * The ship's own gulls that are drawn now within hearing of the camera: how many, metres to the
   * nearest, and where it is across the view (-1 hard left, 1 hard right). Left out, or a count of
   * 0, when none is drawn (open sea beyond their range, night, a storm): none calls.
   */
  readonly gullCount?: number;
  readonly gullDistanceM?: number;
  readonly gullBearing?: number;
  /** Under reduced motion no fish leaps: the boil is only the water the shoal stirs, and quieter. */
  readonly reducedMotion?: boolean;
}

export interface LayerLevels {
  /** Gain 0..1 for each layer before the bus and master volumes. */
  readonly market: number;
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
  /** Where a call is placed, -1 left to 1 right, and how far either side of that at random. */
  readonly gullPan: number;
  readonly gullPanSpread: number;
  readonly thunderRate: number;
  readonly thunderGain: number;

  /** The churning water of the nearest drawn tuna boil; 0 with none drawn or out of hearing. */
  readonly boil: number;
  /** Gain of one fish falling back in. The engine plays these when told to, not at a rate. */
  readonly fishSplashGain: number;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const SEA_ENERGY: Record<SeaStateId, number> = { calm: 0.15, breeze: 0.35, rough: 0.65, storm: 1 };
/** Share of the rough-sea recording in the sea mix. */
const ROUGH_MIX: Record<SeaStateId, number> = { calm: 0, breeze: 0.15, rough: 0.6, storm: 1 };

const smoothstep = (lo: number, hi: number, v: number): number => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The ship's gulls are at their full level this close to the camera and unheard this far off, metres. */
export const GULL_FULL_AT_M = 60;
export const GULL_HEARD_FROM_M = 400;
/** Calls per second from a full company close by, before the engine's gap between calls. */
const GULL_COMPANY_RATE = 0.3;
const GULL_COMPANY_FULL = 6;
/** The widest a gull call is panned. */
const GULL_PAN = 0.85;

/** 0 at `GULL_HEARD_FROM_M` and beyond, 1 at `GULL_FULL_AT_M` and nearer. */
export function gullNearness(distanceM: number): number {
  if (!(distanceM < GULL_HEARD_FROM_M)) return 0;
  return Math.min(1, (GULL_HEARD_FROM_M - distanceM) / (GULL_HEARD_FROM_M - GULL_FULL_AT_M));
}
/** 0–1: how much calling `count` gulls make; a pair is over half a full company. */
const gullCompany = (count: number): number => Math.sqrt(clamp(count / GULL_COMPANY_FULL, 0, 1));

export function emptyLayerLevels(): LayerLevels {
  return {
    market: 0,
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
    gullPan: 0,
    gullPanSpread: 0,
    thunderRate: 0,
    thunderGain: 0,
    boil: 0,
    fishSplashGain: 0,
  };
}

const silent = emptyLayerLevels();

/** Writes the levels for `c` into `out` and returns it: no allocation, for the audio update loop. */
export function writeLayerLevels(c: SoundConditions, out: LayerLevels): LayerLevels {
  const o = out as Mutable<LayerLevels>;
  if (c.town) {
    // Reset every sailing cue, even when arriving directly from a shoal or storm.
    Object.assign(o, silent);
    const water = clamp(c.town.waterfront, 0, 1);
    const yard = clamp(c.town.yard, 0, 1);
    o.market = 0.46 * clamp(c.town.voices, 0, 1);
    o.sea = o.seaCalm = 0.025 + water * 0.43;
    o.wind = o.windLight = 0.08 + 0.07 * water;
    o.windPitchHz = 450;
    o.windBrightHz = 1850;
    o.gullRate = 0.15 * water;
    o.gullGain = 0.38 * water;
    o.gullPanSpread = 0.8;
    o.creakRate = 0.045 * water + 0.23 * yard;
    o.creakGain = 0.16 * water + 0.36 * yard;
    return o;
  }
  o.market = 0;
  const wind = clamp(c.apparentWindMs / 20, 0, 1);
  const sea = SEA_ENERGY[c.seaState];
  const speed = clamp(c.speedMs / 6, 0, 1);
  const impact = c.bowImpact ?? 0;
  const entry = c.reducedMotion || !Number.isFinite(impact) ? 0 : clamp(impact, 0, 1);
  const close = clamp(c.closeness, 0, 1);
  const shore = clamp(c.shoreProximity, 0, 1);
  const storm = clamp(c.stormIntensity ?? (c.seaState === 'storm' ? 1 : 0), 0, 1);

  o.wind = 0.08 + 0.5 * wind ** 1.3;
  o.windPitchHz = 380 + 900 * wind;
  o.sea = 0.18 + 0.45 * sea;
  // Both wash voices already glide to this target, smoothing entry and release between HUD ticks.
  o.bowWash = speed ** 1.5 * (0.25 + 0.45 * close) * (1 + 0.18 * entry);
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
  // A tuna boil: churned water from `BOIL_HEARD_FROM_M`, full close by; single splashes carry a
  // little better than the churn; and the birds working it call as the ship comes up on them.
  const boilStrength = clamp(c.boilStrength ?? 0, 0, 1);
  const boilNear = boilStrength > 0 ? boilNearness(c.boilDistanceM ?? Infinity) : 0;
  o.boil = 0.55 * boilLoudness(c.boilDistanceM ?? Infinity, boilStrength) * (c.reducedMotion ? 0.6 : 1);
  o.fishSplashGain = c.reducedMotion ? 0 : boilStrength * boilNear ** 1.5;
  const boilBirds = boilStrength * boilNear ** 1.5;

  // The ship's own gulls call when they are drawn: a full company close by about every six seconds
  // once the engine's gap between calls is added, fewer birds less often, and fainter with range.
  const company = gullCompany(c.gullCount ?? 0);
  const companyNear = company > 0 ? gullNearness(c.gullDistanceM ?? Infinity) : 0;
  const companyRate = companyNear > 0 ? GULL_COMPANY_RATE * company * (0.5 + 0.5 * companyNear) : 0;
  const otherRate = (shore < 0.05 ? 0 : 0.3 * shore ** 1.5) + 0.45 * boilBirds;

  o.gullRate = (otherRate + companyRate) * (1 - 0.8 * storm);
  o.gullGain = 0.25 + 0.5 * Math.max(shore, boilBirds, companyNear);
  // Calls of the company come from where its nearest bird is; the shore's and the boil's from anywhere.
  const fromCompany = companyRate > 0 ? companyRate / (otherRate + companyRate) : 0;
  o.gullPan = fromCompany > 0 ? fromCompany * GULL_PAN * clamp(c.gullBearing ?? 0, -1, 1) : 0;
  o.gullPanSpread = GULL_PAN - (GULL_PAN - 0.2) * fromCompany;
  o.thunderRate = storm / 35;
  o.thunderGain = 0.45 + 0.5 * storm;
  return o;
}

export function layerLevels(c: SoundConditions): LayerLevels {
  return writeLayerLevels(c, emptyLayerLevels());
}
