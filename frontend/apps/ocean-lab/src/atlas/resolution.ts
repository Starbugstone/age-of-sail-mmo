import type { QualityPreset } from '@aos/contracts';

// Automatic graphics keep the frame rate by rendering the 3D view at a lower resolution than the
// window when the graphics card cannot keep up. The HUD and charts are HTML and stay sharp.
export const sharpness = [1, 0.85, 0.75, 0.66] as const;

const windowMs = 1000,
  minFrames = 12,
  slowMs = 20.5, // Under about 49 frames a second.
  smoothMs = 17.6, // A steady 60 Hz display, or faster.
  targetMs = 16.7,
  helped = 0.93, // A step down must shorten the frame by at least this much to be worth keeping.
  climbAfter = 8, // Smooth windows in a row before trying a sharper picture.
  holdMs = 60_000,
  // Every second frame of a 60 Hz display, every third at 90 Hz, every fourth at 120 Hz.
  steadyGapMs = 26,
  // Displays of 50 Hz and less have no even pace near 30, and dropping frames there only slows the picture.
  slowestHoldMs = 35,
  // Slower than any display in use: the browser was busy.
  slowestDisplayMs = 26,
  looks = 4, // Frames left out, one at a time, to see how soon the display asks for the next.
  apart = 6;

// A warm phone keeps up for a while after it cools and then slows again. Each failed try waits longer,
// so the picture does not change every minute.
const patienceMs = [holdMs, 4 * holdMs, 10 * holdMs] as const;
const patience = (tries: number) => patienceMs[Math.min(tries, patienceMs.length - 1)]!;

// One slow second while the coast loads looks like a step that did not help, so the first retry is soon.
const retryMs = [5_000, 20_000, ...patienceMs] as const;

const simpler = { high: 'medium', medium: 'low' } as const;
/** The first seconds of a preset also compile its shaders. */
const trialWindows = 3;

/** Chooses a render scale and a preset from the time between frames. */
export class ResolutionPacer {
  private level = 0;
  private gaps: number[] = [];
  private spentMs = 0;
  private smooth = 0;
  private settling = true;
  private before: { level: number; frameMs: number } | null = null;
  private heldUntil = 0;
  private misses = 0;
  private slowAtFloor = 0;
  private ceiling = 0;
  private ceilingUntil = 0;
  private climbs = 0;
  private stuck = 0;
  private steadyUntil = 0;
  private retries = 0;
  /** The last frame time at full sharpness. */
  private sharpMs = 0;
  /** A simpler preset on trial, and what to return to when it does not help. */
  private trial: { preset: QualityPreset; level: number; frameMs: number; windows: number } | null = null;
  /** Every simpler preset was as slow. */
  private stubborn = false;
  /** Time between frames the display asks for, when known. */
  private displayMs = 0;
  private lookAfter = 0;
  private looking: { left: number; wait: number; from: number } | null = null;

  constructor(private chosen: QualityPreset = 'medium') {}

  get scale(): number {
    return sharpness[this.level]!;
  }

  get preset(): QualityPreset {
    return this.chosen;
  }

  /** Neither a softer picture nor a simpler preset helped: an even 30 frames a second looks smoother than 40 uneven ones. */
  get steady() {
    return this.steadyUntil > 0;
  }

  /** False for a display frame to leave out: while `steady`, and a few times to time the display. */
  due(gapMs: number) {
    const { looking } = this;
    if (looking) {
      if (looking.from) {
        const askedMs = gapMs - looking.from;
        if (askedMs > 1) this.displayMs = this.displayMs ? Math.min(this.displayMs, askedMs) : askedMs;
        looking.from = 0;
        looking.wait = apart;
        if (!--looking.left) this.looking = null;
      } else if (!looking.wait--) {
        looking.from = gapMs;
        return false;
      }
    }
    return !this.steady || gapMs >= steadyGapMs;
  }

  reset(preset = this.chosen) {
    this.chosen = preset;
    this.level = this.smooth = this.misses = this.slowAtFloor = this.heldUntil = this.ceiling = this.ceilingUntil = 0;
    this.climbs = this.stuck = this.steadyUntil = this.retries = this.sharpMs = this.displayMs = this.lookAfter = 0;
    this.before = this.trial = this.looking = null;
    this.stubborn = false;
    this.restart(true);
  }

  /** The picture was paused or covered: the next gap says nothing about the graphics card. */
  skip() {
    this.looking = null;
    this.restart(true);
  }

  /** Returns the scale when it or the preset changes. */
  frame(gapMs: number, now: number): number | null {
    // A tab switch, a shader compile or a garbage collection is not a steady load.
    if (gapMs > 250) return null;
    if (this.steady) {
      if (now < this.steadyUntil) return null;
      this.steadyUntil = 0;
      this.stuck = 1;
      this.restart(true);
    }
    this.gaps.push(gapMs);
    this.spentMs += gapMs;
    if (this.spentMs < windowMs || this.gaps.length < minFrames) return null;
    const gaps = this.gaps.sort((a, b) => a - b);
    const frameMs = gaps[gaps.length >> 1]!;
    const quickMs = gaps[Math.floor(gaps.length / 10)]!;
    const settled = !this.settling;
    this.restart(false);
    // The first window after a change still holds frames queued at the old size.
    return settled && this.sees(frameMs, quickMs, now) ? this.judge(frameMs, now) : null;
  }

  /** Slow frames at an even pace may be all that the display asks for. False while that is being timed. */
  private sees(frameMs: number, quickMs: number, now: number) {
    if (frameMs <= Math.max(slowMs, 1.1 * this.displayMs)) return true;
    if (quickMs < 0.8 * frameMs) this.displayMs = quickMs;
    else if (now >= this.lookAfter) {
      this.displayMs = 0;
      this.lookAfter = now + holdMs;
      this.looking = { left: looks, wait: apart, from: 0 };
      return frameMs > 1.1 * slowestDisplayMs;
    }
    if (this.displayMs > slowestDisplayMs) this.displayMs = 0;
    return true;
  }

  private judge(frameMs: number, now: number): number | null {
    const { before, trial } = this;
    this.before = null;
    const floor = sharpness.length - 1;
    const slow = frameMs > Math.max(slowMs, 1.1 * this.displayMs);
    const smooth = frameMs <= Math.max(smoothMs, 1.05 * this.displayMs);
    if (!slow) this.stuck = 0;
    this.slowAtFloor = slow && this.level === floor ? this.slowAtFloor + 1 : 0;
    if (!this.level) this.sharpMs = frameMs;
    if (trial) {
      if (frameMs > trial.frameMs * helped) {
        if (++trial.windows < trialWindows) return null;
        if (this.chosen !== 'low') return this.simplify(trial);
        this.chosen = trial.preset;
        this.trial = null;
        this.stubborn = true;
        return this.go(trial.level);
      }
      this.trial = null;
    }
    if (before && before.level < this.level && frameMs > before.frameMs * helped) {
      // The processor is the limit, so a softer picture bought nothing. Give the sharpness back.
      this.heldUntil = now + retryMs[Math.min(this.misses++, retryMs.length - 1)]!;
      return this.go(before.level);
    }
    if (before && before.level < this.level) {
      this.misses = 0;
      this.stubborn = false;
    }
    if (before && before.level > this.level && !smooth) {
      this.ceiling = before.level;
      this.ceilingUntil = now + patience(this.climbs++);
      return this.go(before.level);
    }
    if (slow && this.level < floor && now >= this.heldUntil) {
      this.smooth = 0;
      // Cost follows the pixel count, the square of the scale.
      const wanted = this.scale * Math.sqrt(targetMs / frameMs);
      const found = sharpness.findIndex((s) => s <= wanted);
      const next = Math.min(this.level + 2, Math.max(this.level + 1, found < 0 ? floor : found));
      this.before = { level: this.level, frameMs };
      return this.go(next);
    }
    if (slow && (this.slowAtFloor > 1 || this.misses > 2)) {
      if (this.chosen !== 'low' && !this.stubborn)
        return this.simplify({ preset: this.chosen, level: this.level, frameMs: this.sharpMs, windows: 0 });
      const evenMs = this.displayMs && Math.ceil(steadyGapMs / this.displayMs) * this.displayMs;
      if (++this.stuck > 1 && !this.looking && evenMs <= slowestHoldMs)
        this.steadyUntil = now + patience(this.retries++);
      return null;
    }
    this.smooth = smooth ? this.smooth + 1 : 0;
    const top = now < this.ceilingUntil ? this.ceiling : 0;
    if (this.smooth < climbAfter || this.level <= top) return null;
    this.smooth = 0;
    this.before = { level: this.level, frameMs };
    return this.go(this.level - 1);
  }

  private simplify(trial: NonNullable<typeof this.trial>) {
    if (this.chosen !== 'low') this.chosen = simpler[this.chosen];
    this.trial = { ...trial, windows: 0 };
    this.slowAtFloor = 0;
    return this.go(0);
  }

  private go(level: number) {
    this.level = level;
    this.restart(true);
    return this.scale;
  }

  private restart(settling: boolean) {
    this.gaps = [];
    this.spentMs = 0;
    this.settling = settling;
  }
}

// Fewer pixels than a 1280 × 720 window. A phone's small page has room to be drawn finer than that.
const mediumPixels = 760_000;

/** CSS pixels per rendered pixel at a preset, before the pacer softens the picture. */
export function pixelSize(quality: QualityPreset, width: number, height: number, density: number) {
  if (quality === 'low') return 1.5;
  if (quality === 'high') return 1 / Math.min(2, density);
  return 1 / Math.max(1, Math.min(1.5, density, Math.sqrt(mediumPixels / (width * height))));
}
