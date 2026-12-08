import { it, expect } from 'vitest';
import { createWildlifeNotices } from './notices';
it('applies the same ninety-second, species and rare notice gate to text and sound', () => {
  const notice = createWildlifeNotices();
  expect(notice('gull', 'common', 0)).toBe(false);
  expect(notice('seal', 'rare', 0)).toBe(true);
  expect(notice('pod', 'occasional', 89)).toBe(false);
  expect(notice('pod', 'occasional', 90)).toBe(true);
  expect(notice('pod', 'occasional', 689)).toBe(false);
  expect(notice('pod', 'occasional', 690)).toBe(true);
  expect(notice('whale', 'rare', 1199)).toBe(false);
  expect(notice('whale', 'rare', 1200)).toBe(true);
});
