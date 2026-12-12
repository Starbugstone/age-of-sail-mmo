/** The stern settles first. Restored results resume at the saved age. */
export function foundering(age: number) {
  const phase = Math.max(0, Math.min(1, age / 5));
  const drop = phase * phase;
  return { depth: 34 * drop, list: 0.92 * phase, pitch: 0.48 * Math.sin(Math.PI * phase) };
}
export function recoil(ageSec: number, strength: number): number {
  return ageSec < 0 || ageSec > 3 ? 0 : 0.11 * strength * Math.sin(6 * ageSec) * Math.exp(-1.6 * ageSec);
}

/** Damped displacement in metres. Only used on the visual camera target. */
export function shock(age: number) {
  return age < 0 || age > 0.7 ? 0 : Math.sin(34 * age) * Math.exp(-6 * age);
}
