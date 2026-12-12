import { readFileSync } from 'node:fs';
import { expect, imageDifference, lab, openLab, test } from './support/lab';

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

test('only mapped land breaks the open sea horizon', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 540 });
  await openLab(page, { heading: 270, zoom: 0.42, hour: 14, paused: 1, hud: 0, wildlife: 'off', quality: 'medium' });
  // At this pitch the sea horizon is at y=110. Hold the sky fixed and look west from three chart positions.
  const skyline = async (x: number, z: number) => {
    await lab(page, 'setPose', { x, z, headingDeg: 270 });
    await lab(page, 'nextFrames', 4);
    return page.screenshot({ clip: { x: 290, y: 80, width: 380, height: 25 } });
  };
  const sea = await skyline(-3000, -1450);
  const passage = await skyline(800, -1450);
  const coast = await skyline(3800, 1800);
  expect(await imageDifference(page, sea, passage), 'the sky stays clear over uncharted water').toBeLessThan(2);
  expect(await imageDifference(page, sea, coast), 'the main island rises above the same sightline').toBeGreaterThan(5);
});
