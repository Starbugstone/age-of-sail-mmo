/**
 * Estimate of UTC server time from request round trips (docs/movement-sync.md, "Server clock vs
 * client clock"). Local times are whatever monotonic millisecond clock the game injects; the
 * browser's wall clock is never read.
 */

export interface ServerClockOptions {
  /** Round-trip samples kept. */
  sampleCount: number;
  /** Largest change of the applied offset per second of local time, ms. */
  slewMsPerSec: number;
  /** Error beyond which the offset jumps instead of slewing, ms. */
  jumpMs: number;
}

export const DEFAULT_CLOCK_OPTIONS: Readonly<ServerClockOptions> = Object.freeze({
  sampleCount: 8,
  slewMsPerSec: 50,
  jumpMs: 1000,
});

interface Sample {
  rtt: number;
  offset: number;
}

export class ServerClock {
  private readonly options: ServerClockOptions;
  private samples: Sample[] = [];
  private target = 0;
  private applied = 0;
  private synced = false;
  private lastLocalMs = Number.NEGATIVE_INFINITY;
  private lastServerMs = Number.NEGATIVE_INFINITY;

  constructor(options?: Partial<ServerClockOptions>) {
    this.options = { ...DEFAULT_CLOCK_OPTIONS, ...options };
  }

  /** False until the first sample. Until then `now` has no meaning. */
  get isSynced(): boolean {
    return this.synced;
  }

  /** Offset currently added to local time, ms. */
  get offsetMs(): number {
    return this.applied;
  }

  /** Offset of the best sample, which the applied offset slews towards, ms. */
  get targetOffsetMs(): number {
    return this.target;
  }

  /** Round trip of the best sample kept, ms. Half of it bounds the offset error. */
  get bestRttMs(): number {
    return this.samples.reduce((best, sample) => Math.min(best, sample.rtt), Number.POSITIVE_INFINITY);
  }

  /**
   * Record one round trip: local send time, local receive time and the server time in the answer.
   * Returns false when the sample is unusable and was ignored.
   */
  addSample(sentLocalMs: number, receivedLocalMs: number, serverTimeMs: number): boolean {
    const rtt = receivedLocalMs - sentLocalMs;
    if (!Number.isFinite(rtt) || !Number.isFinite(serverTimeMs) || rtt < 0) return false;
    this.slew(receivedLocalMs);
    const offset = serverTimeMs - (sentLocalMs + receivedLocalMs) / 2;
    // A sample that disagrees by more than its own uncertainty allows means one of the clocks
    // stepped. Older samples describe the clock before the step, so they are dropped.
    if (this.synced && Math.abs(offset - this.target) > this.options.jumpMs + rtt / 2) this.samples = [];
    this.samples.push({ rtt, offset });
    if (this.samples.length > this.options.sampleCount) this.samples.shift();

    let best = { rtt, offset };
    for (const sample of this.samples) if (sample.rtt < best.rtt) best = sample;
    this.target = best.offset;
    if (!this.synced || Math.abs(this.target - this.applied) > this.options.jumpMs) this.applied = this.target;
    this.synced = true;
    return true;
  }

  /** Server time at local time `localMs`. Never decreases between calls once synced. */
  now(localMs: number): number {
    this.slew(localMs);
    const estimate = localMs + this.applied;
    if (!this.synced) return estimate;
    this.lastServerMs = Math.max(this.lastServerMs, estimate);
    return this.lastServerMs;
  }

  private slew(localMs: number): void {
    if (!(localMs > this.lastLocalMs)) return;
    if (this.synced && Number.isFinite(this.lastLocalMs)) {
      const maxStep = ((localMs - this.lastLocalMs) * this.options.slewMsPerSec) / 1000;
      const error = this.target - this.applied;
      this.applied += Math.min(Math.max(error, -maxStep), maxStep);
    }
    this.lastLocalMs = localMs;
  }
}
