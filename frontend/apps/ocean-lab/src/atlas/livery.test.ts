import { expect, it } from 'vitest';
import shipping from '@shared/data/world/mediterranean/shipping.json';
import { fishingActorBase } from '../multiplayer/rosterView';
import { company } from './fleet';
import { corsair, turnout } from './livery';

// Merchants from every lane, with the hull its service sails.
const traders = shipping.routes.flatMap(({ hullId }, route) =>
  [1, 6, 9].flatMap((slot) => {
    const id = route * 128 + slot + 1;
    return company(id).faction === 'Merchants' ? [{ id, hullId }] : [];
  }),
);

it('turns every trader out the same way on each visit and gives a crowded sea many different ships', () => {
  const seen = new Set<string>();
  for (const { id, hullId } of traders.slice(0, 200)) {
    const { rig, livery } = turnout(-id, hullId);
    expect(turnout(-id, hullId)).toEqual({ rig, livery });
    expect(livery.bareStaff).toBeUndefined();
    seen.add(JSON.stringify([hullId, rig, livery.paint, livery.mark?.pattern, livery.flag]));
  }
  expect(seen.size).toBeGreaterThan(60);
});

it('keeps each rig on the hull it was built for and sails both rigs from the coasts that used them', () => {
  const rigs = new Map<string, number>();
  for (const { id, hullId } of traders) {
    const { rig } = turnout(-id, hullId);
    if (rig) expect(hullId).toBe(rig === 'xebec' ? 'three-mast-trader' : 'lateen-coaster');
    rigs.set(`${hullId} ${rig}`, (rigs.get(`${hullId} ${rig}`) ?? 0) + 1);
  }
  for (const kind of [
    'lateen-coaster felucca',
    'lateen-coaster undefined',
    'three-mast-trader xebec',
    'three-mast-trader undefined',
  ])
    expect(rigs.get(kind), kind).toBeGreaterThan(5);
});

it('puts corsairs, and no one else, under dark canvas with their own flag', () => {
  const pirate = Array.from({ length: 128 }, (_, i) => 229 * 128 + i + 1).find(
    (id) => company(id).faction === 'Pirates',
  )!;
  expect(turnout(-pirate, 'lateen-coaster')).toEqual({ rig: 'felucca', livery: corsair });
  expect(turnout(-pirate, 'three-mast-trader').rig).toBe('xebec');
  expect(turnout(-pirate, 'hero-merchant')).toEqual({ rig: undefined, livery: corsair });
  const brightness = (tone: readonly number[]) => tone[0]! + tone[1]! + tone[2]!;
  for (const { id, hullId } of traders)
    expect(brightness(turnout(-id, hullId).livery.sails!)).toBeGreaterThan(3 * brightness(corsair.sails!));
});

it('dresses a fishing boat for her own port', () => {
  const boat = turnout(-fishingActorBase, 'lateen-coaster');
  expect(boat.livery.flag).toBeDefined();
  expect(boat.livery).not.toBe(corsair);
});
