import type { Page } from '@playwright/test';
import type { CaptureControl } from '../apps/ocean-lab/src/atlas/capture';
import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';
import { test, expect } from './support/lab';

test.skip(process.env.E2E_SERVE_BUILD === '1', 'Uses the dev-only capture clock');

function sample(page: Page, seconds: number) {
  return page.evaluate(async (seconds) => {
    const { __maestrale: game } = window as unknown as {
      __maestrale: { capture: CaptureControl; inspect(): SailingInspection };
    };
    if (seconds) await game.capture.step(seconds);
    await game.capture.settled(120000);
    const { pos, wildlife, net, activeGround } = game.inspect();
    return { pos, boils: wildlife.boils, net, activeGround };
  }, seconds);
}

test.describe('phone trolling', () => {
  test.use({ viewport: { width: 375, height: 690 }, hasTouch: true, isMobile: true });

  test('the helm can be minimized mid-cast and the catch hauled from the water view', async ({ page }) => {
    await page.routeWebSocket(/\?token=/, () => undefined);
    await page.goto(
      '/?quality=low&shot=1&pos=-186847,802618&heading=251&sea=breeze&speedKn=4.8&sails=full&windFrom=1&windKn=2.4&utc=2026-06-15T11:01:00Z',
    );
    const fish = page.getByTestId('quick-fish');
    await expect(fish).toHaveText('Trail lines', { timeout: 90000 });
    await sample(page, 0);
    await fish.tap();
    await sample(page, 56);
    await page.getByRole('button', { name: 'Minimize command panel' }).tap();
    const restore = page.getByRole('button', { name: 'Show command panel' });
    await expect(fish).toContainText('Lines trailing');
    await expect(page.getByRole('button', { name: 'Chart', exact: true })).toBeHidden();
    await page.setViewportSize({ width: 844, height: 390 });
    expect((await sample(page, 6)).net).toMatchObject({ phase: 'ready', towed: true, spread: 1 });
    await expect(fish).toContainText('Haul 3 crates');
    await expect(restore).toBeVisible();
    await fish.tap();
    expect((await sample(page, 2)).net).toMatchObject({ phase: 'haul', catchUnits: 3 });
    await restore.tap();
    await expect(page.getByRole('button', { name: 'Steer port' })).toBeVisible();
    await expect(page.getByTestId('sail-setting')).toHaveText('full');
  });
});

test('a trailing net sails past the feeding tuna on the Venice–Istria run', async ({ page }) => {
  test.setTimeout(240000);
  await page.routeWebSocket(/\?token=/, () => undefined);
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(
    '/?quality=medium&shot=1&pos=-186847,802618&heading=115&sea=breeze&speedKn=7&sails=full&windFrom=225&windKn=16&utc=2026-06-15T11:01:00Z',
  );
  await page.waitForFunction(() => '__maestrale' in window);
  await sample(page, 0);
  await page.getByTestId('fish-action').click();
  const before = await sample(page, 5);
  await page.screenshot({ path: 'lab-captures/atlas/towed-before.png' });
  const after = await sample(page, 12);
  await page.screenshot({ path: 'lab-captures/atlas/towed-after.png' });
  for (const frame of [before, after]) {
    expect(frame.activeGround).toMatchObject({ id: 'lane-venice-istria', bout: true });
    expect(frame.net).toMatchObject({ towed: true, spread: 1, fishCount: 0 });
    expect(frame.boils).toHaveLength(1);
  }
  const travel = (a: SailingInspection['pos'], b: SailingInspection['pos']) => Math.hypot(a.x - b.x, a.z - b.z);
  const sailed = travel(before.pos, after.pos);
  expect(sailed).toBeGreaterThan(50);
  expect(travel(before.net.floats[0]!, after.net.floats[0]!)).toBeCloseTo(sailed, 0);
  // Over this short leg there is no origin shift. Feeding patches drift less than
  // 0.32 m/s, even as the brig accelerates and the line streams behind it.
  expect(travel(before.boils[0]!, after.boils[0]!)).toBeLessThan(4);
});
