import type { SeaStateId } from '@aos/contracts';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import data from '@shared/data/captain/log.json';
import roster from '@shared/data/wildlife/species.json';
import { towns } from '../directory';
import { fishingGrounds, offshoreGrounds } from '../fishing';
import { cargoGoods } from '../markets';
import { createSeaSightings, mediterraneanWildlifeEvents, wildlifeConditions } from '../medWildlife';
import { outposts } from '../outposts';
import { pointsOfInterest } from '../pointsOfInterest';
import { regionOf } from '../regionalEvents';
import { coast } from '../testLand';
import {
  emptyLog,
  goals,
  has,
  honourOf,
  isGreatPort,
  measured,
  pathGoals,
  paths,
  rankOf,
  ranks,
  record,
  renown,
  speciesIds,
  type Deed,
  type Measure,
} from './logRules';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 23, 9, 0, 0);
const venice = 'gn-3164603';
const greatPorts = towns.filter((t) => isGreatPort(t.id)).map((t) => t.id);
const small = towns.filter((t) => !isGreatPort(t.id)).map((t) => t.id);

describe('the goals', () => {
  it('have ids of their own, a path, and words short enough to read at the helm', () => {
    expect(new Set(goals.map((g) => g.id)).size).toBe(goals.length);
    for (const g of goals) {
      expect(
        paths.map((p) => p.id),
        g.id,
      ).toContain(g.path);
      expect(g.id.length, g.id).toBeLessThanOrEqual(40);
      expect(g.title.length, g.id).toBeLessThanOrEqual(36);
      expect(g.task.length, g.id).toBeLessThanOrEqual(60);
    }
    for (const g of data.goals) expect(g.story.length, g.id).toBeLessThanOrEqual(130);
  });

  it('can all be reached in the world as it is', () => {
    const most: Partial<Record<Measure, number>> = {
      greatPorts: greatPorts.length,
      landmarks: greatPorts.length,
      regions: new Set(towns.map((t) => regionOf(t.id)).filter(Boolean)).size,
      places: pointsOfInterest.length,
      species: speciesIds.length,
      outposts: outposts.filter((o) => !o.closed).length,
      goods: cargoGoods.length,
      groundKinds: new Set([0, 1, 2, 3, 4, 5].flatMap((d) => fishingGrounds(T0 + d * DAY).map((g) => g.kind))).size,
      esteem: 100,
      infamy: 100,
    };
    for (const g of goals) expect(g.target, g.id).toBeLessThanOrEqual(most[g.measure] ?? Infinity);
  });

  it('count only wildlife worth a page', () => {
    const tiers = new Map(roster.species.map((s) => [s.id, s.tier]));
    for (const id of speciesIds) expect(tiers.get(id), id).toMatch(/^(occasional|rare)$/);
  });

  it('give every path an honour within its own goals, also away from the shared sea', () => {
    for (const p of paths) expect(p.honours.at(-1)!.goals, p.id).toBeLessThanOrEqual(pathGoals(p.id, false).length);
    expect(pathGoals('merchants', true).length).toBe(pathGoals('merchants', false).length + 1);
  });

  it('and discoveries together are enough to make an Admiral, and one path alone is not', () => {
    const all = goals.reduce((n, g) => n + g.renown, 0);
    expect(all + greatPorts.length * data.renown.greatPort).toBeGreaterThan(ranks.at(-1)!.renown);
    for (const p of paths)
      expect(pathGoals(p.id, true).reduce((n, g) => n + g.renown, 0)).toBeLessThan(ranks.at(-1)!.renown);
  });
});

describe('a deed', () => {
  it('writes each discovery once and never again', () => {
    const log = emptyLog();
    expect(record(log, { type: 'port', id: venice }, T0, venice).map((e) => e.id)).toEqual([venice, 'first-dock']);
    expect(record(log, { type: 'port', id: venice }, T0 + 1000, venice)).toEqual([]);
    expect(log.entries.get('port:' + venice)).toMatchObject({ at: T0, near: venice });
  });

  it('counts a crew once however often it is hailed in a while', () => {
    const log = emptyLog();
    for (const at of [0, 60_000, 170_000]) record(log, { type: 'hail', ship: 7 }, T0 + at, venice);
    record(log, { type: 'hail', ship: 8 }, T0 + 170_000, venice);
    expect(measured(log, 'hails')).toBe(2);
    record(log, { type: 'hail', ship: 7 }, T0 + data.hailAgainMs, venice);
    expect(measured(log, 'hails')).toBe(3);
  });

  it('counts one night once, across midnight', () => {
    const log = emptyLog();
    const night = Date.UTC(2026, 11, 23, 22);
    for (const h of [0, 3, 8]) record(log, { type: 'night' }, night + h * 3_600_000, null);
    expect(measured(log, 'nights')).toBe(1);
    record(log, { type: 'night' }, night + DAY, null);
    expect(measured(log, 'nights')).toBe(2);
  });

  it('takes no credit for a loss, an unknown price or an empty net', () => {
    const log = emptyLog();
    record(log, { type: 'sale', good: 'grain', profit: -40 }, T0, venice);
    record(log, { type: 'sale', good: 'wine', profit: null }, T0, venice);
    record(log, { type: 'catch', units: 0, ground: 'reef' }, T0, venice);
    expect(measured(log, 'profitable')).toBe(0);
    expect(measured(log, 'goods')).toBe(2);
    expect(measured(log, 'groundKinds')).toBe(0);
    expect(has(log, 'goal', 'first-catch')).toBe(false);
  });

  it('knows only landmarks, places and creatures the world has', () => {
    const log = emptyLog();
    expect(record(log, { type: 'landmark', id: small[0]! }, T0, null)).toEqual([]);
    expect(record(log, { type: 'place', id: 'atlantis' }, T0, null)).toEqual([]);
    expect(record(log, { type: 'species', id: 'yellow-legged-gull' }, T0, null)).toEqual([]);
  });
});

it('raises rank and honours from the log alone', () => {
  const log = emptyLog();
  expect(rankOf(renown(log))).toMatchObject({ title: 'Deckhand', index: 0, next: { title: 'Able Seaman' } });
  expect(rankOf(99_999)).toMatchObject({ title: 'Admiral', next: null });
  const explorer = paths.find((p) => p.id === 'explorer')!;
  expect(honourOf(log, explorer)).toMatchObject({ done: 0, title: null, next: { title: 'Lookout' } });
  for (const id of small.slice(0, 5)) record(log, { type: 'port', id }, T0, id);
  for (const p of pointsOfInterest.slice(0, 5)) record(log, { type: 'place', id: p.id }, T0, null);
  expect(honourOf(log, explorer)).toMatchObject({ done: 2, title: 'Lookout', next: { title: 'Pilot' } });
  // first-dock 10, five-harbours 20, stones-and-lamps 25, five ports and five places.
  expect(renown(log)).toBe(55 + 5 * data.renown.port + 5 * data.renown.place);
});

describe('PHP parity', () => {
  const [rules, sightings] = ['log-parity.json', 'log-sightings-parity.json'].map((name) =>
    resolve(import.meta.dirname, '../../../../../../shared/data/captain/' + name),
  ) as [string, string];
  const note =
    'Pinned by frontend/apps/ocean-lab/src/atlas/captainLog/logRules.test.ts and backend/tests/Unit/Log/LogParityTest.php. Regenerate with UPDATE_PARITY=1 npx vitest run logRules after an intended rule change.';

  // UPDATE_PARITY=1 npx vitest run logRules rewrites both fixtures that LogParityTest.php reads.
  it('applies the same deeds with the same result', () => {
    const deeds: Deed[] = [
      { type: 'sail' },
      { type: 'port', id: venice },
      { type: 'port', id: venice },
      { type: 'landmark', id: venice },
      { type: 'landmark', id: small[0]! },
      { type: 'sale', good: 'grain', profit: -12 },
      { type: 'sale', good: 'grain', profit: 4_200 },
      { type: 'sale', good: 'silk', profit: null },
      { type: 'sale', good: 'silk', profit: 1_300_000 },
      { type: 'outpost', id: 'sant-andrea', good: 'wine', profit: 900 },
      { type: 'place', id: 'sant-andrea' },
      { type: 'place', id: 'atlantis' },
      { type: 'species', id: 'fin-whale' },
      { type: 'species', id: 'common-tern' },
      { type: 'catch', units: 0, ground: 'reef' },
      { type: 'catch', units: 9, ground: 'reef' },
      { type: 'catch', units: 95, ground: 'lamp' },
      { type: 'hail', ship: 4 },
      { type: 'hail', ship: 4 },
      { type: 'hail', ship: 5 },
      { type: 'night' },
      { type: 'night' },
      { type: 'signal', action: 'warn', reputation: 26, silver: 0 },
      { type: 'signal', action: 'report', reputation: 20, silver: 300 },
      { type: 'signal', action: 'menace', reputation: -16, silver: 700 },
      { type: 'signal', action: 'inform', reputation: -31, silver: 4_600 },
      { type: 'kraken' },
      ...greatPorts.map((id) => ({ type: 'port', id }) as const),
      ...small.slice(0, 40).map((id) => ({ type: 'port', id }) as const),
    ];
    const log = emptyLog();
    const steps = deeds.map((deed, i) => {
      const at = T0 + i * 100_000 + (i === 21 ? DAY : 0);
      return { deed, at, fresh: record(log, deed, at, null).map((e) => e.kind + ':' + e.id) };
    });
    const measures = Object.fromEntries([...new Set(goals.map((g) => g.measure))].map((m) => [m, measured(log, m)]));
    const fixture = { note, steps, counters: log.counters, hailed: log.hailed, measures, renown: renown(log) };
    if (process.env.UPDATE_PARITY) writeFileSync(rules, JSON.stringify(fixture) + '\n');
    expect(fixture).toEqual(JSON.parse(readFileSync(rules, 'utf8')));
  });

  type Look = { x: number; z: number; ms: number; sea: SeaStateId; hour: number; seen: string[] };
  const seenFrom = ({ x, z, ms, sea, hour }: Omit<Look, 'seen'>) => {
    const sightings = createSeaSightings();
    const events = mediterraneanWildlifeEvents(coast, { x, z }, { x, z }, ms / 1000, wildlifeConditions(ms, sea, hour));
    sightings.observe(events, { x, z }, 0, { x, z }, ms / 1000);
    return sightings
      .entries()
      .map((s) => s.speciesId)
      .sort();
  };
  /** Decks around the fishing banks until every creature was seen, none more than three times over. */
  function search() {
    let seed = 7;
    const roll = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    const kept = new Map(['nothing', ...speciesIds].map((id) => [id, 0]));
    const looks: Look[] = [];
    while (Math.min(...kept.values()) < 1) {
      const ms = Date.UTC(2026, roll(12), 1 + roll(28)) + roll(86_400) * 1000;
      const banks = offshoreGrounds(ms);
      const bank = banks[roll(banks.length)]!;
      const spread = roll(2) ? 1800 : 60_000;
      const at = { x: bank.x + roll(spread) - spread / 2, z: bank.z + roll(spread) - spread / 2, ms };
      const look = { ...at, sea: (['calm', 'breeze', 'rough'] as const)[roll(3)]!, hour: roll(24) + 0.5 };
      const seen = seenFrom(look);
      const kinds = seen.length ? seen : ['nothing'];
      if (kinds.every((id) => kept.get(id)! >= 3)) continue;
      for (const id of kinds) kept.set(id, kept.get(id)! + 1);
      looks.push({ ...look, seen });
    }
    return looks;
  }

  it('sees the same creatures from the same deck', { timeout: 120_000 }, () => {
    if (process.env.UPDATE_PARITY) writeFileSync(sightings, JSON.stringify({ note, looks: search() }) + '\n');
    const { looks } = JSON.parse(readFileSync(sightings, 'utf8')) as { looks: Look[] };
    for (const look of looks) expect(seenFrom(look), JSON.stringify(look)).toEqual(look.seen);
    expect([...new Set(looks.flatMap((l) => l.seen))].sort()).toEqual([...speciesIds].sort());
  });
});
