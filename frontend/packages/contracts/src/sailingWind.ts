import type { WindState } from './model';
import voyage from '@shared/data/sailing/voyage.json';

/**
 * Wind speed the sails drive with. Real light air would leave ships crawling, so the speed is
 * lifted to at least sailingWindFloorMs and the lift fades linearly to nothing at
 * sailingWindFullMs. Direction is untouched; sea state, gale and drift keep the real speed.
 */
export function sailingWindMs(realMs: number): number {
  const floor = voyage.sailingWindFloorMs;
  const full = voyage.sailingWindFullMs;
  const real = Math.max(0, realMs);
  return real >= full ? real : floor + (1 - floor / full) * real;
}

/** Assisted wind for the helm display. Use once before computing apparent wind for cloth, heel and audio. */
export function sailingWind<W extends WindState>(wind: W): W {
  return { ...wind, speedMs: sailingWindMs(wind.speedMs) };
}
