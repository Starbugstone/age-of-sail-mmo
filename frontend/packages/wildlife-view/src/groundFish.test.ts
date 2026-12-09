import { describe, expect, it } from 'vitest';
import {
  CRUISE_MAX_M,
  GROUND_FISH,
  NIGHT_VISIBILITY,
  REDUCED_RATE,
  SCHOOL_GLINTS,
  createGlint,
  createGroundFishPose,
  createReefSchool,
  createWander,
  groundFishVisibility,
  groundSeed,
  groundSpreadM,
  podFish,
  reefSchool,
  schoolGlint,
  wander,
} from './groundFish';

/** The lab's two grounds (shared/data/economy/fishing-grounds.json) and a small one. */
const RADII = [300, 130, 40];
const seeds = ['banco-dei-tonni', 'secca-dei-franti', 'x'].map(groundSeed);
const fish = createGroundFishPose(),
  school = createReefSchool(),
  glint = createGlint();

describe('fish on a fishing ground', () => {
  it('keeps every pod fish inside the ground’s circle, at any hour, moving or not', () => {
    for (const reduced of [false, true])
      for (let g = 0; g < RADII.length; g++) {
        let furthest = 0,
          shallowest = Infinity,
          deepest = 0;
        for (let t = 0; t < 86_400; t += 97.3)
          for (let p = 0; p < GROUND_FISH.high.pods; p++)
            for (let i = 0; i < GROUND_FISH.high.perPod; i++) {
              podFish(seeds[g]!, p, i, t, RADII[g]!, reduced, fish);
              furthest = Math.max(furthest, Math.hypot(fish.dx, fish.dz));
              shallowest = Math.min(shallowest, fish.depthM);
              deepest = Math.max(deepest, fish.depthM);
            }
        expect(furthest).toBeLessThan(RADII[g]!);
        // They use the ground, not only its middle.
        expect(furthest).toBeGreaterThan(0.5 * RADII[g]!);
        expect(shallowest).toBeGreaterThan(0.3);
        expect(deepest).toBeLessThan(CRUISE_MAX_M + 0.6);
      }
  });

  it('keeps every reef school, its glints and its ripple inside the ground’s circle', () => {
    for (const reduced of [false, true])
      for (let g = 0; g < RADII.length; g++) {
        let furthest = 0,
          glintOut = 0,
          brightest = 0,
          dimmest = 1;
        for (let t = 0; t < 86_400; t += 61.7)
          for (let s = 0; s < GROUND_FISH.high.schools; s++) {
            reefSchool(seeds[g]!, s, t, RADII[g]!, reduced, school);
            // The school's own radius is the furthest its ripple runs.
            furthest = Math.max(furthest, Math.hypot(school.dx, school.dz) + school.radiusM);
            expect(school.radiusM).toBeLessThanOrEqual(groundSpreadM(RADII[g]!));
            for (let k = 0; k < SCHOOL_GLINTS; k++) {
              schoolGlint(seeds[g]!, s, k, t, school.radiusM, school.touch, reduced, glint);
              glintOut = Math.max(glintOut, Math.hypot(glint.dx, glint.dz) - school.radiusM);
              brightest = Math.max(brightest, glint.brightness);
              dimmest = Math.min(dimmest, glint.brightness);
            }
          }
        expect(furthest).toBeLessThan(RADII[g]!);
        expect(glintOut).toBeLessThanOrEqual(0);
        expect(brightest).toBeLessThanOrEqual(1);
        expect(dimmest).toBeGreaterThanOrEqual(0);
      }
  });

  it('is a pure function of the ground, the index and the clock, and differs between grounds', () => {
    const a = podFish(seeds[0]!, 1, 3, 5000.5, 300, false, createGroundFishPose());
    const b = podFish(seeds[0]!, 1, 3, 5000.5, 300, false, createGroundFishPose());
    expect(b).toEqual(a);
    const other = podFish(seeds[1]!, 1, 3, 5000.5, 300, false, createGroundFishPose());
    expect(Math.hypot(other.dx - a.dx, other.dz - a.dz)).toBeGreaterThan(1);
  });

  it('moves a pod at a cruise and a reef school at a crawl, without a jump', () => {
    const at = createWander(),
      next = createWander();
    let podMost = 0,
      schoolMost = 0;
    for (let t = 0; t < 3000; t += 0.5) {
      wander(seeds[0]!, 0, t, 300, 1.6, at);
      wander(seeds[0]!, 0, t + 0.5, 300, 1.6, next);
      podMost = Math.max(podMost, Math.hypot(next.dx - at.dx, next.dz - at.dz) / 0.5);
      reefSchool(seeds[1]!, 2, t, 130, false, school);
      const x = school.dx,
        z = school.dz;
      reefSchool(seeds[1]!, 2, t + 0.5, 130, false, school);
      schoolMost = Math.max(schoolMost, Math.hypot(school.dx - x, school.dz - z) / 0.5);
    }
    expect(podMost).toBeGreaterThan(0.8);
    expect(podMost).toBeLessThan(3);
    expect(schoolMost).toBeLessThan(0.6);
  });

  it('shows a flank now and then, brings the fish up as it does, and never under reduced motion', () => {
    let flashes = 0,
      frames = 0;
    for (let t = 0; t < 600; t += 0.1) {
      for (let i = 0; i < 8; i++) {
        podFish(seeds[0]!, 0, i, t, 300, false, fish);
        frames++;
        if (fish.flash > 0.9) {
          flashes++;
          expect(fish.depthM).toBeLessThan(1);
        }
        expect(podFish(seeds[0]!, 0, i, t, 300, true, fish).flash).toBe(0);
      }
    }
    // A flank shows for a small share of the time: an occasional flash, not a flicker.
    expect(flashes).toBeGreaterThan(0);
    expect(flashes / frames).toBeLessThan(0.08);
  });

  it('drifts slowly under reduced motion: no touch at the surface, steady glints', () => {
    const still = createWander(),
      later = createWander();
    wander(seeds[1]!, 0, 1000 * REDUCED_RATE, 130, 0.3, still);
    reefSchool(seeds[1]!, 0, 1000, 130, true, school);
    expect(school.dx).toBeCloseTo(still.dx, 6);
    let touched = 0;
    for (let t = 0; t < 200; t += 0.25) {
      reefSchool(seeds[1]!, 0, t, 130, true, school);
      expect(school.touch).toBe(0);
      if (reefSchool(seeds[1]!, 0, t, 130, false, later as never).touch > 0) touched++;
      const a = { ...schoolGlint(seeds[1]!, 0, 1, t, 4, 0, true, glint) };
      expect(schoolGlint(seeds[1]!, 0, 1, t + 5, 4, 0, true, glint)).toEqual(a);
    }
    expect(touched).toBeGreaterThan(0);
  });

  it('shows best under a high sun on a calm sea, less in broken water, and faintly by night', () => {
    const noon = groundFishVisibility('calm', 12);
    expect(noon).toBe(1);
    expect(groundFishVisibility('breeze', 12)).toBeLessThan(noon);
    expect(groundFishVisibility('rough', 12)).toBeLessThan(groundFishVisibility('breeze', 12));
    expect(groundFishVisibility('storm', 12)).toBeLessThan(groundFishVisibility('rough', 12));
    expect(groundFishVisibility('calm', 6.5)).toBeLessThan(groundFishVisibility('calm', 9));
    for (const hour of [0, 3, 21, 23.9]) expect(groundFishVisibility('calm', hour)).toBe(NIGHT_VISIBILITY);
    for (const sea of ['calm', 'breeze', 'rough', 'storm'] as const)
      for (let h = 0; h < 24; h += 0.5) {
        expect(groundFishVisibility(sea, h)).toBeGreaterThan(0);
        expect(groundFishVisibility(sea, h)).toBeLessThanOrEqual(1);
      }
  });
});
