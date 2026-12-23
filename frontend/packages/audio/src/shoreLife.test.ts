import { expect, it } from 'vitest';
import { layerLevels, type SoundConditions } from './levels';
import { breathGain, clapOf, createBreathGate, daylight, insectSong } from './shoreLife';

const base: SoundConditions = {
  apparentWindMs: 8,
  speedMs: 3,
  seaState: 'breeze',
  sailFill: 1,
  shoreProximity: 0,
  closeness: 0.5,
};

it('gives the day to the town and the night to its dogs', () => {
  const off = { ...base, townDistanceM: 300, townBearing: 0.5 };
  const noon = layerLevels({ ...off, hour: 12 }),
    midnight = layerLevels({ ...off, hour: 0 });
  expect(noon.market).toBeGreaterThan(3 * midnight.market);
  expect(noon.bellRate).toBeGreaterThan(0);
  expect(noon.dogRate).toBe(0);
  expect(midnight.bellRate).toBe(0);
  expect(midnight.dogRate).toBeGreaterThan(0);
  expect(midnight.townPan).toBeGreaterThan(0);
  const sea = layerLevels({ ...base, townDistanceM: 5000, hour: 0 });
  expect([sea.market, sea.bellRate, sea.dogRate]).toEqual([0, 0, 0]);
});

it('swells and brightens the town as the ship comes in, without a step', () => {
  let last = layerLevels({ ...base, townDistanceM: 1700 });
  expect(last.market).toBe(0);
  for (let d = 1650; d >= 100; d -= 50) {
    const next = layerLevels({ ...base, townDistanceM: d });
    expect(next.market).toBeGreaterThanOrEqual(last.market);
    expect(next.marketBrightHz).toBeGreaterThanOrEqual(last.marketBrightHz);
    expect(next.market - last.market).toBeLessThan(0.03);
    last = next;
  }
});

it('keeps crickets for warm nights on the coast', () => {
  const july = { ...base, shoreProximity: 0.8, hour: 23, month: 6 };
  expect(layerLevels(july).insects).toBeGreaterThan(0.1);
  expect(layerLevels({ ...july, month: 11 }).insects).toBe(0);
  expect(layerLevels({ ...july, hour: 13 }).insects).toBe(0);
  expect(layerLevels({ ...july, shoreProximity: 0 }).insects).toBe(0);
  expect(insectSong()).toBe(0);
  expect(daylight()).toBe(1);
});

it('sings in the rigging on the wind, hushes before it, and shakes the luff when pinched', () => {
  const at = (deg: number) => layerLevels({ ...base, apparentWindRelRad: (deg * Math.PI) / 180 });
  expect(at(50).wind).toBeGreaterThan(at(170).wind);
  expect(at(50).windBrightHz).toBeGreaterThan(at(170).windBrightHz);
  expect(at(25).canvasFlapRate).toBeGreaterThan(at(50).canvasFlapRate);
  expect(at(90).wind).toBeCloseTo(layerLevels(base).wind, 10);
});

it('works the timbers with the roll, on the low side', () => {
  const still = layerLevels({ ...base, rollRateRadS: 0, rollRad: 0 }),
    rolling = layerLevels({ ...base, rollRateRadS: 0.15, rollRad: 0.2 });
  expect(rolling.creakRate).toBeGreaterThan(3 * still.creakRate);
  expect(rolling.creakPan).toBeGreaterThan(0);
  expect(layerLevels({ ...base, rain: 1 }).rain).toBeGreaterThan(layerLevels({ ...base, rain: 0.2 }).rain);
});

it('leaves the thunder to the flashes once they are drawn', () => {
  const storm = { ...base, seaState: 'storm' } as const;
  expect(layerLevels(storm).thunderRate).toBeGreaterThan(0);
  expect(layerLevels({ ...storm, drawnLightning: true }).thunderRate).toBe(0);
  const near = clapOf(1000),
    far = clapOf(8000);
  expect(near.delaySec).toBeCloseTo(2.9, 1);
  expect(far.delaySec).toBeCloseTo(23.3, 1);
  expect(far.gain).toBeLessThan(near.gain);
  expect(far.cutoffHz).toBeLessThan(near.cutoffHz);
});

it('hears each breath once and none out of range', () => {
  expect(breathGain('whale', 2000)).toBe(0);
  expect(breathGain('whale', 100)).toBeGreaterThan(breathGain('whale', 700));
  expect(breathGain('dolphin', 150)).toBe(0);
  const gate = createBreathGate();
  expect(gate.offer(3, 50, 10)).toBe(true);
  expect(gate.offer(3, 50, 10.2)).toBe(false);
  expect(gate.offer(4, 50, 10.2)).toBe(false);
  expect(gate.offer(4, 50, 10.4)).toBe(true);
  expect(gate.offer(5, Infinity, 20)).toBe(false);
  expect(gate.offer(4, 50, 1)).toBe(true);
});
