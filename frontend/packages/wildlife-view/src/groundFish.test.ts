import { describe, expect, it } from 'vitest';
import {
  GROUND_FISH,
  NIGHT_VISIBILITY,
  REDUCED_RATE,
  NearbySchools,
  createGroundFishPose,
  groundFishVisibility,
  groundPatches,
  schoolFish,
  type FishGround,
} from './groundFish';

const grounds: FishGround[] = [
  { id: 'banco-dei-tonni', speciesId: 'bluefin-tuna', form: 'pelagic', centre: { x: 1500, z: -2500 }, radiusM: 300 },
  { id: 'secca-dei-franti', speciesId: 'reef-fish', form: 'school', centre: { x: 1060, z: -220 }, radiusM: 130 },
];

describe.each(grounds)('fish on $id', (ground) => {
  const patches = groundPatches(ground);
  const reef = ground.form === 'school';

  it('keeps the entire school inside the ground, at any hour, on both motion settings', () => {
    const fish = createGroundFishPose();
    let furthest = 0,
      shallowest = Infinity,
      deepest = 0;
    for (const patch of patches) {
      expect(Math.hypot(patch.x - ground.centre.x, patch.z - ground.centre.z) + patch.reach + 2).toBeLessThan(
        ground.radiusM,
      );
      for (const reduced of [false, true])
        for (let t = 0; t < 86400; t += 3619.3)
          for (let i = 0; i < GROUND_FISH.high.perSchool; i++) {
            schoolFish(patch, reef, i, t, reduced, fish);
            furthest = Math.max(furthest, Math.hypot(fish.dx, fish.dz) / patch.reach);
            shallowest = Math.min(shallowest, fish.depthM);
            deepest = Math.max(deepest, fish.depthM);
          }
    }
    expect(furthest).toBeLessThan(1);
    expect(furthest).toBeGreaterThan(0.9);
    expect(shallowest).toBeGreaterThanOrEqual(0.25);
    expect(deepest).toBeLessThan(3.5);
  });

  it('selects fixed patches close to the ship across the ground, including its edge', () => {
    const schools = new NearbySchools(patches);
    const { x, z } = ground.centre;
    for (let step = 0; step < 24; step++)
      for (const r of [0, 0.5, 0.75, 1]) {
        const px = x + ground.radiusM * r * Math.cos(step),
          pz = z + ground.radiusM * r * Math.sin(step);
        schools.select(px, pz, GROUND_FISH.low.schools);
        const nearest = schools.patch(0);
        expect(Math.hypot(px - nearest.x, pz - nearest.z)).toBeLessThan(38);
        expect(schools.fade(0)).toBeGreaterThan(0.5);
        schools.select(px, pz, GROUND_FISH.high.schools);
        expect(schools.patch(0)).toBe(nearest);
      }
  });

  it('keeps every selected school clear of the neighbour fade at the chart waypoint', () => {
    const schools = new NearbySchools(patches);
    for (const plan of Object.values(GROUND_FISH)) {
      schools.select(ground.centre.x, ground.centre.z, plan.schools);
      for (let i = 0; i < plan.schools; i++) expect(schools.fade(i)).toBe(1);
    }
  });

  it('passes the glint between fish without the whole ribbon going dark or flashing together', () => {
    const fish = createGroundFishPose();
    for (const { perSchool } of Object.values(GROUND_FISH)) {
      let minimum = Infinity,
        maximum = 0;
      for (const patch of patches.slice(0, GROUND_FISH.high.schools))
        for (let t = 0; t < 11; t += 0.1) {
          let lit = 0;
          for (let i = 0; i < perSchool; i++) if (schoolFish(patch, reef, i, t, false, fish).flash > 0.2) lit++;
          minimum = Math.min(minimum, lit);
          maximum = Math.max(maximum, lit);
        }
      expect(minimum).toBeGreaterThan(0);
      expect(maximum).toBeLessThan(perSchool / 2);
    }
  });

  it('gives each fish a repeatable, continuous course that follows the school through turns', () => {
    const fish = createGroundFishPose(),
      next = createGroundFishPose();
    const patch = patches[0]!;
    const start = { ...schoolFish(patch, reef, 3, 5000.5, false, fish) };
    let fastest = 0,
      alignment = 1;
    for (let t = 0; t < 240; t += 0.25) {
      let dx = 0,
        dz = 0;
      for (let i = 0; i < GROUND_FISH.high.perSchool; i++) {
        schoolFish(patch, reef, i, t, false, fish);
        schoolFish(patch, reef, i, t + 0.01, false, next);
        const vx = (next.dx - fish.dx) * 100,
          vz = (next.dz - fish.dz) * 100;
        const sx = Math.sin(fish.headingRad),
          sz = Math.cos(fish.headingRad);
        const speed = Math.hypot(vx, vz);
        fastest = Math.max(fastest, speed);
        alignment = Math.min(alignment, (vx * sx + vz * sz) / speed);
        dx += sx;
        dz += sz;
      }
      expect(Math.hypot(dx, dz) / GROUND_FISH.high.perSchool).toBeGreaterThan(0.6);
    }
    expect(alignment).toBeGreaterThan(0.99);
    expect(fastest).toBeLessThan(5);
    expect(schoolFish(patch, reef, 3, 5000.5, false, fish)).toEqual(start);
    expect(schoolFish(patches[1]!, reef, 3, 5000.5, false, fish)).not.toEqual(start);
  });

  it('rolls and beats its tail, while reduced motion keeps a steady flank at quarter speed', () => {
    const fish = createGroundFishPose(),
      still = createGroundFishPose();
    let flashes = 0,
      tail = 0;
    for (let t = 0; t < 60; t += 0.1) {
      schoolFish(patches[0]!, reef, 0, t, false, fish);
      if (fish.flash > 0.9) {
        expect(fish.depthM).toBeLessThan(0.6);
        flashes++;
      }
      tail = Math.max(tail, fish.tail);
      schoolFish(patches[0]!, reef, 0, t / REDUCED_RATE, true, still);
      expect(still).toMatchObject({ dx: fish.dx, dz: fish.dz, flash: 0, tail: 0 });
    }
    expect(tail).toBeGreaterThan(0.9);
    expect(flashes).toBeGreaterThan(0);
    expect(flashes).toBeLessThan(60);
  });
});

it('fades a distant school before its neighbour takes its place', () => {
  const patch = { seed: 1, reach: 10, x: 20, z: 0 };
  const schools = new NearbySchools([patch, { ...patch, x: -20 }]);
  schools.select(3, 0, 1);
  expect(schools.patch(0)).toBe(patch);
  expect(schools.fade(0)).toBeCloseTo(6 / 9);
  schools.select(0, 0, 1);
  expect(schools.fade(0)).toBe(0);
  schools.select(-0.01, 0, 1);
  expect(schools.patch(0)).not.toBe(patch);
  expect(schools.fade(0)).toBeLessThan(0.01);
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
