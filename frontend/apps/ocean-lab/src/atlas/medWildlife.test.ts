import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { expect, it } from 'vitest';
import { Coast } from './geography';
import { feedingBout, offshoreGrounds } from './fishing';
import { createSeaSightings, mediterraneanWildlifeEvents, wildlifeConditions } from './medWildlife';

const raw = gunzipSync(readFileSync(path.resolve('../shared/data/world/mediterranean/shore.bin')));
const coast = new Coast(new Int32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4));

it('emits honest tuna boils matching feedingBout and open-sea wildlife clear of land', () => {
  const shoal = offshoreGrounds(Date.UTC(2026, 6, 15, 11, 0, 0)).find((g) => g.kind === 'shoal')!;
  // Find a 15-minute daytime window where this shoal has a feeding bout and one where it does not
  let activeMs = 0;
  let quietMs = 0;
  for (let i = 0; i < 40; i++) {
    const ms = Date.UTC(2026, 6, 15, 8, 0, 0) + i * 900_000;
    const isBout = feedingBout(shoal, ms);
    if (isBout && !activeMs) activeMs = ms;
    if (!isBout && !quietMs) quietMs = ms;
  }
  expect(activeMs).toBeGreaterThan(0);
  expect(quietMs).toBeGreaterThan(0);

  const activeEvents = mediterraneanWildlifeEvents(
    coast,
    shoal,
    shoal,
    activeMs / 1000,
    wildlifeConditions(activeMs, 'breeze', 11),
  );
  expect(activeEvents.some((e) => e.speciesId === 'bluefin-tuna' && e.siteId === shoal.id)).toBe(true);

  const quietEvents = mediterraneanWildlifeEvents(
    coast,
    shoal,
    shoal,
    quietMs / 1000,
    wildlifeConditions(quietMs, 'breeze', 11),
  );
  expect(quietEvents.some((e) => e.speciesId === 'bluefin-tuna' && e.siteId === shoal.id)).toBe(false);

  // Storm clears all wildlife cleanly
  const stormEvents = mediterraneanWildlifeEvents(
    coast,
    shoal,
    shoal,
    activeMs / 1000,
    wildlifeConditions(activeMs, 'storm', 11),
  );
  expect(stormEvents).toEqual([]);

  // Sighting tracker records occasional/rare encounters and formats bearing notices
  const tracker = createSeaSightings();
  const obs = tracker.observe(activeEvents, shoal, 0, shoal, activeMs / 1000);
  expect(obs.changed).toBe(true);
  expect(obs.notice?.text).toContain('tuna boil');
  expect(tracker.entries().some((s) => s.speciesId === 'bluefin-tuna')).toBe(true);
});

it.each([
  ['striped-dolphin', -222901, 820434, '08:54:30'],
  ['blue-shark', -198014, 767091, '12:34:00'],
  ['sperm-whale', -217996, 810493, '09:33:00'],
] as const)('reports a real %s encounter and preserves its bearing across a rebase', (id, x, z, time) => {
  const ms = Date.parse('2026-07-01T' + time + 'Z');
  const ship = { x, z };
  const report = (origin: { x: number; z: number }) => {
    const events = mediterraneanWildlifeEvents(coast, ship, origin, ms / 1000, wildlifeConditions(ms, 'breeze', 11));
    const tracker = createSeaSightings();
    const seen = tracker.observe(events, ship, 0, origin, ms / 1000);
    expect(seen.notice?.speciesId).toBe(id);
    return seen.notice?.text;
  };
  expect(report(ship)).toEqual(report({ x: x + 1200, z: z - 800 }));
  for (const [season, sea, hour] of [
    ['winter', 'breeze', 12],
    ['summer', 'storm', 12],
    ['summer', 'breeze', 23],
  ] as const) {
    const cond = { ...wildlifeConditions(ms, sea, hour), season };
    const seen = mediterraneanWildlifeEvents(coast, ship, ship, ms / 1000, cond);
    if (sea === 'storm') expect(seen).toEqual([]);
    if (id === 'blue-shark') expect(seen.some((e) => e.speciesId === id)).toBe(false);
  }
});
