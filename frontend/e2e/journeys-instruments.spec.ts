import { devices } from '@playwright/test';
import { test, expect } from './support/lab';

test.use({
  viewport: { width: 375, height: 690 },
  isMobile: true,
  hasTouch: true,
  userAgent: devices['Pixel 7'].userAgent,
});

test('phone sailing keeps just the helm, dial and menu over the water', async ({ page }) => {
  await page.goto('/?quality=low');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const menu = button('Sailing menu');
  const compass = button('Compass and wind');
  await expect(menu).toBeVisible({ timeout: 80000 });
  const readings = page.getByTestId('hud-wind');
  const map = page.getByTestId('minimap');
  const visit = button('Dock at Venice');
  for (const [width, height] of [
    [375, 690],
    [320, 568],
    [640, 320],
    [854, 392],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(compass).toBeVisible();
    for (const el of [map, readings, page.locator('.location'), button('Settings')]) await expect(el).toBeHidden();
    const controls = page.getByRole('region', { name: 'Helm' }).getByRole('button');
    await expect(controls).toHaveCount(6);
    await expect
      .poll(() =>
        controls.evaluateAll((items) =>
          items.every((el, i) => {
            const r = el.getBoundingClientRect();
            return (
              r.width >= 44 &&
              r.height >= 44 &&
              r.left >= 0 &&
              r.right <= innerWidth &&
              r.bottom <= innerHeight - 52 &&
              el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) &&
              (i === 0 || r.x >= items[i - 1]!.getBoundingClientRect().right)
            );
          }),
        ),
      )
      .toBe(true);
    if (width > height)
      expect(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight - 90)?.id)).toBe(
        'renderCanvas',
      );
    await compass.tap();
    await expect(readings).toBeInViewport();
    await expect(button('Settings')).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
  }
  // The split landscape helm must also let a docked captain go back to sea.
  await menu.tap();
  await visit.tap();
  await page.getByTestId('port-board').tap({ timeout: 60000 });
  await button('Undock').tap({ timeout: 60000 });
  await page.setViewportSize({ width: 375, height: 690 });
  await menu.tap();
  await expect(visit).toBeVisible();
  await button('Settings').tap();
  await expect(page.getByLabel('Graphics quality')).toBeVisible();
  await button('Done').tap();
  await button('Open chart').tap();
  await page
    .getByRole('region', { name: 'Mediterranean atlas' })
    .getByRole('button', { name: 'Close', exact: true })
    .tap();
  await expect(map).toBeHidden();
  await menu.tap();
  const inset = map.locator('canvas');
  const box = (await inset.boundingBox())!;
  await inset.tap({ position: { x: box.width * (0.5 + 942 / 3400), y: box.height / 2 + (825 * box.width) / 3400 } });
  await expect(map).toBeHidden();
  const eta = page.getByTestId('waypoint-eta');
  await expect(page.getByTestId('compass-waypoint')).toBeVisible({ timeout: 15000 });
  await expect(eta).toBeHidden();
  await menu.tap();
  await expect(eta).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(eta).toBeHidden();
  await menu.tap();
  await page.touchscreen.tap(15, 100);
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.tap();
  await expect(eta).toBeVisible();
  await button('Cancel').tap();
  await expect(eta).toBeHidden();
  await menu.tap();
  await button('Raise sail').tap();
  await expect(page.getByTestId('sail-setting')).not.toHaveText('furled');
});
