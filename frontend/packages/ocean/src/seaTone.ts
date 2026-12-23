import { clamp } from '@aos/contracts';
import tones from '@shared/data/ocean/sea-tones.json';

export interface SeaTone {
  readonly deep: [number, number, number];
  readonly lit: [number, number, number];
  readonly glow: [number, number, number];
}

const channels = ['deep', 'lit', 'glow'] as const;
const KM_PER_DEGREE = 111.32;

/** Tints of luminance one, and how far the water goes towards each: under a closed storm sky and at a low sun. */
const { storm, ember } = tones.skies;
const luma = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;

/** The water of this place under this sky: a storm greys it and a low sun takes it towards bottle green. */
export function seaUnderSky(place: SeaTone, dusk: number, overcast: number, out: SeaTone): SeaTone {
  const grey = storm.share * clamp((overcast - 0.35) / 0.55, 0, 1),
    green = ember.share * dusk * (1 - clamp(overcast, 0, 1));
  for (const name of channels) {
    const own = place[name],
      light = luma(own);
    for (let i = 0; i < 3; i++) {
      const low = own[i]! + (light * ember.tint[i]! - own[i]!) * green;
      out[name][i] = low + (light * storm.tint[i]! - low) * grey;
    }
  }
  return out;
}

export const createSeaTone = (): SeaTone => ({ deep: [0, 0, 0], lit: [0, 0, 0], glow: [0, 0, 0] });

/** Colour of clear open water at a place, blended between the seas around it (sea-tones.json). */
export function seaTone(latDeg: number, lonDeg: number, out: SeaTone = createSeaTone()): SeaTone {
  let total = tones.base.weight;
  for (const name of channels) for (let i = 0; i < 3; i++) out[name][i] = tones.base[name][i]! * total;
  for (const region of tones.regions) {
    const north = (latDeg - region.lat) * KM_PER_DEGREE;
    const east = (lonDeg - region.lon) * KM_PER_DEGREE * Math.cos((region.lat * Math.PI) / 180);
    const weight = Math.exp(-0.5 * ((north * north + east * east) / region.reachKm ** 2));
    total += weight;
    for (const name of channels) for (let i = 0; i < 3; i++) out[name][i]! += region[name][i]! * weight;
  }
  for (const name of channels) for (let i = 0; i < 3; i++) out[name][i]! /= total;
  return out;
}
