import { describe, expect, it } from 'vitest';
import { ServerClock } from './clock';

/** Server time = local time + OFFSET in these tests. */
const OFFSET = 1797163200000;

/** Small deterministic generator, so "jitter" is the same on every run. */
function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** One round trip sent at local `sent`: `up` ms to the server, `down` ms back. */
function roundTrip(clock: ServerClock, sent: number, up: number, down: number, offset = OFFSET): void {
  clock.addSample(sent, sent + up + down, sent + up + offset);
}

describe('ServerClock', () => {
  it('is not synced before the first sample and jumps to it', () => {
    const clock = new ServerClock();
    expect(clock.isSynced).toBe(false);
    roundTrip(clock, 1000, 20, 20);
    expect(clock.isSynced).toBe(true);
    expect(clock.now(1040)).toBe(OFFSET + 1040);
  });

  it('ignores unusable samples', () => {
    const clock = new ServerClock();
    expect(clock.addSample(1000, 900, OFFSET)).toBe(false);
    expect(clock.addSample(1000, Number.NaN, OFFSET)).toBe(false);
    expect(clock.addSample(1000, 1100, Number.POSITIVE_INFINITY)).toBe(false);
    expect(clock.isSynced).toBe(false);
  });

  it('uses the offset of the lowest round trip among jittery samples', () => {
    const clock = new ServerClock();
    const random = lcg(7);
    let local = 0;
    let bestRtt = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 8; i += 1) {
      local += 3000;
      const up = 15 + random() * 300;
      const down = 15 + random() * 300;
      bestRtt = Math.min(bestRtt, up + down);
      roundTrip(clock, local, up, down);
    }
    expect(clock.bestRttMs).toBeCloseTo(bestRtt, 9);
    // The error of one sample is at most half its round trip.
    expect(Math.abs(clock.targetOffsetMs - OFFSET)).toBeLessThanOrEqual(bestRtt / 2);
    // One clean sample beats all of them.
    roundTrip(clock, local + 3000, 5, 5);
    expect(clock.targetOffsetMs).toBe(OFFSET);
  });

  it('keeps only the last 8 samples', () => {
    const clock = new ServerClock();
    roundTrip(clock, 0, 1, 1);
    for (let i = 1; i <= 8; i += 1) roundTrip(clock, i * 1000, 100, 300);
    // The clean first sample has left the window; the rest all read 100 ms early.
    expect(clock.bestRttMs).toBe(400);
    expect(clock.targetOffsetMs).toBe(OFFSET - 100);
  });

  // Server times are near 1.8e12, where a double resolves about 0.00025 ms: hence the 1e-3 slack.
  it('slews at most 50 ms per second of local time and is monotonic', () => {
    const clock = new ServerClock();
    roundTrip(clock, 0, 100, 300); // reads 100 ms early
    roundTrip(clock, 1000, 5, 5); // exact: the target moves by +100 ms
    expect(clock.targetOffsetMs).toBe(OFFSET);
    expect(clock.offsetMs).toBe(OFFSET - 100);
    let previous = clock.now(1010);
    for (let local = 1026; local <= 4000; local += 16) {
      const now = clock.now(local);
      const step = now - previous;
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThanOrEqual(16 * 1.05 + 1e-3);
      previous = now;
    }
    expect(clock.offsetMs).toBe(OFFSET);
    expect(clock.now(4100)).toBe(OFFSET + 4100);
  });

  it('slews backwards without server time going backwards', () => {
    const clock = new ServerClock();
    roundTrip(clock, 0, 300, 100); // reads 100 ms late
    roundTrip(clock, 1000, 5, 5);
    let previous = clock.now(1010);
    for (let local = 1026; local <= 4000; local += 16) {
      const now = clock.now(local);
      expect(now).toBeGreaterThan(previous);
      expect(now - previous).toBeGreaterThanOrEqual(16 * 0.95 - 1e-3);
      previous = now;
    }
    expect(clock.now(4100)).toBe(OFFSET + 4100);
  });

  it('jumps on a clock step of more than a second, even with good older samples', () => {
    const clock = new ServerClock();
    for (let i = 0; i < 8; i += 1) roundTrip(clock, i * 1000, 5, 5);
    expect(clock.now(8000)).toBe(OFFSET + 8000);
    // The server clock steps forward 5 s. The new sample has a worse round trip than the old ones.
    roundTrip(clock, 9000, 60, 60, OFFSET + 5000);
    expect(clock.targetOffsetMs).toBe(OFFSET + 5000);
    expect(clock.now(9120)).toBe(OFFSET + 5000 + 9120);
  });

  it('holds server time still after a backward step until the new clock catches up', () => {
    const clock = new ServerClock();
    roundTrip(clock, 0, 5, 5);
    const before = clock.now(1000);
    roundTrip(clock, 1000, 5, 5, OFFSET - 3000);
    expect(clock.offsetMs).toBe(OFFSET - 3000);
    expect(clock.now(1010)).toBe(before);
    expect(clock.now(2500)).toBe(before);
    expect(clock.now(4500)).toBe(OFFSET - 3000 + 4500);
  });

  it('does not treat one slow, lopsided round trip as a step', () => {
    const clock = new ServerClock();
    roundTrip(clock, 0, 5, 5);
    roundTrip(clock, 1000, 2400, 10);
    expect(clock.targetOffsetMs).toBe(OFFSET);
    expect(clock.bestRttMs).toBe(10);
  });

  it('accepts other limits', () => {
    const clock = new ServerClock({ jumpMs: 50 });
    roundTrip(clock, 0, 100, 300);
    roundTrip(clock, 1000, 5, 5);
    expect(clock.offsetMs).toBe(OFFSET);
  });
});
