import { describe, expect, it } from 'vitest';
import { pixelSize, ResolutionPacer, sharpness } from './resolution';

/** Plays frames whose length depends on the scale in use, as a graphics card would. */
function play(pacer: ResolutionPacer, seconds: number, cost: (scale: number) => number, from = 0) {
  let now = from;
  const changes: number[] = [];
  while (now < from + seconds * 1000) {
    const gap = cost(pacer.scale);
    now += gap;
    const change = pacer.frame(gap, now);
    if (change !== null) changes.push(change);
  }
  return { now, changes };
}

describe('automatic resolution', () => {
  it('leaves a fast display at full sharpness', () => {
    const pacer = new ResolutionPacer();
    expect(play(pacer, 60, () => 16.7).changes).toEqual([]);
    expect(play(pacer, 60, () => 6.9).changes).toEqual([]);
    expect(pacer.scale).toBe(1);
  });

  it('softens the picture until a pixel-bound card keeps up, and then holds still', () => {
    const pacer = new ResolutionPacer();
    const card = (s: number) => Math.max(16.7, 4 + 26 * s * s);
    const { now, changes } = play(pacer, 12, card);
    expect(changes.length).toBeGreaterThan(0);
    expect(card(pacer.scale)).toBeLessThan(20.5);
    // It may look for a sharper picture, but it never settles on a slow one.
    const later = play(pacer, 180, card, now);
    expect(card(pacer.scale)).toBeLessThan(20.5);
    expect(later.changes.length).toBeLessThan(12);
    expect(pacer.exhausted).toBe(false);
  });

  it('stops at the lowest sharpness on a card that is far too slow', () => {
    const pacer = new ResolutionPacer();
    play(pacer, 40, (s) => 200 * s * s);
    expect(pacer.scale).toBe(sharpness.at(-1));
    expect(pacer.exhausted).toBe(true);
    pacer.reset();
    expect(pacer).toMatchObject({ scale: 1, exhausted: false });
  });

  it('asks for a simpler preset when the softest picture is only a little slow', () => {
    const pacer = new ResolutionPacer();
    play(pacer, 20, (s) => 9 + 33 * s * s);
    expect(pacer.scale).toBe(sharpness.at(-1));
    expect(pacer.exhausted).toBe(true);
  });

  it('gives the sharpness back when the processor is the limit, and tries less and less often', () => {
    const pacer = new ResolutionPacer();
    const { now, changes } = play(pacer, 60, () => 30);
    expect(changes).toHaveLength(6);
    expect(pacer.scale).toBe(1);
    expect(play(pacer, 120, () => 30, now).changes.length).toBeLessThanOrEqual(4);
  });

  it('tries again soon when a slow spell hid the gain', () => {
    const pacer = new ResolutionPacer();
    const card = (s: number) => Math.max(16.7, 40 * s * s);
    // The coast loads for the first five seconds, so every frame is slow at any size.
    const { now } = play(pacer, 5, () => 45);
    play(pacer, 12, card, now);
    expect(card(pacer.scale)).toBeLessThan(20.5);
  });

  it('climbs back when the load goes away', () => {
    const pacer = new ResolutionPacer();
    const { now } = play(pacer, 12, (s) => 45 * s * s);
    expect(pacer.scale).toBeLessThan(1);
    play(pacer, 150, () => 16.7, now);
    expect(pacer.scale).toBe(1);
  });

  it('ignores a stall and the first frames after a pause', () => {
    const pacer = new ResolutionPacer();
    for (let i = 0; i < 40; i++) expect(pacer.frame(3000, i * 3000)).toBeNull();
    pacer.skip();
    for (let i = 0; i < 20; i++) expect(pacer.frame(50, i * 50)).toBeNull();
  });

  /** Seconds between tries of the full rate by a processor that needs `workMs`, on a 60 Hz display. */
  function tries(pacer: ResolutionPacer, seconds: number, workMs: number) {
    const starts: number[] = [];
    let now = 0,
      last = 0,
      steady = false;
    while (now < seconds * 1000) {
      now += 1000 / 60;
      const gap = now - last;
      if (gap < workMs || !pacer.due(gap)) continue;
      last = now;
      pacer.frame(gap, now);
      if (steady && !pacer.steady) starts.push(now);
      steady = pacer.steady;
    }
    return starts;
  }

  it('holds an even 30 when nothing else helped, and tries the full rate less and less often', () => {
    const pacer = new ResolutionPacer();
    tries(pacer, 60, 25);
    expect(pacer.steady).toBe(true);
    expect([16.7, 22.2, 25].some((gap) => pacer.due(gap))).toBe(false);
    expect([33.4, 33.3].every((gap) => pacer.due(gap))).toBe(true);
    const starts = tries(new ResolutionPacer(), 1800, 25);
    expect(starts.length).toBeLessThan(6);
    expect(starts[1]! - starts[0]!).toBeLessThan(starts.at(-1)! - starts.at(-2)!);
    pacer.reset();
    expect(pacer.due(16.7)).toBe(true);
  });

  it('returns to the full rate when the load goes away', () => {
    const pacer = new ResolutionPacer();
    tries(pacer, 60, 25);
    play(pacer, 80, () => 16.7, 60_000);
    expect(pacer.steady).toBe(false);
  });

  it('stops trying a sharper picture every minute on a warm phone', () => {
    const pacer = new ResolutionPacer();
    const { changes } = play(pacer, 1800, (s) => Math.max(16.7, 4 + 26 * s * s));
    expect(changes.length).toBeLessThan(14);
  });
});

describe('the size of a drawn pixel', () => {
  it('draws a phone finer than its page and leaves a laptop at one to one on Medium', () => {
    expect(1 / pixelSize('medium', 390, 844, 3)).toBeCloseTo(1.5);
    expect(1 / pixelSize('medium', 390, 844, 1)).toBe(1);
    expect(pixelSize('medium', 1920, 1080, 1)).toBe(1);
    expect(pixelSize('medium', 1536, 864, 1.25)).toBe(1);
  });

  it('never asks a phone on Medium for more than a small laptop window draws', () => {
    for (const [w, h] of [
      [360, 640],
      [390, 844],
      [430, 932],
      [600, 960],
      [844, 390],
    ] as const)
      expect((w * h) / pixelSize('medium', w, h, 3) ** 2).toBeLessThan(1280 * 720);
  });
});
