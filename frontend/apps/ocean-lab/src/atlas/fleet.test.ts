import { expect, it } from 'vitest';
import circuits from '@shared/data/world/mediterranean/circuit-parity.json';
import crossings from '@shared/data/world/mediterranean/shipping-parity.json';
import shipping from '@shared/data/world/mediterranean/shipping.json';
import { ports, spawn } from './geography';
import { company, phaseMs, sailDye } from './fleet';
import { soloTraffic, trafficSample } from './traffic';

it('matches the server identities and preserves faction when the harbourmaster renames a ship', () => {
  const plan = { route: 229, slot: 22, startMs: 0 };
  expect(trafficSample(plan, spawn.pos, 0)).toMatchObject({
    actorId: -29335,
    name: 'NPC · Gallows Raven of Venice',
    passage: { role: 'Raider', faction: 'Pirates' },
    hullId: 'hero-merchant',
  });
  expect(trafficSample({ ...plan, slot: 21 }, spawn.pos, 0)).toMatchObject({
    actorId: -29334,
    name: 'NPC · Salt Lion of Venice',
    passage: { role: 'Harbour pilot', faction: 'Merchants' },
    hullId: 'lateen-coaster',
  });
  const npc = { id: 29335, hullId: 'lateen-coaster', name: 'Petrel' };
  expect(trafficSample({ ...plan, slot: 0, route: 3, npc }, spawn.pos, 0)).toMatchObject({
    actorId: -29335,
    name: 'NPC · Petrel',
    passage: { role: 'Raider', faction: 'Pirates' },
    hullId: npc.hullId,
  });
});

it('matches the server patrol across a full circuit without joining the convoy at either quay', () => {
  const now = 1800000000000;
  const plan = { route: 229, slot: 22, startMs: now - 223865 };
  const origin = { x: 0, z: 0 };
  const pirate = trafficSample(plan, origin, now);
  expect(pirate.x).toBeCloseTo(-237705.594, 3);
  expect(pirate.z).toBeCloseTo(831560.936, 3);
  expect(pirate.berth).toBeUndefined();
  expect(pirate.moving).toBe(true);
  expect(trafficSample(plan, origin, now + 240000)).toEqual(pirate);
  expect(trafficSample(plan, origin, now + 120000).x).not.toEqual(pirate.x);
});

it('gives each scheduled vessel a distinct name that the port register can use', () => {
  const names = new Set<string>();
  const hulls = new Set<string>();
  const roles = new Set<string>();
  let total = 0;
  for (const [route, lane] of shipping.routes.entries()) {
    for (let slot = 0; slot < lane.count; slot++) {
      const vessel = trafficSample({ route, slot, startMs: 0 }, spawn.pos, 0);
      const name = vessel.name.replace(/^NPC · /, '');
      if (name.length > 48 || /\d/.test(name)) throw Error('Invalid name: ' + name);
      if (vessel.passage.faction === 'Merchants') {
        const hull =
          lane.tier === 'trunk' ? 'three-mast-trader' : lane.tier === 'regional' ? 'hero-merchant' : 'lateen-coaster';
        if (vessel.hullId !== hull) throw Error('Wrong rig: ' + name);
      }
      names.add(name);
      roles.add(vessel.passage.role);
      hulls.add(vessel.hullId);
      if (slot % 4 === 0 && vessel.passage.faction !== 'Merchants') throw Error('Pirate assigned a public delivery');
      total++;
    }
  }
  expect(names.size).toBe(total);
  expect(hulls.size).toBe(3);
  expect(roles.size).toBeGreaterThanOrEqual(8);
});

it('varies weathering between sister ships without changing their colours on a reload', () => {
  const first = company(3);
  const sister = company(15);
  expect(sister.role).toBe(first.role);
  expect(sailDye(3, first.dye)).not.toEqual(sailDye(15, sister.dye));
  expect(sailDye(3, first.dye)).toEqual(sailDye(3, company(3).dye));
});

it('puts both factions within hailing distance at the Venice start across a day', () => {
  for (let now = 1800000000000; now < 1800086400000; now += 300000) {
    const contacts = soloTraffic(spawn.pos, now)
      .map((plan) => trafficSample(plan, spawn.pos, now))
      .filter(({ x, z }) => Math.hypot(x, z) <= 1500);
    expect(new Set(contacts.map((c) => c.passage.faction))).toEqual(new Set(['Merchants', 'Pirates']));
    expect(new Set(contacts.map((c) => c.hullId)).size).toBeGreaterThanOrEqual(2);
  }
});

it('mixes roles and pirate silhouettes among the closest vessels in the Venice midday sample', () => {
  const now = Date.UTC(2026, 11, 13, 12);
  const position = { x: spawn.pos.x - 500, z: spawn.pos.z - 500 };
  const ships = soloTraffic(position, now).map((plan) => trafficSample(plan, position, now));
  const pirates = ships.filter((ship) => ship.passage.faction === 'Pirates');
  expect(new Set(pirates.map((ship) => ship.hullId)).size).toBe(3);
  expect(new Set(ships.map((ship) => ship.passage.role)).size).toBeGreaterThanOrEqual(8);
});

it('bounds generated shuttles, detours and fleet size while serving all major ports', () => {
  const calls = new Map<string, number>();
  const pairs = new Set<string>();
  let total = 0;
  const major = new Set<string>();
  for (const { a, b, line, count, tier, stops } of shipping.routes) {
    total += count;
    if (tier !== 'coastal') for (const id of stops?.map((s) => s.port) ?? [a, b]) major.add(id);
    if (stops) {
      expect(line.at(-1)!.slice(0, 2)).toEqual(line[0]!.slice(0, 2));
      for (const [i, stop] of stops.entries()) {
        const next = stops[i + 1];
        const leg = line.filter(
          (p) => p[2]! >= stop.departMs && p[2]! <= (next?.departMs ?? line.at(-1)![2]!) - (next ?? stops[0]!).dwellMs,
        );
        const gap = (p: number[], q: number[]) => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!);
        expect(leg.slice(1).reduce((sum, p, j) => sum + gap(leg[j]!, p), 0)).toBeLessThanOrEqual(
          2.5 * gap(leg[0]!, leg.at(-1)!),
        );
      }
      continue;
    }
    const pair = [a, b].sort().join('/');
    expect(pairs.has(pair)).toBe(false);
    pairs.add(pair);
    if (tier === 'coastal') for (const id of [a, b]) calls.set(id, (calls.get(id) ?? 0) + 1);
    const gap = (p: number[], q: number[]) => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!);
    const length = line.slice(1).reduce((sum, p, i) => sum + gap(line[i]!, p), 0);
    // Corinth to Isthmía must go around the Peloponnese.
    if (pair !== 'gn-259289/gn-261721')
      expect(length, pair).toBeLessThanOrEqual((tier === 'coastal' ? 2.5 : 1.6) * gap(line[0]!, line.at(-1)!));
    expect(count).toBeLessThanOrEqual(44);
  }
  for (const { town } of ports) if (town.rank === 1) expect(major.has(town.id), town.name).toBe(true);
  expect(Math.max(...calls.values())).toBeLessThanOrEqual(3);
  expect([...calls.values()].filter((n) => n > 1).length).toBeGreaterThan(ports.length / 2);
  expect(total).toBeLessThanOrEqual(38000);
  expect(Object.keys(shipping.tiles).length).toBeLessThanOrEqual(12500);
});

it.each(crossings)('matches server crossing $route at sea', ({ route, startMs, x, z, hullId, role, destination }) => {
  const ship = trafficSample({ route, slot: 0, startMs }, { x: 0, z: 0 }, 1800000000000);
  expect(ship).toMatchObject({ hullId, passage: { role, destination } });
  expect(ship.x).toBeCloseTo(x, 3);
  expect(ship.z).toBeCloseTo(z, 3);
});

it.each(circuits)(
  'matches circuit $route slot $slot at $now',
  ({ route, slot, now, startMs, x, z, goods, destination, moving }) => {
    const lane = shipping.routes[route]!;
    if (company(route * 128 + slot + 1).faction === 'Merchants') {
      expect(now - ((now + phaseMs(route, slot, lane)) % (2 * lane.trip))).toBe(startMs);
    }
    const ship = trafficSample({ route, slot, startMs }, { x: 0, z: 0 }, now);
    expect(ship).toMatchObject({ moving, passage: { goods, destination } });
    expect(ship.x).toBeCloseTo(x, 3);
    expect(ship.z).toBeCloseTo(z, 3);
  },
);

it('interpolates pace from the server sample without moving a storm-bound ship', () => {
  const plan = { route: 229, slot: 21, startMs: 1000, sampleMs: 11000, departedAt: 500 };
  const held = trafficSample({ ...plan, pace: 0 }, spawn.pos, 31000);
  expect(held).toEqual(trafficSample({ ...plan, pace: 0 }, spawn.pos, 11000));
  expect(held).toMatchObject({ moving: false, v: 0, passage: { departedAt: 500 } });
  const slow = trafficSample({ ...plan, pace: 55 }, spawn.pos, 31000);
  const expected = trafficSample(plan, spawn.pos, 22000);
  expect(slow.x).toBeCloseTo(expected.x);
  expect(slow.z).toBeCloseTo(expected.z);
  expect(slow.v).toBeCloseTo(expected.v * 0.55);
});
