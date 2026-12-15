import { describe, expect, it, vi } from 'vitest';
import type { ShipMotionState } from '@aos/contracts';
import { FIXED_STEP_SEC, HULLS, stepShip } from '@aos/sailing-model';
import { arrivalTimes } from './arrival';
import { findTowns } from './directory';
import { landFish, quote, soloMarket, soloTradeKey } from './markets';
import { memoryStore } from './soloStore';
import { fittedBrig, readShipyard, refitOrder, savedRefits, soloShipyard, type Refit } from './shipyard';

const venice = findTowns('Venice')[0]!;
const burano = findTowns('Burano')[0]!;
const sweeps = refitOrder('venice-sweeps-001', 0, 'sweeps');
const canvas = refitOrder('venice-canvas-001', 0, 'canvas');

describe('Mediterranean shipyards', () => {
  it('uses the same trade purse, preserves costs, and replays purchases without debiting twice', ({
    onTestFinished,
  }) => {
    // Merchant calls move solo stock with the clock (merchantSupply.ts): pin it and quote from the board.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 15, 12) });
    onTestFinished(() => void vi.useRealTimers());
    const store = memoryStore();
    expect(soloShipyard(store)).toEqual({ purse: 30000, cargoKg: 0, refits: [] });
    expect(store.getItem(soloTradeKey)).toBeNull();
    expect(soloShipyard(store, venice.id, sweeps)).toEqual({ purse: 24500, cargoKg: 0, refits: ['sweeps'] });
    const grain = { commodity: 'grain', epoch: 0, units: 5, commandId: 'buy-grain' };
    const quay = soloMarket(store, venice);
    const cost = quote(quay.lines!.grain!, quay.stock.grain!, 'buy', 5)!;
    soloMarket(store, venice, { ...grain, side: 'buy', maxTotal: cost });
    soloMarket(store, venice, { ...grain, units: 2, side: 'store' });
    landFish(store, 2);
    const before = soloMarket(store, venice);
    expect(savedRefits(store)).toEqual(['sweeps']);
    const both = soloShipyard(store, burano.id, canvas);
    expect(both).toEqual({ purse: 30000 - 5500 - 8500 - cost, cargoKg: 200, refits: ['sweeps', 'canvas'] });
    expect(soloShipyard(store, venice.id, sweeps)).toEqual(both);
    expect(soloMarket(store, venice)).toEqual({ ...before, purse: both.purse });
    expect(savedRefits(store)).toEqual(['sweeps', 'canvas']);
    expect(() => soloShipyard(store, burano.id, sweeps)).toThrow(/order number/);
    expect(() => soloShipyard(store, venice.id, { ...canvas, commandId: sweeps.commandId })).toThrow(/order number/);
    expect(() => soloShipyard(store, venice.id, { ...sweeps, commandId: 'another-sweeps-001' })).toThrow(/fitted/);
    expect(soloShipyard(store)).toEqual(both);
  });

  it('loads previous saves and leaves them intact on refusal or failed persistence', () => {
    const store = memoryStore();
    const original = JSON.stringify({ purse: 8499, hold: {}, markets: {}, extra: 'keep' });
    store.setItem(soloTradeKey, original);
    expect(savedRefits(store)).toEqual([]);
    expect(() => soloShipyard(store, undefined, sweeps)).toThrow(/Dock/);
    expect(() => soloShipyard(store, venice.id, canvas)).toThrow(/silver/);
    expect(() => soloShipyard(store, venice.id, { ...sweeps, total: 1 })).toThrow(/price/);
    expect(() =>
      soloShipyard(
        {
          ...store,
          setItem: () => {
            throw Error('Storage full');
          },
        },
        venice.id,
        sweeps,
      ),
    ).toThrow(/Storage full/);
    expect(store.getItem(soloTradeKey)).toBe(original);
    soloShipyard(store, venice.id, sweeps);
    expect(store.getItem(soloTradeKey)).toContain('"extra":"keep"');
  });

  it('rejects invalid boards and never overwrites a malformed save', () => {
    const store = memoryStore();
    const base = { purse: 30000, hold: {}, refits: ['sweeps'] };
    expect(readShipyard(base).refits).toEqual(['sweeps']);
    for (const bad of [
      { refits: undefined },
      { refits: ['sweeps', 'sweeps'] },
      { refits: ['fake'] },
      { purse: -1 },
      { hold: { grain: 0.5 } },
    ])
      expect(() => readShipyard({ ...base, ...bad })).toThrow();
    const badSave = '{"purse":"30000","hold":{},"markets":{}}';
    store.setItem(soloTradeKey, badSave);
    expect(savedRefits(store)).toEqual([]);
    expect(() => soloShipyard(store, venice.id, canvas)).toThrow();
    expect(store.getItem(soloTradeKey)).toBe(badSave);
  });

  it('changes the actual rowing target, acceleration and passage estimate without changing the stock hull', () => {
    const row = (refits: Refit[], ticks: number) => {
      const hull = fittedBrig(refits);
      let state: ShipMotionState = {
        pos: { x: 0, z: 0 },
        headingRad: 0,
        speedMs: 0,
        sails: 'furled',
        sailFill: 0,
        yawRateRadS: 0,
        grounded: false,
      };
      for (let i = 0; i < ticks; i++)
        state = stepShip(
          state,
          { sails: 'furled', rudder: 0, rowing: true },
          { hull, wind: { fromRad: 0, speedMs: 5 }, loadFraction: 0 },
          FIXED_STEP_SEC,
        );
      return state.speedMs;
    };
    expect(row(['sweeps'], 3000)).toBeCloseTo(1.44, 5);
    expect(row([], 3000)).toBeCloseTo(1.2, 5);
    expect(row(['canvas'], 180)).toBeGreaterThan(row([], 180));
    const ship = {
      pos: { x: 0, z: 0 },
      headingRad: 0,
      speed: 0,
      windFromRad: 1.5,
      windSpeedMs: 6,
      seaState: 'breeze' as const,
      loadFraction: 0,
    };
    const to = [{ x: 0, z: 2000 }];
    expect(arrivalTimes({ ...ship, refits: ['canvas'] }, to)[0]).toBeLessThan(arrivalTimes(ship, to)[0]!);
    expect(fittedBrig(['canvas']).accelTimeSec).toBeCloseTo(3.74);
    expect(HULLS['hero-merchant']!.accelTimeSec).toBe(4.4);
  });
});
