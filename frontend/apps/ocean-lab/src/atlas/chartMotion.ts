import type { ChartView } from '@aos/ui';

/**
 * The view part of the way from one place to another. The scale changes by equal ratios, and the
 * centre keeps pace with it: the point a zoom is anchored on never leaves its pixel.
 */
export function easedView(from: ChartView, to: ChartView, t: number): ChartView {
  const eased = 1 - (1 - t) ** 3;
  const spanM = from.spanM * (to.spanM / from.spanM) ** eased;
  const scaled = Math.abs(to.spanM - from.spanM) > to.spanM * 1e-3;
  const k = scaled ? (spanM - from.spanM) / (to.spanM - from.spanM) : eased;
  return {
    ...to,
    spanM,
    center: {
      x: from.center.x + (to.center.x - from.center.x) * k,
      z: from.center.z + (to.center.z - from.center.z) * k,
    },
  };
}

const decayMs = 240;
/** Pixels a millisecond: slower than this a release is a stop, and a glide has ended. */
const flick = 0.25,
  rest = 0.02;

/** Carries a drag on after the finger leaves, losing speed evenly whatever the frame rate. */
export class Glide {
  private moves: { dx: number; dy: number; at: number }[] = [];
  private frame = 0;
  constructor(private readonly pan: (dx: number, dy: number) => void) {}

  track(dx: number, dy: number, at: number) {
    this.moves.push({ dx, dy, at });
    this.moves = this.moves.filter((m) => at - m.at < 90);
  }

  release(at: number) {
    const moves = this.moves.filter((m) => at - m.at < 90);
    this.moves = [];
    // Two moves at least: one jump says nothing about a speed.
    const first = moves[0];
    if (!first || moves.length < 2) return;
    const time = Math.max(16, at - first.at);
    let vx = moves.slice(1).reduce((sum, m) => sum + m.dx, 0) / time,
      vy = moves.slice(1).reduce((sum, m) => sum + m.dy, 0) / time;
    if (Math.hypot(vx, vy) < flick) return;
    let last = performance.now();
    const run = (now: number) => {
      const dt = Math.min(50, Math.max(0, now - last));
      last = now;
      const kept = Math.exp(-dt / decayMs);
      this.pan(vx * decayMs * (1 - kept), vy * decayMs * (1 - kept));
      vx *= kept;
      vy *= kept;
      this.frame = Math.hypot(vx, vy) > rest ? requestAnimationFrame(run) : 0;
    };
    this.frame = requestAnimationFrame(run);
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.moves = [];
  }
}

/**
 * On a phone the chart's buttons and plates stand along its lower edge. A mark whose place lies under
 * them stays above them, straight over the place.
 */
export function clearOfButtons({ x, y }: { x: number; y: number }, w: number, h: number) {
  const underPlate = x < 285 || x > w - 130;
  return { x, y: Math.min(y, h - (underPlate ? 108 : 56)) };
}
