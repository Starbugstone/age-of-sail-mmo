import { readFileSync } from 'node:fs';
import { expect, imageDifference, lab, meanLuminance, openLab, test } from './support/lab';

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
  const skyline = () => page.screenshot({ clip: { x: 290, y: 80, width: 380, height: 25 } });
  const lookWest = async (x: number, z: number) => {
    await lab(page, 'setPose', { x, z, headingDeg: 270 });
    await lab(page, 'nextFrames', 4);
  };
  await lookWest(-3000, -1450);
  const sea = await skyline();
  await lookWest(800, -1450);
  const passage = await skyline();
  expect(await imageDifference(page, sea, passage), 'the sky stays clear over uncharted water').toBeLessThan(2);
  await lookWest(3800, 1800);
  await expect
    .poll(async () => imageDifference(page, sea, await skyline()), {
      message: 'the main island rises above the same sightline',
      timeout: 30_000,
    })
    .toBeGreaterThan(5);
});

test('a sunset cloud hides the solar disc until it reaches a gap', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 810 });
  await openLab(page, {
    paused: 1,
    hud: 0,
    quality: 'high',
    sea: 'breeze',
    heading: 248,
    orbit: 16,
    zoom: 0.05,
    t: 100,
    hour: 17.8,
  });
  // Sample the centre of the moving disc while the same cloud bank stays fixed.
  const centre = async (x: number, y: number) =>
    meanLuminance(page, await page.screenshot({ clip: { x: x - 8, y: y - 8, width: 16, height: 16 } }));
  const covered = await centre(999, 60);
  await lab(page, 'setEnvironment', { hour: 18.1 });
  await lab(page, 'nextFrames', 3);
  const exposed = await centre(1003, 129);
  expect(exposed).toBeGreaterThan(210);
  expect(covered).toBeLessThan(exposed - 40);
});
