import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Coast, spawn, distance } from './geography';
import { shippingLanes, trafficSample, escortMark } from './traffic';
import { escapeCourse } from './recovery';
import { chartMarker } from './chartMarker';
import { findTowns } from './directory';
import { commodities, lotLimits, profile, soloMarket } from './markets';
import { memoryStore } from './soloStore';
import { FIXED_STEP_SEC, HULLS, stepShip } from '@aos/sailing-model';
import { angleDelta, type ShipMotionState } from '@aos/contracts';

const buf = gunzipSync(
  readFileSync(new URL('../../../../../shared/data/world/mediterranean/shore.bin', import.meta.url)),
);
const coast = new Coast(new Int32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4));
const venice = findTowns('Venice')[0]!;
it('leaves open water outside the painted marker clickable at basin scale', () => {
  const hits = [{ place: venice, x: 445, y: 235, radius: 5 }];
  expect(chartMarker(hits, 445, 235)).toBe(venice);
  expect(chartMarker(hits, 457, 248)).toBeUndefined();
  expect(chartMarker(hits, 451, 235)).toBeUndefined();
});
it('keeps eight moving merchants clear of the lagoon shoreline across a floating origin change', () => {
  const lanes = shippingLanes(coast, spawn.pos, 8, 0);
  expect(lanes).toHaveLength(8);
  for (const l of lanes)
    for (let t = 0; t < 500; t += 4) {
      const p = trafficSample(l, spawn.pos, t);
      const abs = trafficSample(l, { x: 0, z: 0 }, t);
      expect(abs.x).toBeCloseTo(p.x + spawn.pos.x);
      expect(abs.z).toBeCloseTo(p.z + spawn.pos.z);
      expect(coast.signedDistance(abs.x, abs.z)).toBeLessThan(-40);
    }
  expect(escortMark(coast, spawn.pos, spawn.pos)).toBeNull();
  expect(escortMark(coast, spawn.pos, venice.pos)).toBeUndefined();
  const mark = escortMark(coast, spawn.pos, { x: spawn.pos.x + 942, z: spawn.pos.z - 825 })!;
  expect(distance(mark, { x: spawn.pos.x + 942, z: spawn.pos.z - 825 })).toBeCloseTo(65);
});
it('turns the brig and rows it into a headwind from a lee shore', () => {
  const pos = { x: -233260, z: 825743 };
  const hull = HULLS['hero-merchant']!;
  while (coast.signedDistance(pos.x, pos.z) < -35 && pos.z < 825910) pos.z += 1;
  expect(-coast.signedDistance(pos.x, pos.z)).toBeGreaterThanOrEqual(34);
  const heading = escapeCourse(coast, pos, 0)!;
  expect(heading).toBeDefined();
  let state: ShipMotionState = {
    pos,
    headingRad: 0,
    speedMs: 0,
    sails: 'furled',
    sailFill: 0,
    yawRateRadS: 0,
    grounded: true,
  };
  for (let t = 0; t < 60; t += FIXED_STEP_SEC) {
    const d = angleDelta(state.headingRad, heading),
      rowing = Math.abs(d) < 0.24;
    state = stepShip(
      state,
      { rudder: Math.max(-1, Math.min(1, d * 4)), sails: 'furled', rowing },
      { backOars: !rowing, world: coast, hull, wind: { fromRad: heading, speedMs: 12 }, loadFraction: 0 },
      FIXED_STEP_SEC,
    );
    expect(coast.signedDistance(state.pos.x, state.pos.z)).toBeLessThan(-30);
    if (coast.signedDistance(state.pos.x, state.pos.z) < -100) break;
  }
  expect(coast.signedDistance(state.pos.x, state.pos.z)).toBeLessThan(-100);
});
it('limits quantities by stock, purse and cargo and balances private transfers', () => {
  const store = memoryStore(),
    board = soloMarket(store, venice);
  const line = profile(venice).line('grain');
  expect(lotLimits({ ...board, purse: 186 }, line, commodities[0]!).buy).toBe(1);
  const order = { commodity: 'grain', units: 5, total: 932, commandId: 'solo', epoch: 0 };
  const bought = soloMarket(store, venice, { ...order, side: 'buy' });
  const saved = soloMarket(store, venice, { ...order, side: 'store', total: 0 });
  expect(saved.entrepot?.grain).toBe(5);
  expect(saved.stock).toEqual(bought.stock);
  const taken = soloMarket(store, findTowns('Burano')[0]!, { ...order, side: 'withdraw', total: 0 });
  expect(taken.hold).toEqual(bought.hold);
  expect(taken.purse).toEqual(bought.purse);
  expect(() => soloMarket(store, venice, { ...order, side: 'withdraw', total: 0 })).toThrow();
});
