import type { SkyVector } from './celestial';

export function starDirection(star: readonly number[], utcMs: number): SkyVector {
  const years = (utcMs - Date.UTC(2000, 0, 1, 12)) / (365.25 * 86400000);
  const ra = star[1]! + years * star[5]!;
  const dec = star[2]! + years * star[6]!;
  return { x: Math.cos(dec) * Math.cos(ra), y: Math.cos(dec) * Math.sin(ra), z: Math.sin(dec) };
}
export function starTint(bv: number): number[] {
  const t = Math.max(0, Math.min(1, (bv + 0.3) / 2));
  return [0.76 + 0.24 * t, 0.85 + 0.02 * t, 1 - 0.34 * t];
}
