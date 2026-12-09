import { readFileSync } from 'node:fs';
import { expect, openLab, test } from './support/lab';

const qualityProbe = readFileSync('../.claude/skills/ocean-lab-verify/scripts/evals/scenery-quality.js', 'utf8');

test('island and cloud presets change their bound uniforms and retain the compiled programs', async ({ page }) => {
  await openLab(page, { x: 87, z: -19, heading: 30, hour: 12, paused: 1, quality: 'medium' });
  const states = await page.evaluate<unknown>(
    '(async () => { const c=window.__aosLab.control;\n' + qualityProbe + '\n})()',
  );
  expect(states).toEqual(
    ['medium', 'low', 'high', 'medium'].map((quality, i) => ({
      quality,
      cloudDetail: [1, 0, 2, 1][i],
      coastDetail: [1, 0, 2, 1][i],
      ridgeStrength: quality === 'low' ? 0 : 1,
      samePrograms: true,
    })),
  );
});
