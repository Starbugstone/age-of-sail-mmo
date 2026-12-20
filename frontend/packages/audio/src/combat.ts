/** Recorded layers from the sound manifest, in seconds.
 * Offset is in the source, duration and delay in playback time. */
type Layer = readonly [file: string, offset: number, duration: number, rate: number, gain: number, delay: number];

// Keep the first pressure peak on contact. The breaking crest follows it
// across the wrist, then the lighter spray falls back over the next two seconds.
const water = {
  'kraken-breach': [
    ['kraken-surge.mp3', 0.02, 2.82, 0.78, 1.16, 0],
    ['kraken-curl.mp3', 0.02, 2.34, 0.79, 0.65, 0.36],
  ],
  'kraken-strike': [
    ['kraken-thump.mp3', 0.035, 1.51, 0.7, 0.95, 0],
    ['kraken-breaker.mp3', 0.023, 2.88, 0.74, 1.5, 0],
    ['kraken-spray.mp3', 0.065, 2.44, 0.87, 1.12, 0.08],
  ],
  'kraken-lift': [['kraken-curl.mp3', 0.065, 2.12, 0.95, 0.88, 0]],
  'kraken-dive': [
    ['kraken-foam.mp3', 0.02, 2.93, 0.73, 1.24, 0],
    ['kraken-surge.mp3', 0.22, 2.19, 0.95, 0.78, 0.59],
  ],
} as const satisfies Record<string, readonly Layer[]>;

export const impacts = {
  ...water,
  muster: [
    ['boarding.mp3', 0.6, 1.5, 0.94, 0.76, 0],
    ['creak-3.mp3', 0.15, 1.05, 0.92, 0.74, 0.38],
  ],
  release: [
    ['canvas-5.mp3', 0.235, 0.34, 1.25, 0.95, 0],
    ['anchor-splash.mp3', 0.15, 1.48, 1.23, 0.66, 0.22],
  ],
  rescue: [
    ['oar-stroke.mp3', 0.18, 0.56, 1.05, 0.67, 0],
    ['creak-3.mp3', 0.1, 1.2, 1.14, 0.68, 0.32],
    ['windlass.mp3', 0.24, 1.64, 0.98, 0.57, 0.93],
  ],
  fire: [
    ['canvas-5.mp3', 0.235, 0.38, 0.78, 1.25, 0],
    ['thunder-4.mp3', 0.29, 1.65, 1.18, 1.1, 0],
    ['canvas-5.mp3', 0.235, 0.45, 0.6, 0.9, 0.105],
    ['thunder-1.mp3', 1.67, 1.4, 1.32, 0.62, 0.18],
    ['creak-2.mp3', 0.23, 0.95, 0.83, 0.55, 0.35],
  ],
  splash: [
    ['anchor-splash.mp3', 0.12, 1.65, 1.04, 0.74, 0],
    ['anchor-splash.mp3', 0.15, 1.3, 1.35, 0.43, 0.16],
  ],
  // The throat starts first. A much slower, higher rasp cuts through the
  // surf only as the mandible opens all the way. Leave a gap before impact.
  'kraken-call': [
    ['kraken-rattle.mp3', 0.14, 2.11, 1.08, 0.68, 0],
    ['kraken-throat.mp3', 0.012, 1.78, 0.76, 0.92, 0.08],
    ['kraken-bark.mp3', 0.025, 1.27, 0.56, 0.85, 0.28],
  ],
  'kraken-screech': [
    ['kraken-throat.mp3', 0.01, 2.16, 0.61, 1.16, 0],
    ['kraken-cry.mp3', 0.025, 2.13, 0.975, 1.01, 0.055],
    ['kraken-rasp.mp3', 0.008, 1.46, 0.43, 0.76, 0.54],
    ['kraken-bark.mp3', 1.404, 1.08, 0.61, 0.73, 1.06],
  ],
  'kraken-snarl': [
    ['kraken-rattle.mp3', 0.2, 2.17, 0.93, 1, 0],
    ['kraken-bark.mp3', 1.42, 1.33, 0.52, 1.05, 0.035],
    ['kraken-inhale.mp3', 0.04, 1.93, 1.045, 1.03, 0.19],
    ['kraken-rasp.mp3', 0.82, 1.22, 0.56, 0.73, 0.84],
  ],
  grapple: [
    ['anchor-run.mp3', 0.04, 1.12, 1.23, 0.93, 0],
    ['creak-3.mp3', 0.1, 1.5, 0.87, 1, 0.32],
    ['windlass.mp3', 0.24, 1.82, 1.2, 0.77, 0.71],
  ],
  crossing: [
    ['boarding.mp3', 0.4, 2.85, 0.89, 1.23, 0],
    ['canvas-5.mp3', 0.21, 0.38, 0.76, 0.58, 0.08],
    ['oar-stroke.mp3', 0.1, 0.55, 1.28, 0.75, 0.41],
    ['anchor-run.mp3', 0.58, 0.41, 1.64, 0.8, 0.89],
    ['creak-2.mp3', 0.09, 0.94, 1.3, 0.8, 1.41],
  ],
  clash: [
    ['boarding.mp3', 3.3, 2.6, 0.96, 1.25, 0],
    ['anchor-run.mp3', 0.11, 0.34, 1.75, 1, 0],
    ['canvas-5.mp3', 0.16, 0.52, 0.86, 0.64, 0.31],
    ['anchor-run.mp3', 0.53, 0.39, 1.52, 1, 0.85],
    ['anchor-run.mp3', 0.35, 0.49, 1.81, 0.95, 1.48],
  ],
  captured: [
    ['boarding.mp3', 6.9, 2.6, 1.08, 1.35, 0],
    ['canvas-5.mp3', 0.1, 0.66, 1, 0.9, 0.09],
    ['windlass.mp3', 0.2, 1.35, 1.28, 0.56, 0.63],
  ],
  repelled: [
    ['groan-1.mp3', 0.1, 2.3, 0.71, 1.12, 0],
    ['anchor-splash.mp3', 0.09, 1.61, 0.91, 0.94, 0.13],
    ['boarding.mp3', 4.8, 1.74, 0.72, 0.69, 0.14],
  ],
  scrape: [['creak-2.mp3', 0.1, 0.9, 0.81, 0.56, 0]],
  ram: [
    ['thunder-1.mp3', 1.69, 1, 0.9, 0.95, 0],
    ['creak-3.mp3', 0.19, 1.32, 0.68, 1.5, 0],
    ['canvas-5.mp3', 0.24, 0.38, 0.46, 1.3, 0.04],
    ['anchor-splash.mp3', 0.13, 1.56, 0.8, 0.86, 0.08],
    ['groan-1.mp3', 0.11, 2.5, 0.82, 1.45, 0.07],
  ],
  hit: [
    ['thunder-4.mp3', 0.28, 1.4, 1.34, 0.68, 0],
    ['canvas-5.mp3', 0.24, 0.44, 0.6, 0.91, 0.32],
    ['creak-1.mp3', 0.23, 1.5, 0.85, 0.95, 0.33],
  ],
  block: [
    ['thunder-4.mp3', 0.28, 1.4, 1.34, 0.65, 0],
    ['anchor-splash.mp3', 0.13, 1.2, 1, 0.95, 0.35],
  ],
} as const satisfies Record<string, readonly Layer[]>;

export type Impact = keyof typeof impacts;
export type KrakenImpact = Extract<Impact, `kraken-${string}`>;

/** Play ready layers once. Return false if a recording is still missing. */
export function playImpact(
  ctx: BaseAudioContext,
  bus: AudioNode,
  clips: ReadonlyMap<string, AudioBuffer>,
  kind: Impact,
  pace = 1,
  strength = 1,
  progress?: { elapsed: number; played: Set<number> },
) {
  const now = ctx.currentTime;
  let complete = true;
  for (const [index, [file, offset, length, rate, volume, delay]] of impacts[kind].entries()) {
    if (progress?.played.has(index)) continue;
    // A late layer joins the cue in progress, keeping the original end time.
    const wait = delay / pace - (progress?.elapsed ?? 0);
    const skip = Math.max(0, -wait);
    const duration = length / pace - skip;
    if (duration <= 0) continue;
    const buffer = clips.get(file);
    if (!buffer) {
      complete = false;
      continue;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate * pace;
    const gain = ctx.createGain();
    const start = now + Math.max(0, wait);
    const level = volume * strength;
    gain.gain.setValueAtTime(0, start);
    if (kind in water) {
      // The swell and spray have their own dynamics. Preserve the attack
      // at the front of the wave and taper just the last part of the wash.
      gain.gain.linearRampToValueAtTime(level, start + Math.min(0.005, duration * 0.1));
      gain.gain.setValueAtTime(level, start + duration * 0.76);
      gain.gain.linearRampToValueAtTime(0, start + duration);
    } else if (kind.startsWith('kraken-')) {
      // Keep the rise and fall of the actual breath. A short impact
      // envelope would cut the cry off before its loudest syllable.
      gain.gain.linearRampToValueAtTime(level, start + duration * 0.1);
      gain.gain.setValueAtTime(level, start + duration * 0.79);
      gain.gain.linearRampToValueAtTime(0, start + duration);
    } else {
      gain.gain.linearRampToValueAtTime(level, start + 0.005);
      gain.gain.setValueAtTime(level, start + duration * 0.24);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    }
    source.connect(gain).connect(bus);
    source.start(start, offset + skip * rate * pace);
    source.stop(start + duration);
    progress?.played.add(index);
  }
  return complete;
}
