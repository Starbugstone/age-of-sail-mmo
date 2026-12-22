import tones from '@shared/data/ocean/sea-tones.json';

export interface SeaTone {
  readonly deep: [number, number, number];
  readonly lit: [number, number, number];
  readonly glow: [number, number, number];
}

const channels = ['deep', 'lit', 'glow'] as const;
const KM_PER_DEGREE = 111.32;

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
