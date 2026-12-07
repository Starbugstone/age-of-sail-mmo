import { describe, expect, it } from 'vitest';
import { FrameStats } from './frameStats';

describe('frame statistics', () => {
  it('keeps whole-session percentiles beyond the rolling window', () => {
    const stats = new FrameStats(10);
    for (let i = 0; i < 990; i++) stats.push(16);
    for (let i = 0; i < 10; i++) stats.push(80);
    // The rolling window only sees the last 10 frames.
    expect(stats.summary().p50).toBe(80);
    const session = stats.session();
    expect(session.samples).toBe(1000);
    expect(session.p50).toBeCloseTo(16.5, 5); // upper edge of the 0.5 ms bin
    expect(session.p95).toBeCloseTo(16.5, 5);
    expect(session.p99).toBeCloseTo(80.5, 5); // rank 990 of 1000 is the first 80 ms frame
    expect(session.maxMs).toBe(80);
    expect(session.longFrames).toBe(10);
    expect(session.durationSec).toBeCloseTo((990 * 16 + 10 * 80) / 1000, 6);
  });

  it('resets and ignores invalid samples', () => {
    const stats = new FrameStats();
    stats.push(Number.NaN);
    stats.push(-1);
    expect(stats.session().samples).toBe(0);
    stats.push(300);
    expect(stats.session().p99).toBe(300);
    stats.reset();
    expect(stats.session().samples).toBe(0);
    expect(stats.summary().samples).toBe(0);
  });
});
