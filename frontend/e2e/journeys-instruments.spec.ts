import { readFileSync } from 'node:fs';
import path from 'node:path';
import { devices } from '@playwright/test';
import { test, expect } from './support/lab';

const offshoreCatalog = JSON.parse(
  readFileSync(path.resolve('../shared/data/world/mediterranean/fishing-grounds.json'), 'utf8'),
) as {
  grounds: {
    id: string;
    name: string;
    spots?: { x: number; z: number }[];
  }[];
};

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
  const minimize = button('Minimize command panel');
  const restore = button('Show command panel');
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
    const quickDock = page.getByTestId('quick-dock');
    await expect(quickDock).toBeVisible();
    await expect(quickDock).toHaveText('Dock at Venice');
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
    await expect
      .poll(() =>
        quickDock.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const helm = document.querySelector('.helm')?.getBoundingClientRect();
          const compassBox = document.querySelector('.conditions')?.getBoundingClientRect();
          const menuBox = document.querySelector('.menu-button')?.getBoundingClientRect();
          const clearOf = (other?: DOMRect) =>
            !other || r.right <= other.left || r.left >= other.right || r.bottom <= other.top || r.top >= other.bottom;
          return (
            r.width >= 44 &&
            r.height >= 44 &&
            r.left >= 0 &&
            r.right <= innerWidth &&
            r.top >= 0 &&
            r.bottom <= innerHeight - 52 &&
            el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) &&
            clearOf(helm) &&
            clearOf(compassBox) &&
            clearOf(menuBox)
          );
        }),
      )
      .toBe(true);
    if (width > height)
      expect(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight - 90)?.id)).toBe(
        'renderCanvas',
      );
    await expect(minimize).toHaveAttribute('aria-expanded', 'true');
    await minimize.tap();
    await expect(restore).toHaveAttribute('aria-expanded', 'false');
    await expect(restore).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('region', { name: 'Helm' })).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Ship controls' })).toBeHidden();
    await expect(quickDock).toBeVisible();
    await expect(compass).toBeVisible();
    await restore.tap();
    await expect(menu).toBeVisible();
    await expect(controls).toHaveCount(6);
    await compass.tap();
    await expect(quickDock).toBeHidden();
    await expect(readings).toBeInViewport();
    await expect(button('Settings')).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
    await expect(quickDock).toBeVisible();
  }
  // Boarding restores the berth controls even after docking with the helm minimized.
  await minimize.tap();
  await visit.tap();
  await page.getByTestId('port-board').tap({ timeout: 60000 });
  await button('Undock').tap({ timeout: 60000 });
  await page.setViewportSize({ width: 375, height: 690 });
  await expect(visit).toBeVisible();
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
  // Open water southeast of Venice, inside the shorter portrait inset.
  await inset.tap({ position: { x: box.width * 0.75, y: box.height * 0.75 } });
  await expect(map).toBeHidden();
  const eta = page.getByTestId('waypoint-eta');
  await expect(page.getByTestId('compass-waypoint')).toBeVisible({ timeout: 15000 });
  await expect(eta).toBeHidden();
  await minimize.tap();
  await expect(page.getByTestId('compass-waypoint')).toBeVisible();
  await compass.tap();
  await expect(eta).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(restore).toBeFocused();
  await restore.press('Enter');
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
  await expect(page.getByTestId('quick-dock')).toBeHidden();
});

test('phone sailing surfaces fishing actions without opening the menu', async ({ page }) => {
  const shoal = offshoreCatalog.grounds.find((g) => g.id === 'shoal-adriatic-mid')!;
  const targetMs = Date.UTC(2026, 5, 15, 11, 0, 0);
  const day = Math.floor(targetMs / 86400000);
  const shoalSpot = shoal.spots![day % shoal.spots!.length]!;
  await page.addInitScript(
    ({ pos, ms }) => {
      const offset = ms - Date.now();
      const origNow = Date.now.bind(Date);
      Date.now = () => origNow() + offset;
      window.localStorage.setItem('maestrale.mediterranean.solo.v1', JSON.stringify({ pos, headingRad: 0.4 }));
    },
    { pos: shoalSpot, ms: targetMs },
  );
  await page.goto('/?quality=low');
  const menu = page.getByRole('button', { name: 'Sailing menu', exact: true });
  await expect(menu).toBeVisible({ timeout: 80000 });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  const fish = page.getByTestId('quick-fish');
  await expect(fish).toBeVisible({ timeout: 30000 });
  await expect(fish).toBeEnabled();
  await expect(fish).toHaveText('Cast nets');
  await fish.tap();
  await expect(fish).toBeDisabled();
  await expect(fish).toContainText('Nets soaking');
});

test('phone ashore market uses a full-height ledger, tap-to-open order sheet and sticky CTA', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?quality=low');
  const dock = page.getByTestId('quick-dock');
  await expect(dock).toBeVisible({ timeout: 80000 });
  await dock.tap();
  await page.getByTestId('port-market').tap({ timeout: 60000 });

  const market = page.getByRole('region', { name: 'Local market' });
  await expect(market).toBeVisible({ timeout: 60000 });
  const slip = market.getByRole('complementary', { name: 'Order slip' });
  const grain = market.getByTestId('market-grain');
  await expect(grain).toBeVisible();
  await expect(grain.locator('.price b')).toBeVisible();
  // Sheet stays closed while browsing so rows are unobstructed and prices stay legible.
  await expect(slip).toBeHidden();
  expect(await market.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

  // Tapping a good opens the modal order sheet with a reachable sticky buy CTA.
  await grain.tap();
  await expect(slip).toBeVisible();
  const qty = slip.getByRole('spinbutton', { name: 'Quantity of Grain' });
  await qty.fill('');
  await expect(slip).toContainText('Enter 1 to');
  await qty.fill('5');
  const buy = slip.getByRole('button', { name: 'Buy Grain' });
  await expect(buy).toHaveText(/^Buy 5 /);
  await expect(buy).toBeInViewport({ ratio: 1 });
  await buy.tap();

  // After filling, the sheet closes back to the ledger instead of flipping Buy to Sell under the thumb.
  await expect(slip).toBeHidden();
  await expect(market.getByTestId('cargo-grain')).toBeVisible();
  await expect(market.locator('.receipt [role="status"]')).toContainText('Bought 5');

  // Escape closes the open sheet before closing the parent market dialog.
  await market.getByTestId('cargo-grain').tap();
  await expect(slip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(slip).toBeHidden();
  await expect(market).toBeVisible();

  // Narrow portrait (320×568) and landscape (640×320) stay free of horizontal overflow with sticky CTA.
  await page.setViewportSize({ width: 320, height: 568 });
  await market.getByTestId('cargo-grain').tap();
  const sell = slip.getByRole('button', { name: 'Sell Grain' });
  await expect(sell).toHaveText(/^Sell 5 /);
  await expect(sell).toBeInViewport({ ratio: 1 });
  expect(await market.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await slip.getByRole('button', { name: 'Hide order slip' }).tap();
  await expect(slip).toBeHidden();

  // All goods & Entrepôt tabs work cleanly on phones without horizontal overflow.
  await market.getByRole('tab', { name: 'All goods' }).tap();
  await expect(market.getByLabel('Find a product')).toBeVisible();
  expect(await market.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await market.getByRole('tab', { name: 'Entrepôt' }).tap();
  await expect(market.getByRole('region', { name: 'Ship’s hold' })).toBeVisible();
  expect(await market.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

  // Landscape switches back to a side-by-side split with the order button in view.
  await market.getByRole('tab', { name: 'Trade' }).tap();
  await page.setViewportSize({ width: 640, height: 320 });
  await expect(slip).toBeVisible();
  await expect(sell).toBeInViewport({ ratio: 1 });
  expect(await market.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

  await page.getByRole('button', { name: 'Back to town' }).tap();
  await expect(market).toBeHidden();
});
