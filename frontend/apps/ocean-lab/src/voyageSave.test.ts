import { expect, it } from 'vitest';
import { HULLS } from '@aos/sailing-model';
import { portCheckpoint, readVoyage, type Voyage } from './voyageSave';
import { startRoute } from './route';
const hull = HULLS['hero-merchant']!;
const world = { bounds: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 }, elevationAt: () => -20 };
const pos = { x: 1, z: 2 };
const voyage: Voyage = {
  version: 1,
  region: 'lab',
  hull: hull.id,
  waypoint: null,
  route: null,
  motion: { pos, headingRad: 0, yawRateRadS: 0, sails: 'furled', sailFill: 0, speedMs: 0, grounded: false },
};
const read = (value: unknown) => readVoyage(value, 'lab', hull, world, (p) => p.x > 0);
it('rejects invalid hulls, unsafe positions and impossible motion', () => {
  expect(read(voyage)).toMatchObject(voyage);
  for (const patch of [{ region: 'other' }, { hull: 'other' }, { version: 2 }])
    expect(read({ ...voyage, ...patch })).toBeNull();
  for (const patch of [
    { headingRad: NaN },
    { speedMs: Infinity },
    { pos: { x: -2, z: 5 } },
    { rowing: { phase: 'rowing', deployment: 2 } },
    { anchor: { phase: 'holding', weighRemainingSec: 0, point: { x: 150, z: 2 } } },
  ])
    expect(read({ ...voyage, motion: { ...voyage.motion, ...patch } })).toBeNull();
});

it('clears only the course when a destination is unsafe or malformed', () => {
  for (const patch of [{ route: startRoute(pos, Array(13).fill(pos)) }, { waypoint: { x: -1, z: 1 } }]) {
    expect(read({ ...voyage, ...patch })).toMatchObject({
      courseCleared: true,
      route: null,
      waypoint: null,
      motion: { pos, sails: 'furled' },
    });
  }
});

it('restores a valid appearance independently of the berth and rejects unsafe street positions', () => {
  const saved = {
    ...voyage,
    ashore: { x: -4, z: 5.5 },
    look: { coat: 'Bordeaux', hat: false, hair: 'invalid', beard: 123 },
  };
  expect(portCheckpoint(saved, 'lab', 'velastra')).toMatchObject({
    ashore: saved.ashore,
    look: { coat: 'Bordeaux', hat: false, hair: 'Chestnut', beard: true },
  });
  expect(portCheckpoint({ ...saved, portId: 'torre-grigia' }, 'lab', 'torre-grigia').ashore).toEqual(saved.ashore);
  for (const other of ['torre-grigia', null]) expect(portCheckpoint(saved, 'lab', other).ashore).toBeNull();
  for (const ashore of [{ x: 0, z: -172 }, { x: NaN, z: 0 }, { x: 4.5, z: 0.75 }, 'quay'])
    expect(portCheckpoint({ ...saved, ashore }, 'lab', 'velastra').ashore).toBeNull();
});

it('restores final braking only on an active last leg and retains the arrived mark', () => {
  const stops = [
    { x: 30, z: 40 },
    { x: 200, z: 200 },
  ];
  const route = startRoute(pos, stops);
  expect(read({ ...voyage, braking: true, waypoint: stops[0] })?.braking).toBe(true);
  expect(read({ ...voyage, braking: true, route })?.braking).toBe(false);
  const last = { ...route, currentIndex: 1 };
  expect(read({ ...voyage, braking: true, route: last })?.braking).toBe(true);
  const arrived = { ...last, paused: true, pauseReason: 'Arrived' };
  expect(read({ ...voyage, braking: true, route: arrived })).toMatchObject({ braking: false, route: arrived });
});
