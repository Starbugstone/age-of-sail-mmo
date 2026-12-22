import { describe, expect, it } from 'vitest';
import { ResolutionPacer, sharpness } from './resolution';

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
});
