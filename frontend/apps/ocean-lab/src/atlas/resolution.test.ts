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

/** A machine on a display: it draws at the next frame the display offers once its work is done. */
function sail(pacer: ResolutionPacer, seconds: number, hz: number, work: (preset: string, scale: number) => number) {
  const presets = [pacer.preset];
  const seen = { fps: 0, presets, scales: 0, steadySec: 0, now: 0 };
  let last = 0,
    drawn = 0,
    asked = 0;
  while (seen.now < seconds * 1000) {
    seen.now = asked = Math.max(asked + 1000 / hz, last + (asked > last ? 0 : work(pacer.preset, pacer.scale)));
    const gap = seen.now - last;
    if (!pacer.due(gap)) continue;
    last = seen.now;
    if (pacer.steady) seen.steadySec += gap / 1000;
    if (seen.now > (seconds - 30) * 1000) drawn++;
    if (pacer.frame(gap, seen.now) === null) continue;
    seen.scales++;
    if (pacer.preset !== presets.at(-1)) presets.push(pacer.preset);
  }
  seen.fps = drawn / 30;
  return seen;
}

describe('automatic resolution', () => {
  it.each([40, 48, 50, 60, 120, 144])('draws every frame of a %i Hz display that the machine keeps up with', (hz) => {
    const pacer = new ResolutionPacer('high');
    const seen = sail(pacer, 300, hz, () => 5);
    expect(seen).toMatchObject({ presets: ['high'], scales: 0, steadySec: 0 });
    expect(seen.fps).toBeCloseTo(hz, 0);
  });

  it.each([
    [60, 22],
    [60, 36],
    [120, 22],
    [144, 36],
  ])('on a %i Hz display, returns to the preset and an even pace when nothing shortens %i ms', (hz, ms) => {
    const pacer = new ResolutionPacer('high');
    const seen = sail(pacer, 90, hz, () => ms);
    expect(seen.presets).toEqual(['high', 'medium', 'low', 'high']);
    expect(pacer).toMatchObject({ steady: true, scale: 1 });
    expect(seen.fps).toBeGreaterThan(25);
  });

  it('keeps Medium and its steady 30 on a chip that Low does not help', () => {
    const pacer = new ResolutionPacer('medium');
    expect(sail(pacer, 90, 60, () => 36).presets).toEqual(['medium', 'low', 'medium']);
    expect(pacer.steady).toBe(true);
  });

  it('takes the simpler preset instead of a steady 30 when that is what helps', () => {
    const pacer = new ResolutionPacer('high');
    const seen = sail(pacer, 300, 60, (preset) => (preset === 'high' ? 22 : 15));
    expect(seen).toMatchObject({ presets: ['high', 'medium'], steadySec: 0 });
    expect(seen.fps).toBeCloseTo(60, 0);
  });

  it.each([40, 48, 50])('never drops to half the pace of a %i Hz display', (hz) => {
    const pacer = new ResolutionPacer('low');
    expect(sail(pacer, 300, hz, () => 30)).toMatchObject({ steadySec: 0 });
  });

  it('softens the picture on a slow display too', () => {
    const pacer = new ResolutionPacer('high');
    const card = (s: number) => 10 + 22 * s * s;
    expect(sail(pacer, 120, 48, (_, s) => card(s)).steadySec).toBe(0);
    expect(card(pacer.scale)).toBeLessThan((1.1 * 1000) / 48);
  });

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
    expect(pacer.preset).toBe('medium');
  });

  it('stops at the lowest sharpness on a card that is far too slow', () => {
    const pacer = new ResolutionPacer('low');
    sail(pacer, 40, 60, (_, s) => 200 * s * s);
    expect(pacer).toMatchObject({ scale: sharpness.at(-1), steady: true });
    pacer.reset();
    expect(pacer).toMatchObject({ scale: 1, steady: false });
  });

  it('asks for a simpler preset when the softest picture is only a little slow', () => {
    const pacer = new ResolutionPacer('high');
    const chip = (s: number) => (pacer.preset === 'high' ? 9 + 33 * s * s : 16);
    expect(play(pacer, 20, chip).changes).toContain(sharpness.at(-1));
    expect(pacer).toMatchObject({ scale: 1, preset: 'medium' });
  });

  it('gives the sharpness back when the processor is the limit, and tries less and less often', () => {
    const pacer = new ResolutionPacer('low');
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
    const pacer = new ResolutionPacer('low');
    tries(pacer, 60, 25);
    expect(pacer.steady).toBe(true);
    expect([16.7, 22.2, 25].some((gap) => pacer.due(gap))).toBe(false);
    expect([33.4, 33.3].every((gap) => pacer.due(gap))).toBe(true);
    const starts = tries(new ResolutionPacer('low'), 1800, 25);
    expect(starts.length).toBeLessThan(6);
    expect(starts[1]! - starts[0]!).toBeLessThan(starts.at(-1)! - starts.at(-2)!);
    pacer.reset();
    expect(pacer.due(16.7)).toBe(true);
  });

  it('returns to the full rate when the load goes away', () => {
    const pacer = new ResolutionPacer('low');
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
