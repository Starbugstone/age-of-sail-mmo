import { describe, expect, it } from 'vitest';
import { emptyLayerLevels, layerLevels, writeLayerLevels, type LayerLevels, type SoundConditions } from './levels';

const base: SoundConditions = {
  apparentWindMs: 6,
  speedMs: 3,
  seaState: 'breeze',
  sailFill: 1,
  shoreProximity: 0,
  closeness: 0.5,
};

const GAINS: (keyof LayerLevels)[] = [
  'wind',
  'sea',
  'bowWash',
  'surf',
  'canvas',
  'seaCalm',
  'seaRough',
  'windLight',
  'windStrong',
  'creakGain',
  'canvasFlapGain',
  'gullGain',
  'thunderGain',
  'boil',
  'fishSplashGain',
];
const RATES: (keyof LayerLevels)[] = ['creakRate', 'heavyCreakRate', 'canvasFlapRate', 'gullRate', 'thunderRate'];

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
    const l = layerLevels({ ...base, speedMs: 0, bowImpact: 1 });
    expect(l.bowWash).toBe(0);
    expect(l.surf).toBe(0);
    expect(layerLevels({ ...base, shoreProximity: 1 }).surf).toBeGreaterThan(0.5);
  });

  it('lifts only the bow wash on entry and keeps the same close and distant balance', () => {
    for (const closeness of [0, 1]) {
      const sailing = { ...base, closeness };
      const flat = layerLevels(sailing);
      const half = layerLevels({ ...sailing, bowImpact: 0.5 });
      const full = layerLevels({ ...sailing, bowImpact: 1 });
      expect(half.bowWash).toBeCloseTo(flat.bowWash * 1.09, 10);
      expect(full.bowWash).toBeCloseTo(flat.bowWash * 1.18, 10);
      expect(full).toEqual({ ...flat, bowWash: full.bowWash });
      expect(layerLevels({ ...sailing, bowImpact: 5 })).toEqual(full);
    }
  });

  it('returns to steady wash without carrying a crest into the next HUD update', () => {
    const out = emptyLayerLevels();
    const flat = layerLevels(base);
    for (const bowImpact of [0, -1, NaN, Infinity]) {
      writeLayerLevels({ ...base, bowImpact: 1 }, out);
      expect(writeLayerLevels({ ...base, bowImpact }, out)).toEqual(flat);
    }
    expect(layerLevels({ ...base, reducedMotion: true, bowImpact: 1 })).toEqual(flat);
  });

  it('keeps every gain within 0..1 and every rate finite and non-negative', () => {
    const extremes: SoundConditions[] = [
      {
        ...base,
        apparentWindMs: 80,
        speedMs: 40,
        bowImpact: 2,
        seaState: 'storm',
        shoreProximity: 5,
        closeness: 3,
        stormIntensity: 9,
        boilDistanceM: -50,
        boilStrength: 4,
        gullCount: 900,
        gullDistanceM: -3,
        gullBearing: 40,
      },
      { ...base, apparentWindMs: -5, speedMs: -3, seaState: 'calm', sailFill: -1, shoreProximity: -1, closeness: -1 },
    ];
    for (const c of extremes) {
      const l = layerLevels(c);
      for (const k of GAINS) {
        expect(l[k], k).toBeGreaterThanOrEqual(0);
        expect(l[k], k).toBeLessThanOrEqual(1);
      }
      for (const k of RATES) {
        expect(Number.isFinite(l[k]), k).toBe(true);
        expect(l[k], k).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('recorded layer cross-fades', () => {
  it('splits the sea between calm and rough recordings with equal power', () => {
    for (const seaState of ['calm', 'breeze', 'rough', 'storm'] as const) {
      const l = layerLevels({ ...base, seaState });
      expect(l.seaCalm ** 2 + l.seaRough ** 2).toBeCloseTo(l.sea ** 2, 10);
    }
    const calm = layerLevels({ ...base, seaState: 'calm' });
    const storm = layerLevels({ ...base, seaState: 'storm' });
    expect(calm.seaRough).toBe(0);
    expect(storm.seaCalm).toBeCloseTo(0, 10);
    expect(layerLevels({ ...base, seaState: 'rough' }).seaRough).toBeGreaterThan(
      layerLevels({ ...base, seaState: 'breeze' }).seaRough,
    );
  });

  it('moves from the light to the strong wind recording as the apparent wind rises', () => {
    const light = layerLevels({ ...base, apparentWindMs: 3 });
    const strong = layerLevels({ ...base, apparentWindMs: 20 });
    expect(light.windStrong).toBe(0);
    expect(light.windLight).toBeCloseTo(light.wind, 10);
    expect(strong.windLight).toBeCloseTo(0, 10);
    expect(strong.windStrong).toBeCloseTo(strong.wind, 10);
    const mid = layerLevels({ ...base, apparentWindMs: 11 });
    expect(mid.windLight ** 2 + mid.windStrong ** 2).toBeCloseTo(mid.wind ** 2, 10);
    expect(mid.windLight).toBeGreaterThan(0);
    expect(mid.windStrong).toBeGreaterThan(0);
    expect(strong.windBrightHz).toBeGreaterThan(light.windBrightHz);
  });
});

describe('one-shot rates', () => {
  it('only calls gulls near the shore, more often closer in', () => {
    expect(layerLevels({ ...base, shoreProximity: 0 }).gullRate).toBe(0);
    const near = layerLevels({ ...base, shoreProximity: 0.4 });
    const surfLine = layerLevels({ ...base, shoreProximity: 1 });
    expect(near.gullRate).toBeGreaterThan(0);
    expect(surfLine.gullRate).toBeGreaterThan(near.gullRate);
    expect(surfLine.gullGain).toBeGreaterThan(near.gullGain);
    // Sparse: well under one call a second even at the surf line.
    expect(surfLine.gullRate).toBeLessThan(0.5);
  });

  it('keeps gulls quieter in a storm', () => {
    const fair = layerLevels({ ...base, shoreProximity: 1 });
    const storm = layerLevels({ ...base, shoreProximity: 1, seaState: 'storm' });
    expect(storm.gullRate).toBeLessThan(fair.gullRate);
  });

  it('thunders only in a storm, or when a storm intensity is given', () => {
    for (const seaState of ['calm', 'breeze', 'rough'] as const) {
      expect(layerLevels({ ...base, seaState }).thunderRate).toBe(0);
    }
    const storm = layerLevels({ ...base, seaState: 'storm' });
    expect(storm.thunderRate).toBeGreaterThan(0);
    // Rare enough not to become a pattern: about two a minute at most.
    expect(storm.thunderRate).toBeLessThan(1 / 20);
    expect(layerLevels({ ...base, seaState: 'storm', stormIntensity: 0 }).thunderRate).toBe(0);
    expect(layerLevels({ ...base, seaState: 'rough', stormIntensity: 0.5 }).thunderRate).toBeGreaterThan(0);
  });

  it('adds heavy hull groans only in rough water', () => {
    expect(layerLevels({ ...base, seaState: 'calm' }).heavyCreakRate).toBe(0);
    expect(layerLevels({ ...base, seaState: 'breeze' }).heavyCreakRate).toBe(0);
    expect(layerLevels({ ...base, seaState: 'storm' }).heavyCreakRate).toBeGreaterThan(
      layerLevels({ ...base, seaState: 'rough' }).heavyCreakRate,
    );
  });

  it('flaps canvas only with sails set in a wind', () => {
    expect(layerLevels({ ...base, sailFill: 0 }).canvasFlapRate).toBe(0);
    expect(layerLevels({ ...base, apparentWindMs: 0 }).canvasFlapRate).toBe(0);
    expect(layerLevels({ ...base, apparentWindMs: 15 }).canvasFlapRate).toBeGreaterThan(
      layerLevels({ ...base, apparentWindMs: 5 }).canvasFlapRate,
    );
  });
});

describe("the ship's own gulls", () => {
  const followed = { ...base, gullCount: 6, gullDistanceM: 45, gullBearing: -0.6 };
  /** Mean seconds between calls: the Poisson wait plus the engine's gap (2 s and half a 1.5 s call). */
  const everySec = (rate: number): number => 1 / rate + 2.75;

  it('call in open water while a company is drawn near the camera, every few seconds', () => {
    const l = layerLevels(followed);
    expect(l.gullRate).toBeGreaterThan(0);
    expect(everySec(l.gullRate)).toBeGreaterThan(4);
    expect(everySec(l.gullRate)).toBeLessThan(10);
    // Half the company (reduced motion) still calls within the same band; a single bird more rarely.
    expect(everySec(layerLevels({ ...followed, gullCount: 3 }).gullRate)).toBeLessThan(10);
    expect(layerLevels({ ...followed, gullCount: 1 }).gullRate).toBeLessThan(l.gullRate / 2);
    expect(layerLevels({ ...followed, gullCount: 40 }).gullRate).toBe(l.gullRate);
  });

  it('are silent when none is drawn, whatever range or bearing is left over', () => {
    for (const c of [
      base,
      { ...base, gullCount: 0, gullDistanceM: 20, gullBearing: 1 },
      { ...base, gullDistanceM: 20 },
      { ...followed, gullDistanceM: Infinity },
      { ...followed, gullDistanceM: 400 },
      { ...followed, gullDistanceM: NaN },
    ]) {
      const l = layerLevels(c);
      expect(l.gullRate).toBe(0);
      expect(l.gullPan).toBe(0);
    }
  });

  it('call less often and fainter from farther off', () => {
    const close = layerLevels(followed);
    const off = layerLevels({ ...followed, gullDistanceM: 250 });
    expect(off.gullRate).toBeGreaterThan(0);
    expect(off.gullRate).toBeLessThan(close.gullRate);
    expect(off.gullGain).toBeLessThan(close.gullGain);
    expect(layerLevels({ ...followed, gullDistanceM: 5 }).gullGain).toBe(close.gullGain);
  });

  it('are kept down by a storm', () => {
    const storm = layerLevels({ ...followed, seaState: 'storm' });
    expect(storm.gullRate).toBeLessThan(0.25 * layerLevels(followed).gullRate);
    expect(layerLevels({ ...followed, stormIntensity: 0.5 }).gullRate).toBeLessThan(layerLevels(followed).gullRate);
  });

  it('are placed towards the nearest bird; shore and boil calls stay anywhere', () => {
    const left = layerLevels(followed);
    expect(left.gullPan).toBeLessThan(-0.4);
    expect(left.gullPanSpread).toBeLessThan(0.3);
    expect(layerLevels({ ...followed, gullBearing: 0.6 }).gullPan).toBe(-left.gullPan);
    expect(Math.abs(layerLevels({ ...followed, gullBearing: -9 }).gullPan)).toBeLessThanOrEqual(0.85);
    const shore = layerLevels({ ...base, shoreProximity: 0.6 });
    expect(shore.gullPan).toBe(0);
    expect(shore.gullPanSpread).toBe(0.85);
    // Both at once: between the two.
    const both = layerLevels({ ...followed, shoreProximity: 0.6 });
    expect(both.gullPan).toBeLessThan(0);
    expect(both.gullPan).toBeGreaterThan(left.gullPan);
    expect(both.gullRate).toBeCloseTo(shore.gullRate + left.gullRate, 12);
  });

  it('leave the shore and boil calls as they were with no company', () => {
    // The mix before the company was heard: 0.3 * shore^1.5 from the coast, 0.45 per boil bird.
    for (const shore of [0, 0.04, 0.2, 0.4, 1]) {
      const l = layerLevels({ ...base, shoreProximity: shore });
      expect(l.gullRate).toBe(shore < 0.05 ? 0 : 0.3 * shore ** 1.5);
      expect(l.gullGain).toBe(0.25 + 0.5 * shore);
    }
    const boil = layerLevels({ ...base, boilDistanceM: 30, boilStrength: 1 });
    expect(boil.gullRate).toBe(0.45);
    expect(boil.gullGain).toBe(0.75);
    expect(layerLevels({ ...base, shoreProximity: 1, seaState: 'storm' }).gullRate).toBeCloseTo(0.06, 12);
  });
});

describe('tuna boil', () => {
  const near = { ...base, boilDistanceM: 30, boilStrength: 1 };

  it('is silent with no boil drawn', () => {
    for (const c of [base, { ...base, boilDistanceM: 30 }, { ...base, boilDistanceM: 30, boilStrength: 0 }]) {
      const l = layerLevels(c);
      expect(l.boil).toBe(0);
      expect(l.fishSplashGain).toBe(0);
      expect(l.gullRate).toBe(0);
    }
    expect(layerLevels({ ...base, boilStrength: 1 }).boil).toBe(0);
    expect(layerLevels({ ...base, boilStrength: 1, boilDistanceM: Infinity }).boil).toBe(0);
  });

  it('is heard from about 700 m and rises as the ship comes up on it', () => {
    expect(layerLevels({ ...near, boilDistanceM: 800 }).boil).toBe(0);
    expect(layerLevels({ ...near, boilDistanceM: 800 }).fishSplashGain).toBe(0);
    let last = layerLevels({ ...near, boilDistanceM: 700 });
    expect(last.boil).toBeGreaterThan(0);
    for (const d of [600, 450, 300, 150, 60, 30]) {
      const l = layerLevels({ ...near, boilDistanceM: d });
      expect(l.boil, `${d} m`).toBeGreaterThan(last.boil);
      expect(l.fishSplashGain, `${d} m`).toBeGreaterThan(last.fishSplashGain);
      last = l;
    }
    expect(last.boil).toBeGreaterThan(0.5);
    expect(last.fishSplashGain).toBe(1);
    // Alongside is no louder than close by.
    expect(layerLevels({ ...near, boilDistanceM: 0 }).boil).toBe(last.boil);
  });

  it('follows the strength of the boil as it gathers and breaks up', () => {
    const full = layerLevels(near);
    const half = layerLevels({ ...near, boilStrength: 0.5 });
    const faint = layerLevels({ ...near, boilStrength: 0.1 });
    expect(half.boil).toBeCloseTo(0.5 * full.boil, 10);
    expect(faint.boil).toBeCloseTo(0.1 * full.boil, 10);
    expect(faint.fishSplashGain).toBeLessThan(half.fishSplashGain);
    expect(half.fishSplashGain).toBeLessThan(full.fishSplashGain);
  });

  it('brings the gulls: more calls nearer the boil, none from it in open water without one', () => {
    const far = layerLevels({ ...near, boilDistanceM: 500 });
    const close = layerLevels(near);
    expect(far.gullRate).toBeGreaterThan(0);
    expect(close.gullRate).toBeGreaterThan(far.gullRate);
    expect(close.gullGain).toBeGreaterThan(far.gullGain);
    // Added to the shore's gulls, and still sparse.
    const shore = layerLevels({ ...base, shoreProximity: 0.6 });
    expect(layerLevels({ ...near, shoreProximity: 0.6 }).gullRate).toBeGreaterThan(shore.gullRate);
    expect(close.gullRate).toBeLessThan(0.5);
    expect(layerLevels({ ...near, seaState: 'storm' }).gullRate).toBeLessThan(close.gullRate);
  });

  it('under reduced motion keeps a quieter churn and plays no splashes', () => {
    const still = layerLevels({ ...near, reducedMotion: true });
    expect(still.fishSplashGain).toBe(0);
    expect(still.boil).toBeGreaterThan(0);
    expect(still.boil).toBeLessThan(layerLevels(near).boil);
  });

  it('leaves the rest of the mix alone', () => {
    const without = layerLevels(base),
      withBoil = layerLevels({ ...near, boilDistanceM: 300 });
    for (const k of ['wind', 'sea', 'bowWash', 'surf', 'canvas', 'creakRate', 'thunderRate'] as const)
      expect(withBoil[k], k).toBe(without[k]);
  });
});

describe('writeLayerLevels', () => {
  it('writes into the given object and matches layerLevels', () => {
    const out = emptyLayerLevels();
    const c = { ...base, seaState: 'rough' as const, shoreProximity: 0.7 };
    expect(writeLayerLevels(c, out)).toBe(out);
    expect(out).toEqual(layerLevels(c));
  });
});

it('crossfades from a sailing mix to the quay, the stalls and back without stale cues', () => {
  const out = emptyLayerLevels();
  const town = { waterfront: 1, voices: 0.1, yard: 1 };
  writeLayerLevels({ ...base, boilStrength: 1, boilDistanceM: 0 }, out);
  const quay = { ...writeLayerLevels({ ...base, town, bowImpact: 1 }, out) };
  expect(quay.boil + quay.bowWash + quay.canvasFlapRate).toBe(0);
  writeLayerLevels({ ...base, town: { waterfront: 0, voices: 1, yard: 0 } }, out);
  expect(out.market).toBeGreaterThan(quay.market);
  expect(out.sea).toBeLessThan(quay.sea);
  expect(out.gullRate + out.creakRate).toBe(0);
  expect(writeLayerLevels(base, out)).toEqual(layerLevels(base));
  expect(out.market).toBe(0);
});
