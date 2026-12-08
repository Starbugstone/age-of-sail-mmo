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
  prepareWildlifeReplay,
  wildlifeEvents,
  type WildlifeWeather,
} from './index';

const region = regionJson as WildlifeRegionData;
const species = speciesJson.species as WildlifeSpeciesDefinition[];
const base = loadLabWildlife();
const calendar = () => ({ dayPhase: 'day' as const, season: 'summer' as const });
const weather = fixture.weather as WildlifeWeather[];
const centre = fixture.encounters[0]!.centre;
const sighting = fixture.encounters[0]!.utc;
const query = (utc: number, h = weather) => wildlifeEvents(base, h, calendar, utc, centre);
function synthetic(
  layer: 'cell' | 'zone' = 'cell',
  override: Partial<WildlifeSpeciesDefinition> = {},
  activeFrom = -Infinity,
  chance = 0.6,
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
    { ...region, sites: [], schedule: { ...region.schedule, cellChance: { coast: chance }, zoneChance: chance } },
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
  it('compares a raw chance draw at the exact integer threshold', () => {
    for (const v of fixture.thresholds) {
      expect(scheduleHash(v.key) % 10000).toBe(v.roll);
      const { data } = synthetic('cell', {}, -Infinity, v.threshold / 10000);
      const events = wildlifeEvents(data, weather, calendar, v.utc, { x: 0, z: 0 });
      expect(events.some((e) => e.key + '/1' === v.key)).toBe(v.accepted);
    }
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
    for (const patch of [{ regionId: 'outer' }, { revision: region.revision + 1 }, { seed: 19 }]) {
      const r = { ...region, ...patch },
        data = prepareWildlife(
          r,
          { version: 1, species },
          { ...base.grid, regionId: r.regionId, revision: r.revision },
        );
      expect(wildlifeEvents(data, weather, calendar, sighting, centre)).not.toEqual(query(sighting));
    }
    const next = prepareWildlife(region, { version: 1, species }, base.grid, sighting);
    expect(wildlifeEvents(next, weather, calendar, sighting, centre)).toEqual([]);
    expect(() => prepareWildlife(region, { version: 1, species }, base.grid, sighting - 1)).toThrow();
  });
  it('uses the server activation for a preloaded revision and reconstructs it from a fresh sync', () => {
    const version = region.revision + 1;
    const next = prepareWildlife(
      { ...region, revision: version },
      { version: 1, species },
      { ...base.grid, revision: version },
    );
    const old = { revision: region.revision, activeFromUtcSec: -1800 },
      pending = { revision: version, activeFromUtcSec: sighting };
    const rolling = prepareWildlifeReplay(
      { regionId: region.regionId, weather, revisions: [old, pending] },
      sighting - 1,
      [base, next],
    );
    const reload = prepareWildlifeReplay({ regionId: region.regionId, weather, revisions: [pending] }, sighting, [
      next,
    ]);
    expect(rolling(sighting - 1, centre, 3000, calendar)).toEqual(query(sighting - 1));
    expect(rolling(sighting, centre, 3000, calendar)).toEqual([]);
    for (let i = 0; i < 1800; i += 30)
      expect(rolling(sighting + i, centre, 3000, calendar)).toEqual(reload(sighting + i, centre, 3000, calendar));
    expect(() =>
      prepareWildlifeReplay({ regionId: region.regionId, weather: [], revisions: [pending] }, sighting, [next]),
    ).toThrow('history');
  });
  it('replays exclusion, fade, pending starts and recovery for a late join and reload with skewed local clocks', () => {
    const change = (utc: number, seaState: WildlifeWeather['seaState']) => ({
      effectiveUtcSec: utc,
      seaState,
      visibilityM: 12500,
    });
    const h = appendWeather(appendWeather(weather, change(sighting + 1, 'storm')), change(sighting + 5, 'calm'));
    // Presence supplies server UTC at the midpoint of the request. The client advances from
    // that anchor on its own monotonic clock, even after a tab restart changes the time origin.
    const at = (utc: number, localOrigin: number) => {
      const syncUtc = sighting + 5;
      const requestMs = localOrigin - 40,
        responseMs = localOrigin + 40;
      const nowMs = localOrigin + (utc - syncUtc) * 1000;
      const estimatedUtc = syncUtc + (nowMs - (requestMs + responseMs) / 2) / 1000;
      return query(estimatedUtc, JSON.parse(JSON.stringify(h)) as WildlifeWeather[]);
    };
    expect(at(sighting + 10, 86400)).toEqual(at(sighting + 10, -1245));
    expect(at(sighting + 10, 86400)[0]).toMatchObject({ leavesAtUtcSec: sighting + 1, endUtcSec: sighting + 21 });
    expect(at(sighting + 21, 0)).toEqual([]);
    expect(
      query(
        sighting,
        appendWeather(
          appendWeather(weather, change(fixture.encounters[0]!.events[0]!.startUtcSec - 5, 'storm')),
          change(fixture.encounters[0]!.events[0]!.startUtcSec - 2, 'breeze'),
        ),
      ),
    ).toEqual([]);
    const dense = Array.from({ length: 8000 }, (_, i) => change(i, 'calm'));
    const sync = appendWeather(dense, change(8000, 'calm'));
    expect(sync).toHaveLength(7201);
    expect(sync[0]!.effectiveUtcSec).toBe(800);
    expect(appendWeather(sync, change(8000, 'rough'))).toHaveLength(7201);
    expect(() => query(sighting, [change(sighting - 10, 'calm')])).toThrow('history');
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
  it('rejects invalid grids, probabilities, track endpoints and unresolved sites', () => {
    expect(() => prepareWildlife({ ...region, seed: 0.5 }, { version: 1, species }, base.grid)).toThrow();
    expect(() => prepareWildlife(region, { version: 1, species: [...species, species[0]!] }, base.grid)).toThrow();
    expect(() =>
      prepareWildlife(
        { ...region, schedule: { ...region.schedule, zoneChance: -1 } },
        { version: 1, species },
        base.grid,
      ),
    ).toThrow();
    for (const p of [
      { ...base.grid.anchors[0]!, to: { x: 1e6, z: 0 } },
      { ...base.grid.anchors[0]!, siteId: 'missing' },
    ])
      expect(() => prepareWildlife(region, { version: 1, species }, { ...base.grid, anchors: [p] })).toThrow();
  });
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
    expect(query(sighting, [{ ...weather[0]!, visibilityM: 1 }])).toEqual([]);
    expect(conditionsAt(weather, calendar, sighting)).toMatchObject({ season: 'summer', seaState: 'breeze' });
  });
});
