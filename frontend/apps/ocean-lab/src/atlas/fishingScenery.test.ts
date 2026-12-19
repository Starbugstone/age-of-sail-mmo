import { expect, it } from 'vitest';
import type { FrameContext, Vec2 } from '@aos/contracts';
import { createWildlifeMotion, groundPatches } from '@aos/wildlife-view';
import { distanceToGround, feedingBout, nearbyFishGrounds, offshoreGrounds } from './fishing';
import { Coast, distance } from './geography';
import { mediterraneanWildlifeEvents, wildlifeConditions } from './medWildlife';

const ocean = new Coast(new Int32Array());
const noon = Date.UTC(2026, 5, 15, 11, 1);

it.each(['trolling-lane', 'shoal'])(
  'keeps the %s feeding fish and surface foam together as a ship sails past',
  (kind) => {
    const ground = offshoreGrounds(noon).find((g) => g.kind === kind)!;
    let ms = noon;
    while (!feedingBout(ground, ms) && ms < noon + 6 * 3600000) ms += 900000;
    expect(feedingBout(ground, ms)).toBe(true);
    const observe = (ship: Vec2, origin: Vec2, seconds = 0) => {
      const utc = ms / 1000 + seconds;
      const conditions = wildlifeConditions(ms, 'breeze', 11);
      const events = mediterraneanWildlifeEvents(ocean, ship, origin, utc, conditions).filter(
        (e) => e.siteId === ground.id,
      );
      const pos = { x: ship.x - origin.x, z: ship.z - origin.z };
      const motion = createWildlifeMotion({
        quality: 'medium',
        ship: () => ({ pos, headingRad: 0, speedMs: 3 }),
        world: { bounds: ocean.bounds, elevationAt: () => -100 },
        sampler: { heightAt: () => 0, sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) },
      });
      motion.setEvents(events, conditions, utc);
      motion.update({ timeSec: 30, dtSec: 1 / 60, camera: { globalPosition: pos } } as FrameContext);
      const foam = motion.boils![0]!;
      expect(foam.strength).toBe(1);
      const tuna = motion.batches.find((b) => b.speciesId === 'bluefin-tuna')!;
      expect(tuna.count).toBeGreaterThan(0);
      return {
        foam: { x: foam.x + origin.x, z: foam.z + origin.z },
        fish: { x: tuna.data[0]! + origin.x, z: tuna.data[2]! + origin.z },
      };
    };
    const moved = { x: ground.x + 380, z: ground.z - 180 };
    const before = observe(ground, ground);
    const after = observe(moved, { x: moved.x + 2000, z: moved.z - 3000 });
    expect(distance(before.foam, after.foam)).toBeLessThan(0.001);
    expect(distance(before.fish, after.fish)).toBeLessThan(0.001);
    const drift = distance(after.foam, observe(moved, moved, 60).foam);
    expect(drift).toBeGreaterThan(0);
    expect(drift).toBeLessThan(20);
  },
);

it.each(['trolling-lane', 'shoal', 'bank', 'lamp'])(
  'keeps resident %s patches fixed across refresh and rebase',
  (kind) => {
    const ground = offshoreGrounds(noon).find((g) => g.kind === kind)!;
    const start = ground.from ?? ground;
    const moved = { x: start.x + 350, z: start.z - 50 };
    const view = (focus: Vec2, origin: Vec2) => {
      const local = nearbyFishGrounds(origin, noon, 12000, focus).find((g) => g.id.startsWith(ground.id + ':'))!;
      const patches = groundPatches(local).map((p) => ({ ...p, x: p.x + origin.x, z: p.z + origin.z }));
      expect(patches.every((p) => distanceToGround(ground, p) + p.reach < ground.radiusM)).toBe(true);
      expect(patches.some((p) => distance(p, focus) < 60)).toBe(true);
      return patches.filter((p) => distance(p, moved) < 150);
    };
    const before = view(start, start);
    expect(before.length).toBeGreaterThan(8);
    expect(view(moved, { x: start.x - 1370, z: start.z + 140 })).toEqual(before);
  },
);
