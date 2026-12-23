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
  steadyGapMs = 26;

// A warm phone keeps up for a while after it cools and then slows again. Each failed try waits longer,
// so the picture does not change every minute.
const patienceMs = [holdMs, 4 * holdMs, 10 * holdMs] as const;
const patience = (tries: number) => patienceMs[Math.min(tries, patienceMs.length - 1)]!;

// One slow second while the coast loads looks like a step that did not help, so the first retry is soon.
const retryMs = [5_000, 20_000, holdMs] as const;

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;

/** Chooses a render scale from the time between frames. Returns the new scale when it changes. */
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

  get scale(): number {
    return sharpness[this.level]!;
  }

  /** The softest picture is still slow, so only a simpler preset can help. */
  get exhausted() {
    return this.slowAtFloor >= 2;
  }

  /** Neither a softer picture nor a simpler preset helped: an even 30 frames a second looks smoother than 40 uneven ones. */
  get steady() {
    return this.steadyUntil > 0;
  }

  /** False for a display frame to leave out while `steady`. */
  due(gapMs: number) {
    return !this.steady || gapMs >= steadyGapMs;
  }

  reset() {
    this.level = this.smooth = this.misses = this.slowAtFloor = this.heldUntil = this.ceiling = this.ceilingUntil = 0;
    this.climbs = this.stuck = this.steadyUntil = this.retries = 0;
    this.before = null;
    this.restart(true);
  }

  /** The picture was paused or covered: the next gap says nothing about the graphics card. */
  skip() {
    this.restart(true);
  }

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
    const frameMs = median(this.gaps);
    const settled = !this.settling;
    this.restart(false);
    // The first window after a change still holds frames queued at the old size.
    return settled ? this.judge(frameMs, now) : null;
  }

  private judge(frameMs: number, now: number): number | null {
    const { before } = this;
    this.before = null;
    const helpless = frameMs > slowMs && (this.exhausted || this.misses > 2);
    this.stuck = helpless ? this.stuck + 1 : 0;
    if (this.stuck > 1) this.steadyUntil = now + patience(this.retries++);
    this.slowAtFloor = this.level === sharpness.length - 1 && frameMs > slowMs ? this.slowAtFloor + 1 : 0;
    if (before && before.level < this.level && frameMs > before.frameMs * helped) {
      // The processor is the limit, so a softer picture bought nothing. Give the sharpness back.
      this.heldUntil = now + retryMs[Math.min(this.misses++, retryMs.length - 1)]!;
      return this.go(before.level);
    }
    if (before && before.level < this.level) this.misses = 0;
    if (before && before.level > this.level && frameMs > smoothMs) {
      this.ceiling = before.level;
      this.ceilingUntil = now + patience(this.climbs++);
      return this.go(before.level);
    }
    if (frameMs > slowMs && this.level < sharpness.length - 1 && now >= this.heldUntil) {
      this.smooth = 0;
      // Cost follows the pixel count, the square of the scale.
      const wanted = this.scale * Math.sqrt(targetMs / frameMs);
      const found = sharpness.findIndex((s) => s <= wanted);
      const next = Math.min(this.level + 2, Math.max(this.level + 1, found < 0 ? sharpness.length - 1 : found));
      this.before = { level: this.level, frameMs };
      return this.go(next);
    }
    this.smooth = frameMs <= smoothMs ? this.smooth + 1 : 0;
    const top = now < this.ceilingUntil ? this.ceiling : 0;
    if (this.smooth < climbAfter || this.level <= top) return null;
    this.smooth = 0;
    this.before = { level: this.level, frameMs };
    return this.go(this.level - 1);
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
