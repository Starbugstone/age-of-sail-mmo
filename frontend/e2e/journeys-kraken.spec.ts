import type { Page } from '@playwright/test';
import type { CaptureControl } from '../apps/ocean-lab/src/atlas/capture';
import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';
import { test, expect } from './support/lab';

test.beforeEach(async ({ page }) => {
  test.skip(process.env.E2E_SERVE_BUILD === '1', 'Uses the dev-only capture clock');
  test.setTimeout(180000);
  await page.routeWebSocket(/\?token=/, () => undefined);
  await page.setViewportSize({ width: 1120, height: 630 });
});

async function pose(page: Page, seconds = 0) {
  return page.evaluate(async (delta) => {
    const { __maestrale: game } = window as unknown as {
      __maestrale: { capture: CaptureControl; inspect(): SailingInspection };
    };
    if (delta) await game.capture.step(delta);
    await game.capture.settled(120000);
    return game.inspect().kraken!;
  }, seconds);
}

// The right side of the chase frame contains open sea and sky. Count
// warm skin tones there so a submerged or culled armature cannot pass.
async function surface(page: Page, name: string) {
  const shot = await page.screenshot({ path: 'lab-captures/kraken/helm-' + name + '.png' });
  return page.evaluate(async (bytes) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + bytes;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0, 320, 180);
    const rgba = ctx.getImageData(194, 36, 126, 108).data;
    let count = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      const r = rgba[i]!,
        g = rgba[i + 1]!,
        b = rgba[i + 2]!;
      if (r > 75 && r > g * 1.14 && r > b * 1.2) count++;
    }
    return count;
  }, shot.toString('base64'));
}

const view =
  '/?shot=1&kraken=1&hud=0&zoom=0.11&orbit=7&sea=breeze&pos=-186847,802618&heading=0&utc=2026-06-15T12:52:00Z';

test('the Kraken breaks the surface, casts a raised arm into the sea and dives', async ({ page }) => {
  await page.goto(view + '&quality=medium&t=15');
  await page.waitForFunction(() => '__maestrale' in window);
  const warning = await pose(page);
  expect(warning).toMatchObject({ phase: 'windup', visible: true });
  expect(warning.strikerM).toBeGreaterThan(20);
  const raised = await surface(page, 'windup');
  expect(raised).toBeGreaterThan(300);
  const impact = await pose(page, 2.8);
  expect(impact).toMatchObject({ phase: 'grab', visible: true });
  expect(impact.strikerM).toBeLessThan(0);
  expect(impact.foamSites).toBeGreaterThan(8);
  expect(await surface(page, 'impact')).toBeGreaterThan(180);
  const submerged = await pose(page, 10);
  expect(submerged).toMatchObject({ phase: 'dive', visible: false, foamSites: 0 });
  expect(submerged.mantleM).toBeLessThan(-3);
  expect(await surface(page, 'submerged')).toBeLessThan(raised * 0.08);
});

test('reduced motion keeps the Kraken watching at the time of the strike', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(view + '&quality=low&t=17.8');
  await page.waitForFunction(() => '__maestrale' in window);
  expect(await pose(page)).toMatchObject({ phase: 'idle', visible: true });
  expect(await surface(page, 'gentle')).toBeGreaterThan(180);
});
