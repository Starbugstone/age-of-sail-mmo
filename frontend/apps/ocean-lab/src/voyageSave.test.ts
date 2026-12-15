import { expect, it } from 'vitest';
import { HULLS } from '@aos/sailing-model';
import { portCheckpoint, readVoyage, type Voyage } from './voyageSave';
import { resolveLook, starterLook, wardrobe } from './port/appearance';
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

it('keeps only a valid rescue rail without rejecting older voyages or clearing the ship', () => {
  for (const rescueSide of [-1, 1]) {
    expect(read({ ...voyage, rescueSide })?.rescueSide).toBe(rescueSide);
    expect(read({ ...voyage, rescueSide, waypoint: { x: -1, z: 1 } })).toMatchObject({
      rescueSide,
      courseCleared: true,
    });
  }
  for (const rescueSide of [undefined, null, 0, 2, -0.5, '-1', true]) {
    const restored = read({ ...voyage, rescueSide });
    expect(restored).toMatchObject(voyage);
    expect(restored?.rescueSide).toBeUndefined();
  }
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

it('distinguishes an appearance-only preview from a damaged voyage', () => {
  const look = { ...starterLook, coat: 'Juniper', hat: false };
  const preview = { version: 1, region: 'lab', appearanceOnly: true, look };
  expect(portCheckpoint(preview, 'lab', null)).toEqual({ appearanceOnly: true, look, ashore: null });
  expect(read(preview)).toBeNull();
  for (const patch of [
    { version: 2 },
    { region: 'other' },
    { look: null },
    { appearanceOnly: undefined },
    { hull: 'other' },
    { motion: null },
    { route: startRoute(pos, [pos]) },
  ]) {
    expect(portCheckpoint({ ...preview, ...patch }, 'lab', null).appearanceOnly).toBe(false);
  }
});

it('uses the saved palette and accessories at sea, with safe defaults for obsolete selections', () => {
  const saved = {
    ...voyage,
    look: { coat: 'Ochre', skin: 'Umber', hair: 'Silver', sash: '#ffffff', hat: false, beard: true, queue: false },
  };
  const { look } = portCheckpoint(saved, 'lab', null);
  expect(resolveLook(look)).toEqual({
    coat: wardrobe.coat.Ochre,
    skin: wardrobe.skin.Umber,
    hair: wardrobe.hair.Silver,
    sash: wardrobe.sash.Scarlet,
    hat: false,
    beard: true,
    queue: false,
    female: false,
  });
  expect(look.coat).toBe('Ochre');
});

it('only restores an explicit manual sail order on an active leg', () => {
  const route = startRoute(pos, [{ x: 100, z: 100 }]);
  expect(read({ ...voyage, propulsion: 'manual', route })?.propulsion).toBe('manual');
  expect(read({ ...voyage, propulsion: 'manual', waypoint: route.stops[0] })?.propulsion).toBe('manual');
  expect(read({ ...voyage, propulsion: 'invalid', route })?.propulsion).toBe('auto');
  expect(read({ ...voyage, propulsion: 'manual' })?.propulsion).toBe('auto');
});

it('restores pilot control of the sweeps only for a saved calm with the oars ordered out', () => {
  const motion = { ...voyage.motion, rowing: { phase: 'rowing', deployment: 1 } };
  const rowing = { ...voyage, motion, waypoint: { x: 100, z: 100 } };
  expect(read(rowing)?.propulsion).toBe('auto');
  expect(read({ ...rowing, propulsion: 'calm' })?.propulsion).toBe('calm');
  expect(read({ ...rowing, propulsion: 'calm', motion: voyage.motion })?.propulsion).toBe('auto');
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
