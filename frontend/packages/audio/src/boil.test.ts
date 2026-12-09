import { describe, expect, it } from 'vitest';
import {
  BOIL_FULL_AT_M,
  BOIL_HEARD_FROM_M,
  boilLoudness,
  boilNearness,
  createBoilHeard,
  createSplashGate,
  hearBoils,
  type DrawnBoil,
} from './boil';

const boil = (over: Partial<DrawnBoil> = {}): DrawnBoil => ({
  x: 0,
  z: 0,
  radiusM: 20,
  strength: 1,
  entryAgeSec: Infinity,
  entryId: 0,
  entrySlash: false,
  ...over,
});

describe('boil loudness', () => {
  it('is nothing at the hearing range and beyond, full close by, and rises all the way in', () => {
    expect(boilLoudness(BOIL_HEARD_FROM_M, 1)).toBe(0);
    expect(boilLoudness(5000, 1)).toBe(0);
    expect(boilLoudness(Infinity, 1)).toBe(0);
    expect(boilLoudness(NaN, 1)).toBe(0);
    expect(boilLoudness(BOIL_FULL_AT_M, 1)).toBe(1);
    expect(boilLoudness(0, 1)).toBe(1);
    let last = 0;
    for (let d = BOIL_HEARD_FROM_M - 10; d >= BOIL_FULL_AT_M; d -= 10) {
      const level = boilLoudness(d, 1);
      expect(level, `${d} m`).toBeGreaterThan(last);
      last = level;
    }
    // Heard from 600 m, but only just: the churn is a close sound.
    expect(boilLoudness(600, 1)).toBeGreaterThan(0.02);
    expect(boilLoudness(600, 1)).toBeLessThan(0.1);
    expect(boilNearness(300)).toBeGreaterThan(0.5);
  });

  it('follows the strength of the boil', () => {
    expect(boilLoudness(100, 0)).toBe(0);
    expect(boilLoudness(100, 0.5)).toBeCloseTo(0.5 * boilLoudness(100, 1), 10);
    expect(boilLoudness(100, 7)).toBe(boilLoudness(100, 1));
    expect(boilLoudness(100, -1)).toBe(0);
  });
});

describe('the boil a listener hears', () => {
  it('hears nothing when no boil is drawn', () => {
    const out = createBoilHeard();
    expect(hearBoils([], 0, 0, out)).toBe(out);
    expect(out).toEqual({ distanceM: Infinity, strength: 0, entryAgeSec: Infinity, entryId: 0, entrySlash: false });
    // Slots left at strength 0 are not drawn, however close and whatever they last held.
    hearBoils([boil({ strength: 0, entryAgeSec: 0.1, entryId: 9 }), boil({ strength: 0 })], 0, 0, out);
    expect(out.strength).toBe(0);
    expect(out.distanceM).toBe(Infinity);
    expect(out.entryAgeSec).toBe(Infinity);
  });

  it('measures to the edge of the churned water and takes the loudest boil', () => {
    const out = createBoilHeard();
    hearBoils([boil({ x: 300, z: 400 })], 0, 0, out);
    expect(out.distanceM).toBeCloseTo(480, 10);
    expect(hearBoils([boil()], 5, 5, out).distanceM).toBe(0);
    const far = boil({ x: 500, entryId: 1, entryAgeSec: 0.1 });
    const near = boil({ x: -100, strength: 0.8, entryId: 2, entryAgeSec: 0.2, entrySlash: true });
    hearBoils([far, boil({ strength: 0 }), near], 0, 0, out);
    expect(out).toMatchObject({ distanceM: 80, strength: 0.8, entryAgeSec: 0.2, entrySlash: true });
    // A stale result is cleared when the boil has gone.
    expect(hearBoils([boil({ strength: 0 })], 0, 0, out).strength).toBe(0);
  });

  it('tells the falls of two boils apart', () => {
    const a = createBoilHeard(),
      b = createBoilHeard();
    hearBoils([boil({ entryId: 5 }), boil({ strength: 0 })], 0, 0, a);
    hearBoils([boil({ strength: 0 }), boil({ entryId: 5 })], 0, 0, b);
    expect(a.entryId).not.toBe(b.entryId);
  });
});

describe('splash gate', () => {
  it('plays each fall once, and only while it is fresh', () => {
    const gate = createSplashGate(0.5, 0, 0.4);
    expect(gate.offer(1, 0.02, 10)).toBe(true);
    // The same fall is offered again every frame it lasts.
    for (let f = 1; f < 20; f++) expect(gate.offer(1, 0.02 + f / 60, 10 + f / 60)).toBe(false);
    // First seen long after the fish went in (the clock was stepped): not played, then or later.
    expect(gate.offer(2, 0.9, 20)).toBe(false);
    expect(gate.offer(2, 0.95, 20.05)).toBe(false);
    // No fish going under: nothing to play.
    expect(gate.offer(0, Infinity, 30)).toBe(false);
    expect(gate.offer(3, 0, 40)).toBe(true);
  });

  it('limits the rate however many fish are falling', () => {
    for (const [minGap, jitter] of [
      [0.5, 0],
      [0.55, 0.9],
    ] as const) {
      let seed = 7;
      const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const gate = createSplashGate(minGap, jitter, 0.4, random);
      const played: number[] = [];
      // A new fall on every frame for a minute.
      for (let f = 0; f < 3600; f++) if (gate.offer(f + 1, 0.01, f / 60)) played.push(f / 60);
      expect(played.length).toBeGreaterThan(60 / (minGap + jitter) - 2);
      expect(played.length).toBeLessThanOrEqual(Math.floor(60 / minGap) + 1);
      for (let i = 1; i < played.length; i++) expect(played[i]! - played[i - 1]!).toBeGreaterThanOrEqual(minGap - 1e-9);
      if (jitter > 0) {
        const gaps = played.slice(1).map((t, i) => t - played[i]!);
        expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.3);
      }
    }
  });

  it('starts again after the clock goes backwards', () => {
    const gate = createSplashGate(0.5, 0, 0.4);
    expect(gate.offer(1, 0, 1000)).toBe(true);
    expect(gate.offer(2, 0, 3)).toBe(true);
    expect(gate.offer(3, 0, 3.2)).toBe(false);
    expect(gate.offer(4, 0, 3.6)).toBe(true);
  });
});
