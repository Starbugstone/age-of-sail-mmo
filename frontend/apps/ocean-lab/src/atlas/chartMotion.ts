import { clamp, ramp } from '@aos/contracts';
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

/** From the point of the goal's mark up to the middle of its disc. */
export const DISC_PX = 27;
/** The disc and the drawn ship side by side. */
const SHIP_PX = 34;
/** Half the disc, so that all of it stays on the sheet. */
const EDGE_PX = 22;

export interface MarkPlace {
  x: number;
  y: number;
  /** The mark stands aside of its place. */
  aside: boolean;
  /** The upper edge of the controls that would cover the place. */
  foot: number;
}

/**
 * On a phone the chart's buttons and plates stand along its lower edge, and the sheet is so low that
 * the goal's mark can meet the ship. The mark stays above the first and beside the second, and is
 * tied to its true place (MarkTie.vue). It gives way little by little under a moving chart, and only
 * hops where nothing else keeps it off the ship: at the edge of the sheet and where the plates begin.
 */
export function goalPlace(
  at: { x: number; y: number },
  ship: { x: number; y: number } | undefined,
  w: number,
  h: number,
): MarkPlace {
  const lowest = (x: number) => h - 56 - 52 * Math.max(ramp(345, 285, x), ramp(w - 190, w - 130, x));
  const level = (x: number) => Math.max(Math.min(at.y, lowest(x)), DISC_PX + EDGE_PX);
  let x = clamp(at.x, EDGE_PX, w - EDGE_PX);
  if (ship) {
    // The mark rises beside the plates, so it is moved little by little until it is clear of the ship.
    let side = x < ship.x ? -0.5 : 0.5;
    const end = ship.x + side * 2 * SHIP_PX;
    if (end < EDGE_PX || end > w - EDGE_PX) side = -side;
    while (Math.hypot(x - ship.x, level(x) - DISC_PX - ship.y) < SHIP_PX) x += side;
  }
  const y = level(x);
  return { x, y, aside: x !== at.x || y !== at.y, foot: lowest(at.x) + 6 };
}
