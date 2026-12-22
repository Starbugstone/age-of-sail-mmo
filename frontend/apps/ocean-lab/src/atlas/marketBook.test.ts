import { expect, test } from 'vitest';
import { age, band, marketMark } from './marketBook';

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
  expect(age({ serverTimeMs: 86400001, observedAt: 1, source: 'seeded' })).toBe('1 d ago · from your first charts');
  expect(age({ serverTimeMs: 8 * 86400000, observedAt: 0, source: 'hail' })).toContain('fishing weather uncertain');
  expect(age({ serverTimeMs: 1, observedAt: 999999, source: 'docked' })).toBe('just now · seen in port');
});

test('chart names the giver at the original age', () => {
  const book = {
    serverTimeMs: 86400001,
    entries: { venice: { source: 'shared', sourceRef: 'Bianca', observedAt: 1, goods: {} } },
  };
  expect(marketMark(book, 'venice', '').label).toBe('recent · 1 d ago · from Bianca');
  expect(marketMark(book, 'unvisited', 'grain').label).toBe('Prices unknown');
});
