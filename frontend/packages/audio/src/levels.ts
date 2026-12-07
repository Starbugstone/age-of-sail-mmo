/**
 * Pure mapping from sailing conditions to sound layer levels. Kept separate from Web Audio so the
 * mix can be unit-tested and tuned without a browser.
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
}

export interface LayerLevels {
  /** Gain 0..1 for each layer before the master volume. */
  readonly wind: number;
  readonly windPitchHz: number;
  readonly sea: number;
  readonly bowWash: number;
  readonly surf: number;
  readonly canvas: number;
  /** Average creaks per second. */
  readonly creakRate: number;
}

const SEA_ENERGY: Record<SeaStateId, number> = { calm: 0.15, breeze: 0.35, rough: 0.65, storm: 1 };

export function layerLevels(c: SoundConditions): LayerLevels {
  const wind = clamp(c.apparentWindMs / 20, 0, 1);
  const sea = SEA_ENERGY[c.seaState];
  const speed = clamp(c.speedMs / 6, 0, 1);
  const close = clamp(c.closeness, 0, 1);
  return {
    wind: 0.08 + 0.5 * wind ** 1.3,
    windPitchHz: 380 + 900 * wind,
    sea: 0.18 + 0.45 * sea,
    bowWash: speed ** 1.5 * (0.25 + 0.45 * close),
    surf: 0.6 * clamp(c.shoreProximity, 0, 1) ** 2,
    canvas: clamp(c.sailFill, 0, 1) * wind * (0.15 + 0.3 * close),
    creakRate: (0.08 + 0.5 * sea) * (0.4 + 0.6 * close),
  };
}
