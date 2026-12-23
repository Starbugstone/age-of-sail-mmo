import { clamp } from '@aos/contracts';
import sky from '@shared/data/ocean/sky.json';

const { fromPrecipitation, slotSec, chance, riseSec, fallSec } = sky.lightning;

const hash = (n: number, channel: number) => {
  const x = Math.sin(n * 12.9898 + channel * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

export interface Strike {
  /** Brightness of the sky it lights, zero to one. */
  readonly glow: number;
  /** Brightness of the bolt itself: shorter than the glow. */
  readonly bolt: number;
  readonly bearing: number;
  readonly distanceM: number;
  readonly seed: number;
}

const dark: Strike = { glow: 0, bolt: 0, bearing: 0, distanceM: 1, seed: 0 };

/**
 * The lightning at a moment, from the clock alone: every captain in a storm sees the same strike.
 * At most one strike falls in each slot, late enough that two never come close together, and each is
 * one soft swell of light. There is no flicker (photosensitivity).
 */
export function strikeAt(utcSec: number, precipitation: number): Strike {
  const might = clamp((precipitation - fromPrecipitation) / 0.25, 0, 1);
  if (might <= 0) return dark;
  const slot = Math.floor(utcSec / slotSec);
  // Seeds stay small enough for exact sines.
  const n = slot % 100_000;
  if (hash(n, 1) > chance * might) return dark;
  const age = utcSec - slot * slotSec - (1 + hash(n, 2) * (slotSec * 0.55));
  if (age < 0 || age > fallSec * 6) return dark;
  const rise = clamp(age / riseSec, 0, 1);
  const glow = rise * rise * (3 - 2 * rise) * Math.exp(-Math.max(0, age - riseSec) / fallSec);
  return {
    glow: glow * (0.55 + 0.45 * hash(n, 3)),
    bolt: rise * Math.exp(-Math.max(0, age - riseSec) / (fallSec * 0.32)),
    bearing: hash(n, 4) * 2 * Math.PI,
    distanceM: 3200 + 5200 * hash(n, 5),
    seed: n % 997,
  };
}
