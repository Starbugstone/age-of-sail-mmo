import type { Locator } from '@playwright/test';
import { expect, test } from './support/lab';

async function nearestFirst(rows: Locator) {
  const ranges = await rows.evaluateAll((items) => items.map((item) => Number(item.getAttribute('data-metres'))));
  expect(ranges.length).toBeGreaterThan(1);
  expect(ranges).toEqual([...ranges].sort((a, b) => a - b));
  return ranges;
}

test('look up a cargo by product, page through the nearest buyers and compare resale', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-03-21T09:05:00Z') });
  await page.setViewportSize({ width: 1120, height: 720 });
  await page.goto('/?quality=low');
  await expect(page.getByRole('button', { name: 'Dock at Venice' })).toBeVisible({ timeout: 90000 });
  await page.keyboard.press('m');
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  const directory = atlas.getByRole('navigation', { name: 'Town directory' });
  const towns = directory.locator('button[data-metres]');
  await expect(towns.first()).toContainText('Venice');
  await nearestFirst(towns);
  const traded = atlas.getByRole('combobox', { name: 'Ports trading a product' });
  await traded.selectOption('spices');
  await expect(towns.first()).toContainText('Poreč');
  await nearestFirst(towns);
  await directory.getByRole('button', { name: 'Show more' }).click();
  await expect(towns).toHaveCount(89);
  await nearestFirst(towns);
  await traded.selectOption('');
  await towns.first().click();
  await atlas.getByRole('button', { name: 'Market', exact: true }).click();
  const market = atlas.getByRole('region', { name: 'Local market' });
  await market.getByText('Compare resale', { exact: true }).click();
  const options = market.getByRole('combobox', { name: 'Compare resale at' });
  await expect(options.locator('option')).toHaveCount(1005);
  // Expected arrivals may tag a busy or crowded lane, depending on the clock (docs/economy.md#expected-arrivals).
  await expect(options.locator('option').nth(1)).toHaveText(/^Campalto · IT · 6\.7 km( · (Busy|Crowded) lane)?$/);
  await expect(options.locator('option').nth(2)).toHaveText(/^Burano · IT · 8\.6 km( · (Busy|Crowded) lane)?$/);
  await market.getByLabel('Find resale port').fill('sete');
  await expect(options.locator('option').nth(1)).toContainText('Sète');
  await options.selectOption('gn-2974733');
  await expect(market.getByTestId('market-grain')).toContainText('Sète ·');
  await market.getByRole('button', { name: 'Find a product' }).click();
  const finder = market.getByRole('region', { name: 'Find a product' });
  const search = finder.getByRole('searchbox', { name: 'Search products' });
  await expect(search).toBeFocused();
  await expect(finder.getByRole('button')).toHaveCount(23);
  await page.screenshot({ path: 'lab-captures/preprod/market/products.png' });
  await search.fill('unknown');
  await expect(finder).toContainText('No matching products');
  await search.fill('pepper');
  await finder.getByRole('button', { name: 'Pepper and spices' }).click();
  await expect(finder).toContainText('Not traded here');
  const rows = finder.getByRole('listitem');
  await expect(rows.first()).toContainText('Poreč');
  await expect(rows.first()).toContainText(/Room · (plenty|low|scarce)/);
  await finder.getByRole('button', { name: '‹ Products' }).click();
  await search.fill('GlAss');
  await search.press('Enter');
  await expect(finder).toContainText('Venetian glass');
  await expect(rows.first()).toContainText('Campalto');
  await expect(rows.first()).toContainText(/Stock · (plenty|low|scarce)/);
  await expect(rows).toHaveCount(8);
  const first = await nearestFirst(rows);
  await page.screenshot({ path: 'lab-captures/preprod/market/glass.png' });
  await finder.getByRole('button', { name: 'Next ports' }).click();
  await expect(finder).toContainText('9–16');
  expect((await nearestFirst(rows))[0]).toBeGreaterThan(first.at(-1)!);
  await finder.getByLabel('Trading role').selectOption('Importer');
  await expect(finder).toContainText('1–8');
  await expect(rows.filter({ hasText: 'Exporter' })).toHaveCount(0);
  await nearestFirst(rows);
  await finder.getByLabel('Trading role').selectOption('');
  await finder.getByLabel('Filter product ports').fill('Marghera');
  await expect(rows).toHaveCount(1);
  await rows.getByRole('button', { name: 'Compare resale at Marghera' }).click();
  const glass = market.getByTestId('market-glass');
  await expect(glass).toBeFocused();
  await expect(glass).toContainText(/Marghera · [+-]?\d+\.\d\d silver/);
  await page.setViewportSize({ width: 390, height: 844 });
  await market.getByRole('button', { name: 'Find ports for Grain' }).click();
  await expect(rows.first()).toContainText('Campalto');
  await expect(rows.first()).toContainText(/Room · (plenty|low|scarce)/);
  await expect(rows.first()).toBeInViewport({ ratio: 1 });
  await expect(finder.getByRole('button', { name: 'Next ports' })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'lab-captures/preprod/market/grain-phone.png' });
  expect(await market.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await finder.getByRole('button', { name: 'Next ports' }).click();
  await expect(finder).toContainText('9–16');
  await nearestFirst(rows);
  await finder.getByLabel('Filter product ports').fill('Marghera');
  await finder.getByRole('button', { name: 'Show Marghera on chart' }).click();
  await expect(atlas.locator('.details strong')).toHaveText('Marghera · IT');
  await expect(atlas.getByRole('button', { name: 'Plot approach' })).toBeVisible();

  await atlas.getByRole('button', { name: 'Market', exact: true }).click();
  const remote = market.getByTestId('market-grain');
  await expect(remote).toContainText(/Stock · (plenty|low|scarce) · Room · (plenty|low|scarce)/);
  await expect(remote).not.toContainText(/\d+ in stock/);
  await expect(remote.getByRole('button', { name: 'Max buy' })).toHaveCount(0);
  await expect(remote.getByRole('button', { name: 'Buy Grain' })).toBeDisabled();
  await remote.getByRole('button', { name: 'Find ports for Grain' }).click();
  await expect(rows.first()).toContainText(/Stock · (plenty|low|scarce)/);

  // Another trade empties the Venice stall. A visible search refreshes without losing its filter.
  const townFilter = finder.getByLabel('Filter product ports');
  await townFilter.fill('Venice');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Stock · plenty');
  await page.evaluate(() => {
    localStorage.setItem(
      'maestrale.solo.trade.v1',
      JSON.stringify({
        purse: 30000,
        hold: {},
        markets: { 'gn-3164603/grain': { units: 0, tick: Math.floor(Date.now() / 1800000) } },
      }),
    );
  });
  await page.clock.fastForward(61000);
  await expect(rows.first()).toContainText('Stock · scarce');
  // The posted price follows the live stock: an empty stall quotes the top of the curve.
  await expect(rows.first()).toContainText('Buy 2.20');
  await expect(townFilter).toHaveValue('Venice');
});
