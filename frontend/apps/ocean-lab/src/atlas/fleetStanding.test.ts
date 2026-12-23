import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  changeSentence,
  exactSilver,
  plateSilver,
  scalePercent,
  scoreChange,
  signedScore,
  silverChange,
} from './fleetStanding';

describe('the fleet standing plate', () => {
  it('signs the score and places it on the scale', () => {
    expect([-15, 0, 15].map(signedScore)).toEqual(['−15', '0', '+15']);
    expect([-100, -50, 0, 100, 400].map(scalePercent)).toEqual([0, 25, 50, 100, 100]);
  });

  it('keeps large purses short and never rounds them up', () => {
    expect([0, 5, 30000, 999_999].map(plateSilver)).toEqual(['0.00', '0.05', '300.00', '9999.99']);
    expect([1_000_099, 99_999_999].map(plateSilver)).toEqual(['10,000', '999,999']);
    expect([100_000_000, 123_999_999, 1_000_000_000_000].map(plateSilver)).toEqual(['1.00M', '1.23M', '10,000M']);
    for (const minor of [1, 999_999, 99_999_999, 99_999_999_999, 1e12])
      expect(plateSilver(minor).length).toBeLessThanOrEqual(7);
    expect(exactSilver(1e12)).toBe('10,000,000,000.00');
  });

  it('shows the direction of a change without colour', () => {
    expect([silverChange(300), silverChange(-5500), scoreChange(15), scoreChange(-10)]).toEqual([
      '▲ 3.00',
      '▼ 55.00',
      '▲ 15',
      '▼ 10',
    ]);
  });

  it('says only what changed', () => {
    expect(changeSentence({ now: 15, delta: 15 }, { now: 30300, delta: 300 })).toBe(
      'Purse up 3.00 to 303.00 silver. Fleet standing up 15: Merchants, +15.',
    );
    expect(changeSentence({ now: 15, delta: 0 }, { now: 24800, delta: -5500 })).toBe(
      'Purse down 55.00 to 248.00 silver.',
    );
    expect(changeSentence({ now: 5, delta: 5 }, { delta: 0 })).toBe(
      'Fleet standing up 5: Neutral · Leaning Merchant, +5.',
    );
    expect(changeSentence({ delta: 0 }, { delta: 0 })).toBe('');
  });
});

/** WCAG contrast of two #rrggbb colours. */
function contrast(a: string, b: string) {
  const light = (hex: string) =>
    [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
      const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
      return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0);
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

it('keeps every pennant clear of the plate, in a paper window too', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const pennant = read('./FactionPennant.vue');
  const theme = read('../../../../packages/ui/src/theme.css');
  // The plate brings its own wood wherever it hangs, and nothing after `.m-wood` takes it away.
  expect(read('./FleetStanding.vue')).toContain('class="fleet-standing m-wood"');
  const wood = theme.slice(theme.indexOf('.m-wood {'), theme.indexOf('.m-paper {'));
  const plate = /--m-panel:.*(#[0-9a-f]{6});/.exec(wood)![1]!;
  const outline = (rule: string) =>
    new RegExp(rule.replace(/[[\].]/g, '\\$&') + ' \\{[^}]*stroke: (#[0-9a-f]{6})').exec(pennant)![1]!;
  for (const [side, rule] of [
    ['Neutral', '.pennant'],
    ['Merchants', "[data-side='Merchants'] .cloth"],
    ['Pirates', "[data-side='Pirates'] .cloth"],
  ] as const)
    expect(contrast(outline(rule), plate), side).toBeGreaterThan(4.5);
});
