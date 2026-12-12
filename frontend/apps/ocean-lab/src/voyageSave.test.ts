import { expect, it } from 'vitest';
import { HULLS } from '@aos/sailing-model';
import { readVoyage, type Voyage } from './voyageSave';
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
