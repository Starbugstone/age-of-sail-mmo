import { clamp } from '@aos/contracts';
import sky from '@shared/data/ocean/sky.json';
import type { SkyState } from './weather';

const { spanKm, spanHours, coverSwing, cirrus } = sky.character;

function hash(x: number, y: number, z: number, channel: number): number {
  let h =
    Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x6c8e9cf5) ^ Math.imul(z, 0x2545f491) ^ Math.imul(channel, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise over the chart and the clock, from zero to one. */
function wander(x: number, y: number, z: number, channel: number): number {
  const at = [x, y, z].map(Math.floor) as [number, number, number];
  const f = [x - at[0], y - at[1], z - at[2]].map((t) => t * t * (3 - 2 * t));
  let sum = 0;
  for (let corner = 0; corner < 8; corner++) {
    const bits = [corner & 1, (corner >> 1) & 1, corner >> 2];
    let w = 1;
    for (let i = 0; i < 3; i++) w *= bits[i] ? f[i]! : 1 - f[i]!;
    sum += w * hash(at[0] + bits[0]!, at[1] + bits[1]!, at[2] + bits[2]!, channel);
  }
  // Averaging eight corners crowds the middle: spread the values back over the range.
  return clamp(0.5 + (sum - 0.5) * 1.6, 0, 1);
}

/** What kind of sky stands over a place at an hour. */
export interface SkyCharacter {
  /** Share of the sky under low clouds. */
  readonly cumulus: number;
  /** Strength of the high ice cloud. */
  readonly cirrus: number;
  /** How high the tallest clouds climb. */
  readonly tower: number;
  /** Thickness of the summer haze at the horizon. */
  readonly haze: number;
  /** Mist lying on the water, at dawn after a quiet night. */
  readonly mist: number;
  /** Depth of colour at sunrise and sunset. */
  readonly ember: number;
}

export interface SkyPlace {
  readonly eastM: number;
  readonly northM: number;
  readonly utcMs: number;
}

/**
 * The sky's character is a pure function of the weather, the place and the clock, so every captain
 * in the same waters sees the same kind of sky. A cloud reading fixes the cover; without one the
 * cover wanders round the preset of the sea state.
 */
export function skyCharacter(
  weather: SkyState,
  observed: boolean,
  place: SkyPlace,
  sunY: number,
  morning: boolean,
  windMs: number,
): SkyCharacter {
  const x = place.eastM / (spanKm * 1000),
    z = place.northM / (spanKm * 1000),
    t = place.utcMs / (spanHours * 3_600_000);
  const roll = (channel: number) => wander(x + 7.3 * channel, z - 3.1 * channel, t + 0.37 * channel, channel);
  const open = 1 - clamp(weather.overcast / 0.6, 0, 1);
  const cover = clamp(weather.cloudCover + (observed ? 0 : (roll(1) - 0.55) * coverSwing * open), 0, 1);
  const ice = clamp((roll(2) - 0.28) / 0.6, 0, 1) * cirrus;
  const summer = 0.5 - 0.5 * Math.cos(((place.utcMs / 86_400_000 + 10) % 365.25) * ((2 * Math.PI) / 365.25));
  const quiet = 1 - clamp((windMs - 4) / 6, 0, 1);
  const early = morning ? clamp((sunY + 0.12) / 0.1, 0, 1) * (1 - clamp((sunY - 0.1) / 0.25, 0, 1)) : 0;
  return {
    cumulus: cover * (1 - 0.35 * ice * open),
    cirrus: ice * (1 - 0.8 * weather.overcast),
    tower: clamp(roll(3) * 1.15 - 0.1 + 0.5 * weather.precipitation, 0, 1),
    haze: clamp((roll(4) * 0.75 + 0.25) * (0.35 + 0.65 * summer), 0, 1) * open,
    mist: early * clamp(0.25 + roll(5), 0, 1) * (0.35 + 0.65 * quiet) * open,
    ember: roll(6),
  };
}
