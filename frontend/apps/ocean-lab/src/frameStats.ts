/** Rolling frame-time statistics (render-loop CPU-side interval, not GPU time). */
export class FrameStats {
  private readonly samples: Float32Array;
  private count = 0;
  private index = 0;
  private longFrames = 0;

  constructor(capacity = 600) {
    this.samples = new Float32Array(capacity);
  }

  push(frameMs: number): void {
    this.samples[this.index] = frameMs;
    this.index = (this.index + 1) % this.samples.length;
    this.count = Math.min(this.count + 1, this.samples.length);
    if (frameMs > 50) this.longFrames++;
  }

  summary(): { fps: number; p50: number; p95: number; p99: number; longFrames: number; samples: number } {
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
}
