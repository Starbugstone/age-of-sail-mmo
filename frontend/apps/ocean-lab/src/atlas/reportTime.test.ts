import { expect, it } from 'vitest';
import { ago } from './reportTime';

it('gives the age of a report in plain words, and never one from the future', () => {
  const now = 10 * 86_400_000;
  const ages = [30_000, 12 * 60_000, 3 * 3_600_000, 3 * 86_400_000, -5000];
  expect(ages.map((ms) => ago(now - ms, now))).toEqual(['just now', '12 min ago', '3 h ago', '3 days ago', 'just now']);
});
