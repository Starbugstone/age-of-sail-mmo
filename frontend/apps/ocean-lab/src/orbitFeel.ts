import { clamp } from '@aos/contracts';

/** The view closes on the finger in this time: short enough to feel tied to it, long enough to hide uneven input. */
const FOLLOW_SEC = 0.03;
/** A flick runs on for its speed times this long. */
const GLIDE_SEC = 0.34;
const MAX_FLICK_RAD_S = 3.2;
/** Slower than this at release is a placed view, not a flick. */
const MIN_FLICK_RAD_S = 0.18;
/** Only the last moments before release count towards a flick. */
const RECENT_MS = 90;

/** One axis of a dragged view: it follows the hand at once and runs on after a flick. */
export class OrbitAxis {
  /** Ordered by the hand but not yet shown, radians. */
  lead = 0;
  velocity = 0;

  push(rad: number): void {
    this.lead += rad;
  }

  /** The view's travel over this frame. The sum does not depend on how the time is cut into frames. */
  step(dtSec: number): number {
    const shown = this.lead * -Math.expm1(-dtSec / FOLLOW_SEC);
    this.lead -= shown;
    return shown;
  }

  /** What the flick adds to the ordered view over this frame. */
  glide(dtSec: number): number {
    if (!this.velocity) return 0;
    const left = this.velocity * Math.exp(-dtSec / GLIDE_SEC);
    const travel = (this.velocity - left) * GLIDE_SEC;
    this.velocity = Math.abs(left) < 0.004 ? 0 : left;
    return travel;
  }
}

/** Speed of the hand just before it let go, from the drags of the last tenth of a second. */
export class FlickMeter {
  private readonly at = new Float64Array(8);
  private readonly by = new Float64Array(8);
  private next = 0;

  add(rad: number, timeMs: number): void {
    this.at[this.next] = timeMs;
    this.by[this.next] = rad;
    this.next = (this.next + 1) % this.at.length;
  }

  /** Radians per second at `timeMs`, 0 when the hand had stopped first. */
  release(timeMs: number): number {
    let total = 0,
      from = timeMs,
      last = -Infinity;
    for (let i = 0; i < this.at.length; i++) {
      const at = this.at[i]!;
      if (!at || timeMs - at > RECENT_MS) continue;
      total += this.by[i]!;
      from = Math.min(from, at);
      last = Math.max(last, at);
    }
    this.clear();
    if (timeMs - last > RECENT_MS / 2) return 0;
    const speed = (total / Math.max(16, timeMs - from)) * 1000;
    return Math.abs(speed) < MIN_FLICK_RAD_S ? 0 : clamp(speed, -MAX_FLICK_RAD_S, MAX_FLICK_RAD_S);
  }

  clear(): void {
    this.at.fill(0);
  }
}
