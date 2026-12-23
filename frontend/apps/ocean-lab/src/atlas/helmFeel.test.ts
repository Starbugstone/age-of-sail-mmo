import { describe, expect, it } from 'vitest';
import type { SailPlan } from '@aos/contracts';
import { gustAt, HelmFeel } from './helmFeel';

const rates = [30, 60, 120];
const calm = { rudder: 0, speedMs: 4, sails: 'reefed' as SailPlan, windSpeedMs: 0 };
function sail(hz: number, seconds: number, ship: typeof calm, feel = new HelmFeel(), from = 0) {
  let peakPitch = 0;
  if (!from) feel.step(1 / hz, 0, calm, false);
  for (let i = 1; i <= Math.round(seconds * hz); i++) {
    feel.step(1 / hz, from + i / hz, ship, false);
    peakPitch = Math.max(peakPitch, Math.abs(feel.pitchRad));
  }
  return { feel, peakPitch };
}

describe('the feel of the helm', () => {
  it.each(rates)('leans into a turn on the frame of the order at %i Hz, then lets go', (hz) => {
    const { feel } = sail(hz, 1 / hz, { ...calm, rudder: 1 });
    expect(feel.rollRad).toBeGreaterThan(0.025);
    sail(hz, 6, { ...calm, rudder: 1 }, feel, 1);
    expect(feel.rollRad).toBeLessThan(0.001);
  });

  it('leans less with little way on, and not at all when stopped', () => {
    expect(sail(60, 0.1, { ...calm, rudder: 1, speedMs: 1 }).feel.rollRad).toBeLessThan(0.01);
    expect(sail(60, 0.1, { ...calm, rudder: 1, speedMs: 0 }).feel.rollRad).toBe(0);
  });

  it('rocks once when sail is set, alike at every frame rate, and comes to rest', () => {
    const peaks = rates.map((hz) => sail(hz, 2.5, { ...calm, sails: 'full', windSpeedMs: 7 }).peakPitch);
    expect(peaks[1]).toBeGreaterThan(0.004);
    expect(peaks[1]).toBeLessThan(0.02);
    for (const peak of peaks) expect(peak).toBeCloseTo(peaks[1]!, 3);
    const early = rates.map((hz) => sail(hz, 1.5, { ...calm, sails: 'full', windSpeedMs: 7 }).feel.pitchRad);
    for (const pitch of early) expect(pitch).toBeCloseTo(early[1]!, 6);
    expect(Math.abs(sail(60, 9, { ...calm, sails: 'full' }).feel.pitchRad)).toBeLessThan(1e-4);
  });

  it('lets the ship draw ahead as she gathers way, within bounds', () => {
    const { feel } = sail(60, 1, { ...calm, speedMs: 6 });
    expect(feel.surgeM).toBeGreaterThan(2);
    expect(sail(60, 1, { ...calm, speedMs: 40 }).feel.surgeM).toBe(7);
    sail(60, 20, { ...calm, speedMs: 6 }, feel, 1);
    expect(feel.surgeM).toBeCloseTo(0, 1);
  });

  it('is still under reduced motion', () => {
    const feel = new HelmFeel();
    for (let i = 0; i < 600; i++)
      feel.step(1 / 60, i / 60, { rudder: 1, speedMs: 5, sails: i > 60 ? 'full' : 'furled', windSpeedMs: 12 }, true);
    expect([feel.rollRad, feel.pitchRad, feel.surgeM, feel.gust]).toEqual([0, 0, 0, 0]);
  });
});

it('gusts come and go smoothly, a few a minute, and only with wind', () => {
  let gusts = 0,
    last = 0,
    lightest = Infinity,
    strongest = 0,
    jump = 0;
  for (let t = 0; t < 600; t += 1 / 30) {
    const g = gustAt(t);
    lightest = Math.min(lightest, g);
    strongest = Math.max(strongest, g);
    jump = Math.max(jump, Math.abs(g - last));
    if (last < 0.4 && g >= 0.4) gusts++;
    last = g;
  }
  expect(lightest).toBeGreaterThanOrEqual(0);
  expect(strongest).toBeLessThanOrEqual(1);
  expect(jump).toBeLessThan(0.05);
  expect(gusts).toBeGreaterThan(25);
  expect(gusts).toBeLessThan(40);
  const feel = new HelmFeel();
  for (let t = 0; t < 60; t += 1 / 60) {
    feel.step(1 / 60, t, { ...calm, windSpeedMs: 1 }, false);
    expect(feel.gust).toBe(0);
  }
});
