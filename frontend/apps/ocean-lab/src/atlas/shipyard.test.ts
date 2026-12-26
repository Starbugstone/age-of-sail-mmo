import { describe, expect, it, vi } from 'vitest';
import type { ShipMotionState } from '@aos/contracts';
import { FIXED_STEP_SEC, HULLS, stepShip, passageTarget } from '@aos/sailing-model';
import { armamentKg, gunCrew, availableKg } from './armament';
import { transferLimit } from './inventory';
import { arrivalTimes } from './arrival';
import { findTowns } from './directory';
import { landFish, quote, lotLimits, goodsById, soloMarket, soloTradeKey } from './markets';
import { memoryStore } from './soloStore';
import { fittedBrig, readShipyard, refitOrder, savedRefits, soloShipyard, type Refit } from './shipyard';

const venice = findTowns('Venice')[0]!;
const burano = findTowns('Burano')[0]!;
const sweeps = refitOrder('venice-sweeps-001', 0, 'sweeps');
const canvas = refitOrder('venice-canvas-001', 0, 'canvas');

describe('Mediterranean shipyards', () => {
  it('mounts guns once per side and applies matching displacement to a full battery', () => {
    const store = memoryStore();
    const fit = (id: Refit) => soloShipyard(store, venice.id, refitOrder('gun-fitting-' + id, 0, id));
    expect(fit('gun-4-1').purse).toBe(23600);
    expect(fit('gun-4-1').purse).toBe(23600);
    expect(() => fit('gun-6-1')).toThrow(/station/);
    fit('gun-6-2');
    expect(() => fit('gun-6-3')).toThrow(/gunners/);
    const battery = fit('gun-4-3');
    expect(battery.purse).toBe(7600);
    expect(savedRefits(store)).toEqual(['gun-4-1', 'gun-6-2', 'gun-4-3']);
    expect(armamentKg(battery.refits)).toBe(5040);
    expect(gunCrew(battery.refits)).toBe(20);
    expect(availableKg(soloMarket(store, venice))).toBe(114960);
    expect(() => fit('gun-4-4')).toThrow(/station/);
    const hull = fittedBrig(battery.refits);
    const conditions = {
      hull,
      wind: { fromRad: Math.PI / 2, speedMs: 10 },
      loadFraction: armamentKg(battery.refits) / hull.cargoCapacityKg,
    };
    expect(passageTarget(conditions, 'full', 0.65)).toBeCloseTo(6.356480849, 8);
    expect(passageTarget(conditions, 'full', 0.65)).toBeLessThan(
      passageTarget({ ...conditions, loadFraction: 0 }, 'full', 0.65),
    );
  });

  it('reserves the same gun weight for orders, storage transfers and fresh catches', () => {
    const store = memoryStore();
    store.setItem(
      soloTradeKey,
      JSON.stringify({ purse: 30000, hold: { grain: 2371 }, entrepot: { grain: 5 }, markets: {} }),
    );
    const fit = (id: Refit) => soloShipyard(store, venice.id, refitOrder('gun-fitting-' + id, 0, id));
    expect(() => fit('gun-6-1')).toThrow(/Unload/);
    expect(fit('gun-4-1').cargoKg).toBe(118550);
    const board = soloMarket(store, venice);
    const grain = goodsById.get('grain')!;
    expect(transferLimit(board, 'entrepot', grain)).toBe(0);
    expect(lotLimits(board, board.lines!.grain!, grain)).toMatchObject({ buy: 0, withdraw: 0 });
    const before = store.getItem(soloTradeKey);
    expect(() => landFish(store, 1)).toThrow(/space/);
    expect(() =>
      soloMarket(store, venice, {
        side: 'withdraw',
        commodity: 'grain',
        units: 1,
        commandId: 'withdraw-grain-001',
        epoch: 0,
      }),
    ).toThrow(/cargo/);
    expect(store.getItem(soloTradeKey)).toBe(before);
  });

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

  it('keeps the guns of a ship whose hold is too full, as when a damaged save lost its carpenter', () => {
    const store = memoryStore();
    const shipyard = [{ item: 'gun-4-1', commandId: 'fitted-before-01', port: venice.id, total: 1 }];
    store.setItem(soloTradeKey, JSON.stringify({ purse: 5, hold: { grain: 9999 }, markets: {}, shipyard }));
    expect(() => soloShipyard(store)).toThrow(/cargo/);
    expect(savedRefits(store)).toEqual(['gun-4-1']);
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
