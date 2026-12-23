import { describe, expect, it } from 'vitest';
import type { CrisisPage, Stage } from './crisisRules';
import { crisisLine, crisisRibbon, crisisText, stageName, timeLeft, yourPart } from './crisisWords';

const page = (stage: Stage, more: Partial<CrisisPage> = {}): CrisisPage => ({
  v: 'x',
  id: 1,
  kind: 'fever',
  port: 'gn-2972328',
  stage,
  untilMs: 5 * 3_600_000,
  goal: 180,
  got: 72,
  fleets: 3,
  yours: 4,
  ...more,
});
const stages: Stage[] = ['warning', 'peak', 'better', 'worse'];
const all = (stage: Stage, solo: boolean) => {
  const { lead, rows } = crisisText(page(stage), 'Toulon', solo);
  return [lead, ...rows.flat()].join(' ');
};

describe('what a captain reads about a crisis', () => {
  it('gives every stage a name, a ribbon and a line of its own', () => {
    for (const say of [
      stageName,
      (p: CrisisPage) => crisisRibbon(p, 'Toulon', false).detail,
      (p: CrisisPage) => crisisLine(p, 0),
    ])
      expect(new Set(stages.map((s) => say(page(s)))).size).toBe(4);
    for (const s of stages)
      expect(crisisRibbon(page(s), 'Toulon', false).detail.split(' ').length).toBeLessThanOrEqual(12);
  });

  it('says before the outcome what both ends mean and that staying away costs nothing', () => {
    for (const stage of ['warning', 'peak'] as const) {
      expect(all(stage, false)).toMatch(/10% less, for every captain.*10% more, for every captain/);
      expect(all(stage, false)).toContain('You lose no silver, standing or welcome.');
    }
    expect(all('warning', false)).toContain('Sales count only once the outbreak starts');
    expect(all('worse', false)).toContain('Nothing of your own');
  });

  it('never speaks of other captains in a solo world', () => {
    for (const s of stages) expect(all(s, true)).not.toMatch(/captain|everyone/i);
  });

  it('drops the threat once enough has come', () => {
    const met = crisisText(page('peak', { met: true, got: 190 }), 'Toulon', false);
    expect(met.rows.map(([heading]) => heading)).not.toContain('If too little comes');
    expect(crisisLine(page('peak', { met: true }), 0)).toContain('Relief starts');
  });

  it('counts down to the pennant', () => {
    expect(yourPart(page('peak', { yours: 0 }), false)).toBe('Nothing yet. Sell 10 units to earn a saffron pennant.');
    expect(yourPart(page('peak'), false)).toBe('4 units. 6 more earn a saffron pennant.');
    expect(yourPart(page('peak', { yours: 12 }), true)).toBe('12 units. You have the saffron pennant.');
    expect(yourPart(page('warning'), false)).toBe('');
    expect(yourPart(page('worse', { yours: 0 }), false)).toBe('Nothing this time.');
  });

  it('promises no pennant to a captain who has it, nor to a second one of a fleet that is done', () => {
    expect(yourPart(page('peak'), true)).toBe('4 units. You have the saffron pennant.');
    expect(yourPart(page('peak', { yours: 12 }), false)).toBe('12 units. Your fleet has done its part.');
    expect(yourPart(page('worse', { yours: 0 }), true)).toBe('Nothing this time.');
  });

  it('never shows less time than is left', () => {
    expect([0, 59_000, 61_000, 5 * 3_600_000 + 1, 26 * 3_600_000].map(timeLeft)).toEqual([
      '1 min',
      '1 min',
      '2 min',
      '5 h 1 min',
      '1 d 2 h',
    ]);
  });
});
