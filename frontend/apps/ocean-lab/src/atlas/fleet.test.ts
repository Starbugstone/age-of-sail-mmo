import { expect, it } from 'vitest';
import shipping from '@shared/data/world/mediterranean/shipping.json';
import { spawn } from './geography';
import { company, sailDye } from './fleet';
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
  const ships = soloTraffic(spawn.pos, now).map((plan) => trafficSample(plan, spawn.pos, now));
  const pirates = ships.filter((ship) => ship.passage.faction === 'Pirates');
  expect(new Set(pirates.map((ship) => ship.hullId)).size).toBe(3);
  expect(new Set(ships.map((ship) => ship.passage.role)).size).toBeGreaterThanOrEqual(8);
});
