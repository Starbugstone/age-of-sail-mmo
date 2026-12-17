import { expect, test } from 'vitest';
import { age, band } from './marketBook';

test('market ages use the server clock, even across a skewed clock or a future observation', () => {
  expect([0, 5.99, 6, 47.99, 48, 335.99, 336].map(band)).toEqual([
    'fresh',
    'fresh',
    'recent',
    'recent',
    'old',
    'old',
    'stale',
  ]);
  expect(age({ serverTimeMs: 86400001, observedAt: 1, source: 'seeded' })).toBe('1 d · seeded');
  expect(age({ serverTimeMs: 1, observedAt: 999999, source: 'docked' })).toBe('0 min · docked');
});
