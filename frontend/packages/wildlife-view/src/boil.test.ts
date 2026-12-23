import { describe, expect, it } from 'vitest';
import { WILDLIFE_BUDGETS, type WildlifeEvent } from '@aos/contracts';
import {
  BIRD_PLUNGE,
  BIRD_RISE,
  BIRD_SIT,
  BIRD_WHEEL,
  BOIL_DRIFT_M,
  BOIL_FADE_SEC,
  BOIL_MAX_RADIUS_M,
  BREAK_AIR,
  BREAK_RISE,
  FISH_HIDDEN,
  FISH_LEAP,
  FISH_ROLL,
  FISH_SLASH,
  LEAP_PEAK_M,
  LEAP_TRAVEL_M,
  PLUNGE_ENTRY,
  SLASH_TRAVEL_M,
  WHEEL_LOW_M,
  WHEEL_MAX_M,
  WHEEL_MIN_M,
  boilBird,
  boilBirds,
  boilDrift,
  boilFish,
  boilHash,
  boilRadiusM,
  boilStrength,
  breakHeightM,
  breakLift,
  createBoilBird,
  createFishBreak,
  entryAgeSec,
  fishBreak,
} from './boil';

const SEED = 0x5eed1234 | 0;
const bout: WildlifeEvent = {
  key: 'lab/1/7/cell/13/5',
  speciesId: 'bluefin-tuna',
  layer: 'cell',
  startUtcSec: 1000,
  endUtcSec: 1240,
  count: 60,
  track: { kind: 'loiter', centre: { x: 1500, z: -2500 }, radiusM: 0, periodSec: 0 },
};

describe('tuna boil: the bout', () => {
  it('has no strength outside the bout, and eases in and out of it', () => {
    for (const t of [0, 999.99, 1240, 1240.01, 5000]) expect(boilStrength(bout, t)).toBe(0);
    expect(boilStrength(bout, 1000)).toBe(0);
    expect(boilStrength(bout, 1000 + BOIL_FADE_SEC / 2)).toBeCloseTo(0.5, 5);
    for (const t of [1000 + BOIL_FADE_SEC, 1100, 1240 - BOIL_FADE_SEC]) expect(boilStrength(bout, t)).toBe(1);
    expect(boilStrength(bout, 1239.5)).toBeLessThan(0.02);
  });

  it('sizes the patch and its company from the shoal, inside each preset', () => {
    expect(boilRadiusM(20)).toBeCloseTo(13, 5);
    expect(boilRadiusM(80)).toBe(BOIL_MAX_RADIUS_M);
    for (const budget of Object.values(WILDLIFE_BUDGETS))
      for (const count of [20, 50, 80]) {
        const fish = boilFish(count, budget),
          birds = boilBirds(count, budget);
        expect(fish).toBeGreaterThanOrEqual(5);
        expect(birds).toBeGreaterThanOrEqual(6);
        // A boil leaves most of the animal cap to everything else in sight.
        expect(fish + birds).toBeLessThanOrEqual(budget.animals / 2);
      }
    expect(boilBirds(80, WILDLIFE_BUDGETS.high)).toBeGreaterThan(boilBirds(20, WILDLIFE_BUDGETS.high));
  });

  it('wanders slowly, and never farther than the drift', () => {
    const at = { x: 0, z: 0 },
      next = { x: 0, z: 0 };
    for (let t = 0; t < 3000; t += 7) {
      at.x = at.z = next.x = next.z = 0;
      boilDrift(SEED, t, at);
      boilDrift(SEED, t + 1, next);
      expect(Math.hypot(at.x, at.z)).toBeLessThanOrEqual(BOIL_DRIFT_M);
      // Under half a metre a second: a patch that works across the ground, not one that runs.
      expect(Math.hypot(next.x - at.x, next.z - at.z)).toBeLessThan(0.5);
    }
  });

  it('draws its numbers evenly and repeatably', () => {
    let sum = 0;
    for (let i = 0; i < 4000; i++) {
      const h = boilHash(SEED, i, i * 7);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
      sum += h;
    }
    expect(sum / 4000).toBeCloseTo(0.5, 1);
    expect(boilHash(SEED, 3, 9)).toBe(boilHash(SEED, 3, 9));
    expect(boilHash(SEED, 3, 9)).not.toBe(boilHash(SEED, 4, 9));
  });
});

describe('tuna boil: fish', () => {
  const radius = 19;
  it('comes up from under, clears the water and goes back under', () => {
    expect(breakLift(0)).toBeLessThan(-0.5);
    expect(breakLift(BREAK_RISE)).toBeCloseTo(0, 6);
    expect(breakLift((BREAK_RISE + BREAK_AIR) / 2)).toBeCloseTo(1, 6);
    expect(breakLift(BREAK_AIR)).toBeCloseTo(0, 6);
    expect(breakLift(1)).toBeLessThan(-0.5);
    for (let p = 0; p <= 1; p += 0.01) expect(breakLift(p)).toBeLessThanOrEqual(1);
  });

  it('breaks inside the patch, in short arcs, nose along its path', () => {
    const fish = createFishBreak();
    const seen = new Set<number>();
    let showing = 0,
      frames = 0;
    for (let t = 0; t < 60; t += 0.1) {
      frames++;
      for (let i = 0; i < 12; i++) {
        fishBreak(SEED, i, t, radius, false, fish);
        seen.add(fish.kind);
        if (fish.kind === FISH_HIDDEN) continue;
        showing++;
        expect([FISH_LEAP, FISH_SLASH]).toContain(fish.kind);
        const travel = fish.kind === FISH_LEAP ? LEAP_TRAVEL_M : SLASH_TRAVEL_M;
        expect(Math.hypot(fish.dx, fish.dz)).toBeLessThanOrEqual(0.85 * radius + travel / 2 + 1e-9);
        expect(fish.phase).toBeGreaterThanOrEqual(0);
        expect(fish.phase).toBeLessThan(1);
        expect(fish.lift).toBeCloseTo(breakHeightM(fish.kind, fish.phase), 9);
        // The body's centre: never more than a leap above the water, never deep under it.
        expect(fish.lift).toBeLessThanOrEqual(LEAP_PEAK_M);
        expect(fish.lift).toBeGreaterThan(-0.8);
        expect(Math.abs(fish.pitch)).toBeLessThan(1.3);
        expect(Math.abs(fish.roll)).toBeLessThanOrEqual(fish.kind === FISH_SLASH ? 1.1 : 0);
        // Nose up on the way out, down on the way in.
        if (fish.phase < 0.3) expect(fish.pitch).toBeGreaterThan(0);
        if (fish.phase > BREAK_AIR) expect(fish.pitch).toBeLessThan(0);
      }
    }
    expect(seen).toEqual(new Set([FISH_HIDDEN, FISH_LEAP, FISH_SLASH]));
    // Of twelve fish a handful are out at once: a boil, not a wall of fish.
    expect(showing / frames).toBeGreaterThan(2);
    expect(showing / frames).toBeLessThan(7);
  });

  it('times each fall back into the water once, for the splash that is heard', () => {
    const fish = createFishBreak();
    const falls = new Set<number>();
    let last = -1;
    for (let t = 0; t < 120; t += 0.02) {
      fishBreak(SEED, 3, t, radius, false, fish);
      const age = entryAgeSec(fish);
      if (fish.kind === FISH_HIDDEN || fish.phase < BREAK_AIR) expect(age).toBe(-1);
      else {
        // Going under: the age counts up from the moment the fish stops being out.
        expect(age).toBeCloseTo((fish.phase - BREAK_AIR) * 1.3, 9);
        expect(age).toBeLessThan(0.33);
        if (falls.has(fish.cycle)) expect(age).toBeGreaterThan(last);
        falls.add(fish.cycle);
        last = age;
      }
    }
    // One fall for each break in two minutes of a fish that breaks every 2.4 to 4.8 s.
    expect(falls.size).toBeGreaterThanOrEqual(24);
    expect(falls.size).toBeLessThanOrEqual(51);
    // Under reduced motion nothing leaps, so nothing falls.
    for (let t = 0; t < 60; t += 0.05) expect(entryAgeSec(fishBreak(SEED, 3, t, radius, true, fish))).toBe(-1);
  });

  it('moves a breaking fish forward along its heading at a fish’s pace', () => {
    const a = createFishBreak(),
      b = createFishBreak();
    let compared = 0;
    for (let t = 0; t < 60; t += 0.05)
      for (let i = 0; i < 8; i++) {
        fishBreak(SEED, i, t, radius, false, a);
        fishBreak(SEED, i, t + 0.05, radius, false, b);
        if (a.kind === FISH_HIDDEN || b.kind !== a.kind || b.phase < a.phase) continue;
        compared++;
        const dx = b.dx - a.dx,
          dz = b.dz - a.dz;
        expect(Math.hypot(dx, dz) / 0.05).toBeLessThan(4);
        expect(dx * Math.sin(a.headingRad) + dz * Math.cos(a.headingRad)).toBeGreaterThan(0);
      }
    expect(compared).toBeGreaterThan(100);
  });

  it('never leaps under reduced motion: a back rolls slowly out and under', () => {
    const fish = createFishBreak();
    let top = -Infinity,
      deepest = Infinity,
      other = 0;
    for (let t = 0; t < 200; t += 0.1)
      for (let i = 0; i < 20; i++) {
        fishBreak(SEED, i, t, radius, true, fish);
        if (fish.kind === FISH_HIDDEN) continue;
        if (fish.kind !== FISH_ROLL || fish.pitch !== 0 || fish.roll !== 0) other++;
        deepest = Math.min(deepest, fish.lift);
        top = Math.max(top, fish.lift);
      }
    expect(other).toBe(0);
    // The centre stays under: only the back shows.
    expect(top).toBeLessThan(-0.05);
    expect(deepest).toBeGreaterThan(-0.5);
    expect(top).toBeGreaterThan(-0.15);
  });
});

describe('tuna boil: birds', () => {
  const radius = 19,
    speed = 11;
  const settled = [100, 100] as const;

  it('wheel low over the patch, drop on it, sit and climb away, at a bird’s speed', () => {
    const bird = createBoilBird(),
      next = createBoilBird();
    const acts = new Set<number>();
    const dt = 0.05;
    let widest = 0,
      lowest = Infinity,
      highest = 0,
      pitched = 0,
      rolled = 0,
      fastest = 0,
      steepest = 0;
    for (let i = 0; i < 10; i++)
      for (let t = 0; t < 60; t += dt) {
        boilBird(SEED, i, t, radius, speed, ...settled, false, bird);
        boilBird(SEED, i, t + dt, radius, speed, ...settled, false, next);
        acts.add(bird.act);
        const reach = Math.hypot(bird.dx, bird.dz);
        widest = Math.max(widest, reach);
        lowest = Math.min(lowest, bird.heightM);
        highest = Math.max(highest, bird.heightM);
        pitched = Math.max(pitched, Math.abs(bird.pitch));
        rolled = Math.max(rolled, Math.abs(bird.roll));
        const moved = Math.hypot(next.dx - bird.dx, next.dz - bird.dz);
        fastest = Math.max(fastest, moved / dt);
        steepest = Math.max(steepest, Math.abs(next.heightM - bird.heightM) / dt);
        if (bird.act === BIRD_WHEEL) expect(bird.heightM).toBeGreaterThanOrEqual(WHEEL_MIN_M - 0.5);
        // Only the birds working low come down; the ones towering over them never leave their height.
        if (bird.act !== BIRD_WHEEL) expect(bird.heightM).toBeLessThanOrEqual(WHEEL_LOW_M + 0.5);
        if (bird.act === BIRD_SIT) {
          expect(bird.heightM).toBe(0);
          expect(reach).toBeLessThanOrEqual(0.85 * radius);
          if (next.act === BIRD_SIT) expect(moved).toBeLessThan(1e-9);
        }
        if (bird.act === BIRD_PLUNGE) {
          expect(bird.pitch).toBeLessThan(0);
          // In the water from the entry on, falling before it.
          if (bird.phase >= PLUNGE_ENTRY) expect(bird.heightM).toBe(-0.08);
          else expect(bird.heightM).toBeGreaterThanOrEqual(0);
          expect(reach).toBeLessThanOrEqual(0.85 * radius);
        }
        if (bird.act === BIRD_RISE) expect(bird.pitch).toBeGreaterThanOrEqual(0);
      }
    expect(widest).toBeLessThanOrEqual(1.1 * radius + 3 + 1e-9);
    expect(lowest).toBeGreaterThanOrEqual(-0.08);
    expect(highest).toBeLessThanOrEqual(WHEEL_MAX_M + 0.5);
    expect(pitched).toBeLessThanOrEqual(1.25);
    expect(rolled).toBeLessThanOrEqual(0.3);
    // No jumps: the path is one line through wheel, drop and climb.
    expect(fastest).toBeLessThan(1.6 * speed);
    expect(steepest).toBeLessThan(25);
    expect(acts).toEqual(new Set([BIRD_WHEEL, BIRD_PLUNGE, BIRD_SIT, BIRD_RISE]));
    // Of two dozen birds some tower well above a ship's deck, where they show against the sky.
    let towering = 0;
    for (let i = 0; i < 24; i++)
      if (boilBird(SEED, i, 5, radius, speed, ...settled, false, bird).heightM > 15) towering++;
    expect(towering).toBeGreaterThanOrEqual(4);
    expect(towering).toBeLessThanOrEqual(14);
  });

  it('stand off high while the boil gathers and breaks up, and do not drop then', () => {
    const bird = createBoilBird();
    for (const [age, left] of [
      [0.5, 200],
      [200, 0.5],
      [BOIL_FADE_SEC - 0.01, 200],
    ] as const)
      for (let i = 0; i < 24; i++)
        for (let t = 0; t < 40; t += 0.25) {
          boilBird(SEED, i, t, radius, speed, age, left, false, bird);
          expect(bird.act).toBe(BIRD_WHEEL);
        }
    const settledM = boilBird(SEED, 0, 3, radius, speed, ...settled, true, bird).heightM;
    expect(boilBird(SEED, 0, 3, radius, speed, 0.5, 200, true, bird).heightM).toBeGreaterThan(settledM + 20);
  });

  it('wheel at half speed and never plunge under reduced motion', () => {
    const bird = createBoilBird(),
      next = createBoilBird();
    let fastest = 0,
      lowest = Infinity,
      other = 0;
    for (let i = 0; i < 24; i++)
      for (let t = 0; t < 90; t += 0.1) {
        boilBird(SEED, i, t, radius, speed, ...settled, true, bird);
        boilBird(SEED, i, t + 0.1, radius, speed, ...settled, true, next);
        if (bird.act !== BIRD_WHEEL || bird.roll !== 0) other++;
        lowest = Math.min(lowest, bird.heightM);
        fastest = Math.max(fastest, Math.hypot(next.dx - bird.dx, next.dz - bird.dz) / 0.1);
      }
    expect(other).toBe(0);
    expect(lowest).toBeGreaterThanOrEqual(WHEEL_MIN_M - 0.5);
    expect(fastest).toBeLessThanOrEqual(0.5 * speed + 1e-6);
    expect(fastest).toBeGreaterThan(0.45 * speed);
  });
});
