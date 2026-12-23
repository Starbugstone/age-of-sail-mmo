import { angleDelta, type RigState } from '@aos/contracts';
import { describe, expect, it } from 'vitest';
import { clothWeights, MastWhip, trimCloth, upperReef, vesselPhase } from './cloth';

const reach: RigState = {
  apparentWindRelRad: Math.PI / 2,
  apparentWindSpeedMs: 6,
  sails: 'full',
  sailFill: 1,
  speedMs: 0,
  lightsOn: false,
};
function sample(patch: Partial<RigState> = {}, t = 20, id = 'brig') {
  const rig = { ...reach, ...patch };
  const phase = vesselPhase(id);
  const trim = trimCloth(undefined, rig, t, phase);
  return clothWeights(trim, !!rig.reducedMotion, phase);
}

describe('wind in the rig', () => {
  it('spills pressure over simulation time when a sheet goes slack', () => {
    const loaded = trimCloth(undefined, reach, 1, 2);
    const slack = { ...reach, sailFill: 0 };
    const start = trimCloth(loaded, slack, 1, 2);
    expect(start.fill).toBe(1);
    const half = trimCloth(start, slack, 1.2, 2);
    expect(half.fill).toBeGreaterThan(0);
    expect(half.fill).toBeLessThan(1);
    expect(trimCloth(half, slack, 1.4, 2).fill).toBeCloseTo(trimCloth(start, slack, 1.4, 2).fill, 12);
    expect(trimCloth(half, slack, 0, 2).fill).toBe(0);
  });
  it('lets the fly hang in calm, lifts it in light air and streams it in strong wind', () => {
    const calm = sample({ apparentWindSpeedMs: 0 });
    expect(calm.FlagDroop).toBe(1);
    expect(Math.hypot(calm.FlagWave, calm.FlagReturn)).toBe(0);
    expect(sample({ apparentWindSpeedMs: 3 }).FlagDroop).toBeGreaterThan(0.5);
    expect(sample({ apparentWindSpeedMs: 18 }).FlagDroop).toBe(0);
  });

  it('eases a separate storm reef without passing through it when furling', () => {
    const full = trimCloth(undefined, reach, 0, 0);
    const furled = trimCloth(full, { ...reach, sails: 'furled' }, 1, 0);
    expect(furled.reef).toBe(0);
    const reef = trimCloth(furled, { ...reach, sails: 'reefed' }, 2, 0);
    expect(reef.reef).toBeGreaterThan(0);
    expect(reef.reef).toBeLessThan(1);
    expect(trimCloth(reef, reach, 2, 0).reef).toBe(reef.reef);
    expect(trimCloth(reef, reach, 20, 0).reef).toBeCloseTo(0);
  });

  it('takes in the light upper canvas before the courses and sets it after them', () => {
    let trim = trimCloth(undefined, reach, 0, 0);
    const orders = [
      ['furled', 6],
      ['full', 12],
    ] as const;
    for (const [sails, until] of orders)
      for (let t = trim.timeSec + 0.25; t <= until; t += 0.25) {
        trim = trimCloth(trim, { ...reach, sails }, t, 0);
        const upper = 1 - (1 - trim.gather) * (1 - upperReef(trim));
        expect(upper).toBeGreaterThanOrEqual(trim.gather);
        if (trim.gather > 0.1 && trim.gather < 0.6) expect(upper).toBeGreaterThan(trim.gather + 0.08);
      }
    expect(upperReef(trim)).toBeLessThan(0.05);
  });

  it('braces the fore yards round before the main and lets a filling sail snap past its load', () => {
    const port = { ...reach, apparentWindRelRad: -Math.PI / 2, sailFill: 0 };
    let trim = trimCloth(trimCloth(undefined, port, 0, 0), reach, 1, 0);
    expect(trim.foreBrace).toBeLessThan(trim.mainBrace);
    let peak = 0;
    for (let t = 1.1; t < 12; t += 0.1) {
      trim = trimCloth(trim, reach, t, 0);
      peak = Math.max(peak, trim.fill);
    }
    expect(peak).toBeGreaterThan(1.04);
    expect(peak).toBeLessThan(1.2);
    expect(trim.fill).toBeCloseTo(1, 2);
    expect(trim.foreBrace).toBeCloseTo(trim.mainBrace, 2);
  });

  it('bends the masts to leeward, leaves them behind a roll and holds them under reduced motion', () => {
    const settle = (still: boolean, roll: (t: number) => number) => {
      const whip = new MastWhip();
      let trim = trimCloth(undefined, { ...reach, apparentWindSpeedMs: 16 }, 0, 0);
      let most = 0;
      for (let t = 0; t < 12; t += 0.05) {
        trim = trimCloth(trim, { ...reach, apparentWindSpeedMs: 16 }, t, 0);
        whip.update(trim, roll(t), 0, still, 0);
        most = Math.max(most, Math.hypot(whip.starboard, whip.ahead));
      }
      return { most, starboard: whip.starboard };
    };
    const steady = settle(false, () => 0);
    expect(steady.starboard).toBeLessThan(0);
    expect(settle(false, (t) => 0.2 * Math.sin(t)).most).toBeGreaterThan(steady.most);
    expect(settle(false, (t) => 0.2 * Math.sin(t)).most).toBeLessThan(0.75);
    expect(settle(true, (t) => 0.2 * Math.sin(t)).most).toBe(0);
  });

  it('gives a taut flag quicker, smaller ripples', () => {
    const ripple = (speed: number) => {
      const rig = { ...reach, apparentWindSpeedMs: speed };
      const a = trimCloth(undefined, rig, 0, 0);
      const b = trimCloth(a, rig, 0.1, 0);
      const w = clothWeights(b, false, 0);
      return { advance: angleDelta(a.flagPhase, b.flagPhase), excursion: Math.hypot(w.FlagWave, w.FlagReturn) };
    };
    expect(ripple(18).advance).toBeGreaterThan(ripple(3).advance);
    expect(ripple(18).excursion).toBeLessThan(ripple(3).excursion);
  });

  it('hangs nearly flat in light air, fills through the assisted breeze and caps the load', () => {
    const belly = (speed: number) => sample({ apparentWindSpeedMs: speed, reducedMotion: true }).Pressure;
    expect(belly(0)).toBe(0);
    // 2 kn of apparent wind against 12 kn: the known "light air looks full" gap.
    expect(belly(1.03)).toBeLessThan(0.06);
    expect(belly(4)).toBeLessThan(0.25);
    expect(belly(6.2)).toBeGreaterThan(0.45);
    expect(belly(6.2)).toBeLessThan(0.55);
    expect(belly(10.8)).toBeGreaterThan(0.85);
    expect(belly(6.2)).toBeGreaterThan(12 * belly(1.03));
    // Still about quadratic at the bottom of the range.
    expect(belly(2) / belly(1)).toBeGreaterThan(3.5);
    expect(belly(18)).toBe(1);
    expect(belly(40)).toBe(1);
  });

  it('ripples while drawing, flogs harder in irons and quiets a furled sail', () => {
    const ripple = (patch: Partial<RigState>) => {
      const w = sample(patch);
      return Math.hypot(w.LuffSin, w.LuffCos);
    };
    const gale = { apparentWindSpeedMs: 18 };
    expect(ripple(gale)).toBeGreaterThan(0);
    expect(ripple({ ...gale, sailFill: 0 })).toBeGreaterThan(3 * ripple(gale));
    expect(ripple({ ...gale, apparentWindRelRad: 0 })).toBeGreaterThan(ripple({ apparentWindRelRad: 0 }));
    expect(ripple({ ...gale, sails: 'furled' })).toBe(0);
    expect(sample({ sails: 'furled' }).Pressure).toBe(0);
  });

  it('eases the plan and braces by the short arc across the stern', () => {
    const full = trimCloth(undefined, { ...reach, apparentWindRelRad: 3.1 }, 1500, 1);
    const rig = { ...reach, sails: 'furled' as const, apparentWindRelRad: -3.1 };
    const started = trimCloth(full, rig, 1500.2, 1);
    expect(started.gather).toBeGreaterThan(0);
    expect(started.gather).toBeLessThan(0.5);
    expect(started.windRad).toBeGreaterThan(full.windRad);
    expect(started.windRad).toBeLessThan(Math.PI);
    const done = trimCloth(started, rig, 1510, 1);
    expect(done.gather).toBeCloseTo(1);
    const reef = trimCloth(done, { ...reach, sails: 'reefed' }, 1510.3, 1);
    expect(reef.gather).toBeLessThan(1);
    expect(reef.gather).toBeGreaterThan(0.5);
    expect(trimCloth(reef, reach, 1520, 1).gather).toBeCloseTo(0);
  });

  it('spills wind at the bow and fills fore-and-aft canvas on the opposite tack', () => {
    const starboard = sample();
    const port = sample({ apparentWindRelRad: -Math.PI / 2 });
    expect(sample({ apparentWindRelRad: 0 }).Pressure).toBe(0);
    // Backwind is baked at twice the pressure depth, in the opposite direction.
    expect(starboard.Pressure - 2 * starboard.Backwind).toBeCloseTo(-port.Pressure);
    expect(port.Backwind).toBe(0);
  });

  it('preserves the static wind and sail shapes under reduced motion', () => {
    const rig = { sails: 'reefed' as const, apparentWindSpeedMs: 4, sailFill: 0.6, reducedMotion: true };
    const w = sample(rig, 12);
    const later = sample(rig, 27);
    for (const name of Object.keys(w) as (keyof typeof w)[]) expect(later[name]).toBeCloseTo(w[name], 12);
    expect(w.Gather).toBe(0.5);
    expect(w.FlagDroop).toBeGreaterThan(0);
    expect(w.Pressure).toBeGreaterThan(0);
    for (const n of [w.LuffSin, w.LuffCos, w.FlagWave, w.FlagReturn]) expect(Math.abs(n)).toBe(0);
  });

  it('keeps phase continuous during wind changes and freezes the simulation clock', () => {
    const a = trimCloth(undefined, reach, 15000, 2);
    const gust = { ...reach, apparentWindSpeedMs: 20 };
    expect(trimCloth(a, gust, a.timeSec, 2)).toEqual(a);
    const b = trimCloth(a, gust, a.timeSec + 0.01, 2);
    expect(Math.abs(angleDelta(a.flagPhase, b.flagPhase))).toBeLessThan(0.13);
  });

  it('offsets sister ships deterministically', () => {
    const a = sample({}, 9, 'lateen-coaster-1');
    const b = sample({}, 9, 'lateen-coaster-2');
    expect(a.FlagWave).not.toBeCloseTo(b.FlagWave);
    expect(a.LuffCos).not.toBeCloseTo(b.LuffCos);
    expect(sample({}, 9, 'lateen-coaster-1')).toEqual(a);
  });
});
