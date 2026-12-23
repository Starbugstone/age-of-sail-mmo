/**
 * What is awake ashore, by the sun and the month. Pure, so the hours can be unit-tested.
 * All numbers are tuning defaults.
 */
const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** 0 in the dead of night, 1 through the working day, by local solar hour. Without one it is day. */
export function daylight(hour = 12): number {
  return smooth(5, 7, hour) * (1 - smooth(18.5, 20.5, hour));
}

/** Crickets by month in the Mediterranean, January first. */
const CRICKETS = [0, 0, 0, 0.15, 0.6, 1, 1, 1, 0.8, 0.4, 0, 0];

/** 0–1: the crickets of a warm night. */
export function insectSong(hour = 12, month = 0): number {
  return (CRICKETS[month] ?? 0) * (1 - daylight(hour));
}

export type Breath = 'whale' | 'dolphin';
const BREATH: Record<Breath, { fullM: number; farM: number; gain: number }> = {
  whale: { fullM: 80, farM: 1100, gain: 0.55 },
  dolphin: { fullM: 15, farM: 110, gain: 0.22 },
};

/** Gain of an animal's breath at a range, 0 out of hearing. */
export function breathGain(kind: Breath, distanceM: number): number {
  const { fullM, farM, gain } = BREATH[kind];
  if (!(distanceM < farM)) return 0;
  return gain * Math.min(1, (farM - distanceM) / (farM - fullM)) ** 2;
}

const SOUND_MS = 343;
export interface Clap {
  /** Seconds from the flash until it is heard. */
  readonly delaySec: number;
  readonly gain: number;
  /** Air takes the crack out of a far strike and leaves the roll. */
  readonly cutoffHz: number;
}
export function clapOf(distanceM: number): Clap {
  const d = Math.max(0, distanceM);
  return { delaySec: d / SOUND_MS, gain: 0.95 / (1 + d / 4500), cutoffHz: 350 + 4650 * Math.exp(-d / 2500) };
}

/**
 * Lets each drawn breath be heard once: the same animal is not offered again while its spout lasts,
 * and a pod does not puff all together.
 */
export function createBreathGate(sameSec = 2.5, gapSec = 0.3) {
  let lastId = NaN,
    lastAt = -Infinity;
  return {
    offer(id: number, distanceM: number, nowSec: number): boolean {
      if (!Number.isFinite(distanceM)) return false;
      const since = nowSec - lastAt;
      if (since >= 0 && since < (id === lastId ? sameSec : gapSec)) return false;
      lastId = id;
      lastAt = nowSec;
      return true;
    },
  };
}
