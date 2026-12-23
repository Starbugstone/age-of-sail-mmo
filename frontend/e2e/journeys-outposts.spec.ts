import type { Page } from '@playwright/test';
import { expect, test } from './support/lab';

/**
 * Provisions for a fort (docs/economy.md#outpost-provisions), solo: sail in from open water, send the
 * boat, sell, and find everything as it was left after a reload.
 */
const approach = { x: -229305, z: 827842 };
const shots = 'lab-captures/outposts/';

/** A loaded brig off the Venetian lagoon, with the clock at noon. Later loads keep the page's own save. */
async function layOff(page: Page, metresOut: number, hold: Record<string, number>) {
  await page.addInitScript(
    // The page's own clock, moved: Playwright's replays all its time on a reload.
    ({ pos, hold, ahead }) => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + ahead;
      if (localStorage.getItem('maestrale.mediterranean.solo.v1')) return;
      const cost = Object.fromEntries(Object.entries(hold).map(([good, units]) => [good, units * 200]));
      localStorage.setItem('maestrale.mediterranean.solo.v1', JSON.stringify({ pos, headingRad: 5 }));
      localStorage.setItem(
        'maestrale.solo.trade.v1',
        JSON.stringify({ purse: 30000, hold, entrepot: {}, markets: {}, cost: { hold: cost, entrepot: {} } }),
      );
    },
    { pos: { x: approach.x + metresOut, z: approach.z }, hold, ahead: Date.UTC(2026, 5, 21, 10, 5) - Date.now() },
  );
  await page.goto('/?quality=low');
  await expect(page.getByTestId('hud-speed')).toBeVisible({ timeout: 90000 });
}
const silver = (text: string | null) => Number(text!.replace(/[^\d.]/g, ''));

test('sail to Fort Sant’Andrea, sell grain to the garrison and find it stocked after a reload', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await layOff(page, 500, { grain: 40, silk: 2 });
  const dock = page.getByTestId('quick-outpost');
  await expect(dock).toHaveCount(0);

  // The chart says what the place takes and that nobody aboard has seen its stores.
  await page.keyboard.press('m');
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  const mark = atlas.getByRole('button', { name: /^Fort Sant'Andrea · Fortress · / });
  await atlas.getByRole('button', { name: 'Find ship' }).click();
  await expect(mark).toHaveAccessibleName(/takes provisions$/);
  await mark.click();
  await expect(atlas.getByTestId('outpost-news')).toContainText('Buys grain, salted fish, wine and olive oil.');
  await expect(atlas.getByTestId('outpost-news')).toContainText('Needs unknown');
  await page.screenshot({ path: shots + 'chart-before.png' });
  await atlas.getByRole('button', { name: 'Set course', exact: true }).click();
  if (await atlas.isVisible()) await page.keyboard.press('m');

  // The pilot sails in, furls and stops; only then is the dock offered. A small view keeps software WebGL moving.
  await page.setViewportSize({ width: 480, height: 320 });
  await expect(dock).toBeVisible({ timeout: 300000 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(dock).toContainText("Dock at Fort Sant'Andrea");
  await page.screenshot({ path: shots + 'approach.png' });
  await dock.click();

  const visit = page.getByTestId('outpost-visit');
  await expect(visit).toContainText('The garrison buys provisions. Nothing is for sale here.');
  await expect(visit.getByRole('option')).toHaveCount(4);
  const grain = visit.getByTestId('provision-grain');
  await expect(grain).toHaveAttribute('aria-selected', 'true');
  await expect(grain).toContainText('40 sacks aboard');
  await expect(grain).toContainText('Short');
  const purse = page.getByTestId('hud-purse');
  expect(silver(await purse.textContent())).toBe(300);
  await page.screenshot({ path: shots + 'visit-desktop.png' });

  // A good that is not aboard cannot be sold, and says what it would fetch.
  await visit.getByTestId('provision-wine').click();
  await expect(visit).toContainText('You carry none.');
  await expect(visit.getByRole('button', { name: /^Sell / })).toHaveCount(0);
  await visit.getByTestId('provision-grain').click();

  await visit.getByRole('button', { name: /^Max / }).click();
  const total = silver(await visit.getByTestId('outpost-total').textContent());
  await visit.getByRole('button', { name: 'Sell Grain' }).click();
  const receipt = visit.getByTestId('outpost-receipt');
  await expect(receipt).toHaveText(/^Sold \d+ sacks of grain for [\d.,]+ silver, a profit of /);
  expect(silver(await purse.textContent())).toBeCloseTo(300 + total, 2);
  await expect(grain).toContainText('Full');
  await page.screenshot({ path: shots + 'sold-desktop.png' });

  // Back aboard she is still docked; the window opens again, and Undock frees the helm.
  await visit.getByRole('button', { name: 'Back aboard' }).click();
  await expect(visit).toHaveCount(0);
  const helm = page.getByRole('region', { name: 'Helm' });
  await expect(helm).toContainText("Docked at Fort Sant'Andrea");
  await page.screenshot({ path: shots + 'berth.png' });
  await helm.getByRole('button', { name: 'Provisions' }).click();
  await page.keyboard.press('Escape');
  await expect(visit).toHaveCount(0);
  await helm.getByRole('button', { name: 'Undock' }).click();
  await expect(helm.getByRole('button', { name: 'Anchor' })).toBeVisible();

  await page.reload();
  await expect(dock).toBeVisible({ timeout: 90000 });
  await page.keyboard.press('m');
  await atlas.getByRole('button', { name: 'Find ship' }).click();
  await mark.click();
  await expect(atlas.getByTestId('outpost-news')).toContainText(/Short of .* · seen /);
  await page.screenshot({ path: shots + 'chart-after.png' });
  await page.keyboard.press('m');
  await dock.click();
  await expect(grain).toContainText('Full');
  expect(silver(await purse.textContent())).toBeCloseTo(300 + total, 2);
});

test('supply the fort from a phone by touch', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  await layOff(page, 0, { grain: 12, wine: 3 });
  const dock = page.getByTestId('quick-outpost');
  await expect(dock).toBeVisible({ timeout: 60000 });
  await page.screenshot({ path: shots + 'phone-helm.png' });
  await dock.tap();
  const visit = page.getByTestId('outpost-visit');
  const sell = visit.getByRole('button', { name: 'Sell Grain' });
  await expect(sell).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: shots + 'phone-visit.png' });
  await visit.getByRole('button', { name: 'Fewer sacks' }).tap();
  await expect(sell).toContainText('Sell 11 sacks');
  await sell.tap();
  await expect(visit.getByTestId('outpost-receipt')).toContainText('Sold 11 sacks of grain');
  await expect(visit.getByTestId('provision-grain')).toContainText('1 sack aboard');
  await page.screenshot({ path: shots + 'phone-sold.png' });
  await visit.getByTestId('provision-wine').tap();
  await expect(visit.getByRole('button', { name: 'Sell Wine' })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await visit.getByRole('button', { name: 'Back aboard' }).tap();
  await expect(page.locator('.berth')).toContainText("Docked at Fort Sant'Andrea");
  await page.screenshot({ path: shots + 'phone-berth.png' });
  await context.close();
});
