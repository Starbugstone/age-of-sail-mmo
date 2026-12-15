import { it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Coast, spawn, distance } from './geography';
import { soloTraffic, trafficSample, escortMark } from './traffic';
import { escapeCourse } from './recovery';
import { chartMarker } from './chartMarker';
import { findTowns } from './directory';
import { anchorElevation, catchSize, fishingGrounds, nearestBank, netState } from './fishing';
import { Fairways } from './navigation';
import { landFish, quote, commodities, lotLimits, profile, soloMarket } from './markets';
import { memoryStore } from './soloStore';
import { FIXED_STEP_SEC, HULLS, orderAnchor, stepShip } from '@aos/sailing-model';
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
it('samples the same merchants on two clocks and floating origins', () => {
  const now = 1800000000000;
  const lanes = soloTraffic(spawn.pos, now);
  expect(lanes.length).toBeGreaterThanOrEqual(6);
  const later = soloTraffic(spawn.pos, now + 1000);
  for (const plan of lanes) {
    const p = trafficSample(plan, spawn.pos, now);
    const abs = trafficSample(plan, { x: 0, z: 0 }, now);
    expect(abs.x).toBeCloseTo(p.x + spawn.pos.x);
    expect(abs.z).toBeCloseTo(p.z + spawn.pos.z);
    expect(coast.signedDistance(abs.x, abs.z)).toBeLessThan(-31);
    const other = later.find((q) => q.route === plan.route && q.slot === plan.slot);
    if (other) expect(trafficSample(other, spawn.pos, now + 1000)).toEqual(trafficSample(plan, spawn.pos, now + 1000));
    if (p.moving) expect(distance(p, trafficSample(plan, spawn.pos, now + 1000))).toBeGreaterThan(0);
  }
  expect(escortMark(coast, spawn.pos, spawn.pos)).toBeNull();
  expect(escortMark(coast, spawn.pos, venice.pos)).toBeUndefined();
  const mark = escortMark(coast, spawn.pos, { x: spawn.pos.x + 942, z: spawn.pos.z - 825 })!;
  expect(distance(mark, { x: spawn.pos.x + 942, z: spawn.pos.z - 825 })).toBeCloseTo(65);
});
it('preserves a named merchant across route changes without replacing the original slot', () => {
  const npc = { id: 1172111, name: 'West Petrel', hullId: 'lateen-coaster' };
  const origin = { x: 0, z: 0 };
  const plan = { route: 0, slot: 0, startMs: 1000 };
  const before = trafficSample({ ...plan, npc }, origin, 1000);
  const after = trafficSample({ ...plan, route: 1, npc }, origin, 1000);
  expect(after).toMatchObject({ actorId: -npc.id, name: 'NPC · West Petrel', hullId: npc.hullId });
  expect(before.actorId).toBe(after.actorId);
  expect(before.actorId).not.toBe(trafficSample(plan, origin, 1000).actorId);
  expect(before.passage).not.toEqual(after.passage);
});
it('turns the brig and rows it into a headwind from a lee shore', () => {
  const pos = { x: -233260, z: 825743 };
  const hull = HULLS['hero-merchant']!;
  while (coast.signedDistance(pos.x, pos.z) < -35 && pos.z < 825910) pos.z += 1;
  expect(-coast.signedDistance(pos.x, pos.z)).toBeGreaterThanOrEqual(34);
  const { heading } = escapeCourse(coast, pos, 0)!;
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
it('limits quantities by stock, purse and cargo and balances private transfers', ({ onTestFinished }) => {
  // Merchant calls move solo stock with the clock (merchantSupply.ts): pin it and quote from the board.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 15, 12) });
  onTestFinished(() => void vi.useRealTimers());
  const store = memoryStore(),
    board = soloMarket(store, venice);
  const line = profile(venice).line('grain');
  const one = quote(line, board.stock.grain!, 'buy', 1)!;
  expect(lotLimits({ ...board, purse: one }, line, commodities[0]!).buy).toBe(1);
  const order = { commodity: 'grain', units: 5, commandId: 'solo', epoch: 0 };
  const bought = soloMarket(store, venice, {
    ...order,
    side: 'buy',
    maxTotal: quote(line, board.stock.grain!, 'buy', 5)!,
  });
  const saved = soloMarket(store, venice, { ...order, side: 'store' });
  expect(saved.entrepot?.grain).toBe(5);
  expect(saved.stock).toEqual(bought.stock);
  const taken = soloMarket(store, findTowns('Burano')[0]!, { ...order, side: 'withdraw' });
  expect(taken.hold).toEqual(bought.hold);
  expect(taken.purse).toEqual(bought.purse);
  expect(() => soloMarket(store, venice, { ...order, side: 'withdraw' })).toThrow();
});

it('allows a solo brig to anchor on every active reef and refuses yesterday’s coordinates', () => {
  for (let day = 0; day < 3; day++) {
    const ms = day * 86400000;
    for (const bank of fishingGrounds(ms).filter((g) => !g.offshore)) {
      expect(coast.clearLeg(bank, bank, bank.radiusM + 31), bank.name).toBe(true);
      const state = {
        pos: bank,
        headingRad: 0,
        speedMs: 0,
        sails: 'furled' as const,
        sailFill: 0,
        yawRateRadS: 0,
        grounded: false,
      };
      const drop = (at: number) =>
        orderAnchor(
          state,
          HULLS['hero-merchant']!,
          {
            bounds: coast.bounds,
            elevationAt: (x, z) => anchorElevation(coast.elevationAt(x, z), { x, z }, at),
          },
          true,
        );
      expect(drop(ms).state.anchor, bank.name).toBeDefined();
      expect(drop(ms + 86400000).refusedDepthM, bank.name).toBeGreaterThan(40);
    }
  }
});

it('plots the nearest daily grounds around islands and sells a timed haul through the local market', () => {
  const now = 1797163200000;
  const raw = gunzipSync(
    readFileSync(new URL('../../../../../shared/data/world/mediterranean/lanes.bin', import.meta.url)),
  );
  const lanes = new Fairways(new Int32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4));
  const marks = [0, 1, 2].map((day) => nearestBank(spawn.pos, now + 86400000 * day));
  expect(new Set(marks.map((p) => p.x)).size).toBe(3);
  const sete = findTowns('Sète')[0]!.approach;
  for (const [day, p] of marks.entries()) {
    expect(lanes.plan(coast, spawn.pos, p)).toHaveProperty('stops');
    expect(lanes.plan(coast, sete, nearestBank(sete, now + 86400000 * day))).toHaveProperty('stops');
  }
  expect([59, 60, 90, 120, 600].map((s) => catchSize(s))).toEqual([0, 2, 3, 4, 4]);
  expect(netState(now, null, now + 59000)).toMatchObject({ kind: 'out', readyInSec: 1 });
  const store = memoryStore();
  landFish(store, 4);
  const board = soloMarket(store, venice);
  const commodity = 'fresh-fish';
  const line = profile(venice).line(commodity);
  const total = quote(line, board.stock[commodity]!, 'sell', 4)!;
  const sold = soloMarket(store, venice, {
    commodity,
    side: 'sell',
    units: 4,
    minTotal: total,
    commandId: 'fish',
    epoch: 0,
  });
  expect(sold.purse).toBe(board.purse + total);
  expect(sold.hold[commodity]).toBe(0);
});
