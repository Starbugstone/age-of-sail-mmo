import { describe, it, expect, vi } from 'vitest';
import {
  scheduleHash,
  wildlifePosition,
  type WildlifeSpeciesDefinition,
  type WildlifePlacement,
  type WildlifeRegionData,
  type WildlifeHabitatGrid,
} from '@aos/contracts';
import fixture from '@shared/data/wildlife/parity.json';
import regionJson from '@shared/data/wildlife/lab-region.json';
import speciesJson from '@shared/data/wildlife/species.json';
import {
  appendWeather,
  conditionsAt,
  dayPhaseAt,
  gridCell,
  loadLabWildlife,
  prepareWildlife,
  wildlifeEvents,
  type WildlifeWeather,
} from './index';

const region = regionJson as WildlifeRegionData;
const species = speciesJson.species as WildlifeSpeciesDefinition[];
const base = loadLabWildlife();
const calendar = () => ({ dayPhase: 'day' as const, season: 'summer' as const });
const weather = fixture.weather as WildlifeWeather[];
const centre = { x: 780, z: -290 };
const query = (utc: number, h = weather) => wildlifeEvents(base, h, calendar, utc, centre);
function synthetic(
  layer: 'cell' | 'zone' = 'cell',
  override: Partial<WildlifeSpeciesDefinition> = {},
  activeFrom = -Infinity,
) {
  const s = {
    ...species.find((s) => s.id === 'bottlenose-dolphin')!,
    layer,
    id: 'test-pod',
    sightingRadiusM: 3000,
    ...override,
  };
  // This pod can cross the zone boundary 8 km east of the grid origin.
  const p: WildlifePlacement = {
    speciesId: s.id,
    cell: 7,
    habitat: 'coast',
    x: -100,
    z: 0,
    to: { x: 300, z: 0 },
    depthM: 30,
    laneId: 'coast-east',
  };
  const grid: WildlifeHabitatGrid = {
    origin: { x: -8000, z: -500 },
    columns: 16,
    rows: 1,
    cellSizeM: 1000,
    regionId: region.regionId,
    revision: region.revision,
    cells: Array.from({ length: 16 }, () => 'coast'),
    anchors: [p],
  };
  const data = prepareWildlife(
    { ...region, sites: [], schedule: { ...region.schedule, cellChance: { coast: 0.6 }, zoneChance: 0.6 } },
    { version: 1, species: [s] },
    grid,
    activeFrom,
  );
  return { data, s };
}

describe('portable wildlife replay', () => {
  it('matches the published overflow, signed UTC, boundary and encounter vectors', () => {
    for (const v of fixture.hashes) expect(scheduleHash(v.key)).toBe(v.hash);
    for (const v of fixture.windows) {
      expect(Math.floor(v.utc / 600)).toBe(v.window);
      expect(v.utc - v.window * 600).toBe(v.offset);
      expect(Math.floor(v.utc / 1800)).toBe(v.zone);
    }
    for (const e of fixture.encounters) expect(query(e.utc)).toEqual(e.events);
  });
  it('replays sequential, scrambled and negative UTC without wall time or randomness', () => {
    const times = Array.from({ length: 300 }, (_, i) => (i - 100) * 40);
    const rand = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw Error('random');
    });
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => {
      throw Error('clock');
    });
    try {
      const sequential = times.map((t) => query(t));
      expect(
        [...times]
          .reverse()
          .map((t) => query(t))
          .reverse(),
      ).toEqual(sequential);
    } finally {
      rand.mockRestore();
      clock.mockRestore();
    }
  });
  it('changes the sea with region, revision or seed and activates revisions on a server boundary', () => {
    for (const patch of [{ regionId: 'outer' }, { revision: 3 }, { seed: 19 }]) {
      const r = { ...region, ...patch },
        data = prepareWildlife(
          r,
          { version: 1, species },
          { ...base.grid, regionId: r.regionId, revision: r.revision },
        );
      expect(wildlifeEvents(data, weather, calendar, 5400, centre)).not.toEqual(query(5400));
    }
    const next = prepareWildlife(region, { version: 1, species }, base.grid, 5400);
    expect(wildlifeEvents(next, weather, calendar, 5400, centre)).toEqual([]);
    expect(() => prepareWildlife(region, { version: 1, species }, base.grid, 5399)).toThrow();
  });
  it('replays exclusion, fade, pending starts and recovery for a late join and reload with skewed local clocks', () => {
    const change = (utc: number, seaState: WildlifeWeather['seaState']) => ({
      effectiveUtcSec: utc,
      seaState,
      visibilityM: 12500,
    });
    const h = appendWeather(appendWeather(weather, change(5401, 'storm')), change(5405, 'calm'));
    const at = (utc: number, offset: number) =>
      query(utc + offset - offset, JSON.parse(JSON.stringify(h)) as WildlifeWeather[]);
    expect(at(5410, 86400)).toEqual(at(5410, -1245));
    expect(at(5410, 86400)[0]).toMatchObject({ leavesAtUtcSec: 5401, endUtcSec: 5421 });
    expect(at(5421, 0)).toEqual([]);
    expect(query(5400, appendWeather(appendWeather(weather, change(5300, 'storm')), change(5310, 'breeze')))).toEqual(
      [],
    );
    const dense = Array.from({ length: 8000 }, (_, i) => change(i, 'calm'));
    const sync = appendWeather(dense, change(8000, 'calm'));
    expect(sync).toHaveLength(7201);
    expect(sync[0]!.effectiveUtcSec).toBe(800);
    expect(appendWeather(sync, change(8000, 'rough'))).toHaveLength(7201);
    expect(() => query(5400, [change(5390, 'calm')])).toThrow('history');
  });
  it.each(['cell', 'zone'] as const)(
    'finds a %s track crossing from outside the home cell, including lane endpoints',
    (layer) => {
      const { data } = synthetic(layer);
      expect(gridCell(data.grid, { x: 0, z: 0 })).toBe(8);
      expect(gridCell(data.grid, { x: -0.01, z: 0 })).toBe(7);
      expect(gridCell(data.grid, { x: 8000, z: 0 })).toBe(-1);
      const seen = new Map<string, number>(),
        pos = { x: 0, z: 0, headingRad: 0 };
      for (let t = 0; t < 80_000; t += 29) {
        for (const event of wildlifeEvents(data, weather, calendar, t, { x: 100, z: 0 }, 1000)) {
          const window = Number(event.key.split('/').at(-1));
          seen.set(event.key, window);
          wildlifePosition(event, t, pos);
          if (pos.x >= 0) expect(wildlifeEvents(data, weather, calendar, t, pos, 0)).toContainEqual(event);
          wildlifePosition(event, event.startUtcSec, pos);
          expect([-100, 300]).toContain(pos.x);
          wildlifePosition(event, event.endUtcSec, pos);
          expect([-100, 300].some((x) => Math.abs(pos.x - x) < 0.00001)).toBe(true);
        }
      }
      const wins = [...seen.values()].sort((a, b) => a - b);
      expect(wins.length).toBeGreaterThan(2);
      expect(wins.slice(1).every((w, i) => w - wins[i]! > 2)).toBe(true);
      // A chain of consecutive raw candidates must remain quiet until there are two raw misses.
      for (const w of wins)
        for (const offset of [1, 2]) {
          const key = `${region.regionId}/${region.revision}/${region.seed}/${layer}/${layer === 'zone' ? '0' : '7'}/${w - offset}/1`;
          expect(scheduleHash(key) % 10000).toBeGreaterThanOrEqual(6000);
        }
    },
  );
  it('applies calendar phase, season, storm and visibility exclusions', () => {
    expect([5, 7, 18, 20, -1].map(dayPhaseAt)).toEqual(['dawn', 'day', 'dusk', 'night', 'night']);
    const { data } = synthetic('cell', { when: { dayPhases: ['night'], seasons: ['winter'], seaStates: ['calm'] } });
    const h = [{ ...weather[0]!, seaState: 'calm' as const }];
    const night = () => ({ dayPhase: 'night' as const, season: 'winter' as const });
    let hits = 0;
    for (let t = 0; t < 30000; t += 60) {
      for (const phase of [calendar, () => ({ ...night(), season: 'summer' as const })])
        expect(wildlifeEvents(data, h, phase, t, { x: 0, z: 0 })).toEqual([]);
      hits += wildlifeEvents(data, h, night, t, { x: 0, z: 0 }).length;
      expect(wildlifeEvents(data, [{ ...h[0]!, seaState: 'storm' }], night, t, { x: 0, z: 0 })).toEqual([]);
    }
    expect(hits).toBeGreaterThan(0);
    expect(query(5400, [{ ...weather[0]!, visibilityM: 1 }])).toEqual([]);
    expect(conditionsAt(weather, calendar, 5400)).toMatchObject({ season: 'summer', seaState: 'breeze' });
  });
});
