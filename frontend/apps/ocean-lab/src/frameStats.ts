/** Rolling and whole-session frame-time statistics (render-loop CPU-side interval, not GPU time). */
export interface FrameSummary {
  fps: number;
  p50: number;
  p95: number;
  p99: number;
  longFrames: number;
  samples: number;
}

export interface SessionSummary extends FrameSummary {
  /** Longest frame seen this session, ms. */
  maxMs: number;
  /** Wall time covered by the session's frames, seconds. */
  durationSec: number;
}

/** A frame slower than this counts as a long frame (a visible stutter at 60 Hz and at 30 Hz). */
export const LONG_FRAME_MS = 50;
const BIN_MS = 0.5;
const BINS = 500; // 0 … 250 ms, then one overflow bin

export class FrameStats {
  private readonly samples: Float32Array;
  private count = 0;
  private index = 0;
  private longFrames = 0;
  /** Whole-session histogram so a ten-minute profile reports real p95/p99, not the last ten seconds. */
  private readonly histogram = new Uint32Array(BINS + 1);
  private sessionFrames = 0;
  private sessionLong = 0;
  private sessionTotalMs = 0;
  private sessionMax = 0;

  constructor(capacity = 600) {
    this.samples = new Float32Array(capacity);
  }

  push(frameMs: number): void {
    if (!Number.isFinite(frameMs) || frameMs < 0) return;
    this.samples[this.index] = frameMs;
    this.index = (this.index + 1) % this.samples.length;
    this.count = Math.min(this.count + 1, this.samples.length);
    if (frameMs > LONG_FRAME_MS) {
      this.longFrames++;
      this.sessionLong++;
    }
    this.histogram[Math.min(BINS, Math.floor(frameMs / BIN_MS))]!++;
    this.sessionFrames++;
    this.sessionTotalMs += frameMs;
    this.sessionMax = Math.max(this.sessionMax, frameMs);
  }

  /** Last `capacity` frames (about ten seconds at 60 fps). */
  summary(): FrameSummary {
    if (this.count === 0) return { fps: 0, p50: 0, p95: 0, p99: 0, longFrames: 0, samples: 0 };
    const sorted = Array.from(this.samples.subarray(0, this.count)).sort((a, b) => a - b);
    const pct = (p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
    const mean = sorted.reduce((s, v) => s + v, 0) / sorted.length;
    return {
      fps: 1000 / mean,
      p50: pct(0.5),
      p95: pct(0.95),
      p99: pct(0.99),
      longFrames: this.longFrames,
      samples: this.count,
    };
  }

  /** Every frame since start or the last reset. Percentiles have 0.5 ms resolution. */
  session(): SessionSummary {
    const n = this.sessionFrames;
    if (n === 0) return { fps: 0, p50: 0, p95: 0, p99: 0, longFrames: 0, samples: 0, maxMs: 0, durationSec: 0 };
    const pct = (p: number): number => {
      const rank = Math.min(n - 1, Math.floor(p * n));
      let seen = 0;
      for (let i = 0; i <= BINS; i++) {
        seen += this.histogram[i]!;
        if (seen > rank) return i === BINS ? this.sessionMax : (i + 1) * BIN_MS;
      }
      return this.sessionMax;
    };
    return {
      fps: (1000 * n) / this.sessionTotalMs,
      p50: pct(0.5),
      p95: pct(0.95),
      p99: pct(0.99),
      longFrames: this.sessionLong,
      samples: n,
      maxMs: this.sessionMax,
      durationSec: this.sessionTotalMs / 1000,
    };
  }

  reset(): void {
    this.samples.fill(0);
    this.count = 0;
    this.index = 0;
    this.longFrames = 0;
    this.histogram.fill(0);
    this.sessionFrames = 0;
    this.sessionLong = 0;
    this.sessionTotalMs = 0;
    this.sessionMax = 0;
  }
}
