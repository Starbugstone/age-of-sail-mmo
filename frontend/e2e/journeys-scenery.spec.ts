import { readFileSync } from 'node:fs';
import { expect, lab, type LabHook, meanLuminance, openLab, test } from './support/lab';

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
  // At this pitch the sea horizon is at y=110. Compare the same strip just above it
  // before the browser discards the frame. On SwiftShader a screenshot plus PNG
  // decode can outlast the entire assertion even when the island has already drawn.
  const minIslandDifference = 5;
  const { passage, coast } = await page.evaluate(async (threshold) => {
    const { control } = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const canvas = document.querySelector<HTMLCanvasElement>('#renderCanvas')!;
    const strip = document.createElement('canvas');
    strip.width = 160;
    strip.height = 90;
    const ctx = strip.getContext('2d', { willReadFrequently: true })!;
    ctx.globalCompositeOperation = 'copy';
    const skyline = async () => {
      await control.nextFrames(4);
      ctx.drawImage(canvas, 290, 80, 380, 25, 0, 0, strip.width, strip.height);
      return ctx.getImageData(0, 0, strip.width, strip.height).data;
    };
    const lookWest = (x: number, z: number) => control.setPose({ x, z, headingDeg: 270 });
    lookWest(-3000, -1450);
    const sea = await skyline();
    const difference = (pixels: Uint8ClampedArray) => {
      let sum = 0;
      for (let i = 0; i < sea.length; i++) if (i % 4 !== 3) sum += Math.abs(sea[i]! - pixels[i]!);
      return sum / ((sea.length / 4) * 3);
    };
    lookWest(800, -1450);
    const passage = difference(await skyline());
    lookWest(3800, 1800);
    // Allow a cold terrain shader to finish, but always check the first completed sample.
    const deadline = performance.now() + 30_000;
    let coast = difference(await skyline());
    while (coast <= threshold && performance.now() < deadline) coast = difference(await skyline());
    return { passage, coast };
  }, minIslandDifference);
  test.info().annotations.push({ type: 'skyline differences', description: JSON.stringify({ passage, coast }) });
  expect(passage, 'the sky stays clear over uncharted water').toBeLessThan(2);
  expect(coast, 'the main island rises above the same sightline').toBeGreaterThan(minIslandDifference);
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
