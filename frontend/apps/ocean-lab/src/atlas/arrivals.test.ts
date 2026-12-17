import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import parity from '@shared/data/economy/arrivals-parity.json';
import {
  arrivalHint,
  arrivalRules,
  countArrivals,
  forgetArrivals,
  laneTag,
  levelFor,
  loadArrivals,
  soloArrivals,
  type ArrivalBoard,
} from './arrivals';
import { trafficSample } from './traffic';
import data from '@shared/data/world/mediterranean/shipping.json';

const T0 = 1797163200000; // 2026-12-13 12:00 UTC, on a tick
const venice = { id: 'gn-3164603', name: 'Venice' };
const board = (ports: ArrivalBoard['ports'], windowMs = 3600000): ArrivalBoard => ({
  fromMs: T0,
  untilMs: T0 + windowMs,
  nextMs: T0 + 600000,
  windowMs,
  ports,
});

afterEach(() => forgetArrivals());

describe('expected arrivals', () => {
  it('names the lane by the shared thresholds', () => {
    expect([0, 7, 8, 13, 14, 99].map(levelFor)).toEqual(['quiet', 'quiet', 'busy', 'busy', 'crowded', 'crowded']);
  });

  it('counts the same traders as the server for the built-in timetable', () => {
    const counts = countArrivals(T0, T0 + arrivalRules.windowMs);
    const levels: Record<string, number> = {};
    for (const due of Object.values(counts)) if (due > 0) levels[levelFor(due)] = (levels[levelFor(due)] ?? 0) + 1;
    const pinned = ['gn-3164603', 'gn-3176219', 'gn-3181402', 'gn-3185728', 'gn-259973'];
    const fixture = {
      note: 'Pinned by frontend/apps/ocean-lab/src/atlas/arrivals.test.ts and backend/tests/Unit/Movement/PortArrivalsTest.php. Regenerate with UPDATE_PARITY=1 npx vitest run arrivals after an intended rule or timetable change.',
      fromMs: T0,
      windowMs: arrivalRules.windowMs,
      ports: Object.fromEntries(pinned.map((id) => [id, counts[id] ?? 0])),
      levels: Object.fromEntries(Object.entries(levels).sort(([a], [b]) => a.localeCompare(b))),
      total: Object.values(counts).reduce((a, b) => a + b, 0),
    };
    if (process.env.UPDATE_PARITY) {
      const path = new URL('../../../../../shared/data/economy/arrivals-parity.json', import.meta.url);
      writeFileSync(path, JSON.stringify(fixture, null, 2) + '\n');
      expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(fixture);
    }
    expect(fixture).toEqual(parity);
  });

  it('counts an arrival when the drawn merchant stops at the end of its lane', () => {
    // Route 0's slot 4 trades. Walk two round trips of the ship the chart draws, 5 s at a time.
    const route = 0,
      slot = 4,
      lane = data.routes[route]!;
    const offset = Math.floor((2 * lane.trip * slot) / lane.count) + route * 7919;
    const plan = { route, slot, startMs: T0 - ((T0 + offset) % (2 * lane.trip)) };
    let stops = 0,
      before = trafficSample(plan, { x: 0, z: 0 }, T0).moving;
    for (let t = T0 + 5000; t <= T0 + 2 * lane.trip; t += 5000) {
      const moving = trafficSample(plan, { x: 0, z: 0 }, t).moving;
      if (before && !moving) stops++;
      before = moving;
    }
    expect(stops).toBe(2);
  });

  it('builds a solo board for the tick that holds now, with only ports that expect a trader', () => {
    const solo = soloArrivals(T0 + 123456);
    expect(solo).toMatchObject({ fromMs: T0, nextMs: T0 + arrivalRules.tickMs, untilMs: T0 + arrivalRules.windowMs });
    expect(solo.ports[venice.id]).toEqual({ level: levelFor(parity.ports['gn-3164603']), npcTraders: 22 });
    expect(Object.values(solo.ports).every((p) => p.npcTraders > 0)).toBe(true);
  });

  it('writes a text label for every level, never colour alone', () => {
    expect(arrivalHint(board({ [venice.id]: { level: 'busy', npcTraders: 9 } }), venice)).toEqual({
      level: 'busy',
      label: 'Busy lane',
      text: 'Busy lane: 9 traders bound for Venice within the hour',
      detail: 'Merchant traders due on the published timetable. Player ships are not counted.',
    });
    expect(arrivalHint(board({ [venice.id]: { level: 'crowded', npcTraders: 21 } }), venice)?.text).toBe(
      'Crowded lane: 21 traders bound for Venice within the hour',
    );
    expect(arrivalHint(board({ [venice.id]: { level: 'quiet', npcTraders: 1 } }, 7200000), venice)?.text).toBe(
      'Quiet lane: 1 trader bound for Venice within 2 hours',
    );
    expect(arrivalHint(board({}), venice)?.text).toBe('Quiet lane: 0 traders bound for Venice within the hour');
    expect(arrivalHint(undefined, venice)).toBeUndefined();
  });

  it('tags only busy and crowded ports in lists', () => {
    const b = board({
      a: { level: 'quiet', npcTraders: 3 },
      b: { level: 'busy', npcTraders: 9 },
      c: { level: 'crowded', npcTraders: 30 },
    });
    expect(['a', 'b', 'c', 'missing'].map((id) => laneTag(b, id))).toEqual(['', 'Busy lane', 'Crowded lane', '']);
    expect(laneTag(undefined, 'b')).toBe('');
  });

  it('computes solo boards locally and caches them for the tick', async () => {
    const get = vi.fn<(url: string) => Promise<Response>>();
    const first = await loadArrivals(false, T0, get);
    expect(await loadArrivals(false, T0 + 599999, get)).toBe(first);
    expect((await loadArrivals(false, T0 + 600000, get))?.fromMs).toBe(T0 + 600000);
    expect(get).not.toHaveBeenCalled();
  });

  it('fetches the server board once per tick and backs off after a failure', async () => {
    const server = board({ [venice.id]: { level: 'crowded', npcTraders: 15 } });
    const get = vi.fn((url: string) => {
      expect(url).toBe('/api/v1/arrivals');
      return Promise.resolve(new Response(JSON.stringify({ serverTimeMs: T0, ...server })));
    });
    const [a, b] = await Promise.all([loadArrivals(true, T0, get), loadArrivals(true, T0 + 1, get)]);
    expect(a?.ports[venice.id]).toEqual({ level: 'crowded', npcTraders: 15 });
    expect(b).toBe(a);
    expect(await loadArrivals(true, T0 + 599000, get)).toBe(a);
    expect(get).toHaveBeenCalledTimes(1);

    const broken = vi.fn(() => Promise.resolve(new Response('{"ports":{"x":{"level":"jammed"}}}')));
    expect(await loadArrivals(true, T0 + 600000, broken)).toBeUndefined();
    expect(await loadArrivals(true, T0 + 630000, broken)).toBeUndefined();
    expect(broken).toHaveBeenCalledTimes(1);
    const down = vi.fn(() => Promise.reject(new Error('offline')));
    expect(await loadArrivals(true, T0 + 660001, down)).toBeUndefined();
    expect(down).toHaveBeenCalledTimes(1);
  });
});
