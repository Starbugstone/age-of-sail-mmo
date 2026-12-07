import { describe, expect, it } from 'vitest';
import { layerLevels, type SoundConditions } from './levels';

const base: SoundConditions = {
  apparentWindMs: 6,
  speedMs: 3,
  seaState: 'breeze',
  sailFill: 1,
  shoreProximity: 0,
  closeness: 0.5,
};

describe('sound layer levels', () => {
  it('grows wind, sea and creaks with the weather', () => {
    const calm = layerLevels({ ...base, apparentWindMs: 2, seaState: 'calm' });
    const storm = layerLevels({ ...base, apparentWindMs: 22, seaState: 'storm' });
    expect(storm.wind).toBeGreaterThan(calm.wind);
    expect(storm.windPitchHz).toBeGreaterThan(calm.windPitchHz);
    expect(storm.sea).toBeGreaterThan(calm.sea);
    expect(storm.creakRate).toBeGreaterThan(calm.creakRate);
  });

  it('silences the bow wash when stopped and the surf in open water', () => {
    const l = layerLevels({ ...base, speedMs: 0 });
    expect(l.bowWash).toBe(0);
    expect(l.surf).toBe(0);
    expect(layerLevels({ ...base, shoreProximity: 1 }).surf).toBeGreaterThan(0.5);
  });

  it('keeps every gain within 0..1', () => {
    const extreme = layerLevels({
      ...base,
      apparentWindMs: 80,
      speedMs: 40,
      seaState: 'storm',
      shoreProximity: 5,
      closeness: 3,
    });
    for (const v of [extreme.wind, extreme.sea, extreme.bowWash, extreme.surf, extreme.canvas]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});
