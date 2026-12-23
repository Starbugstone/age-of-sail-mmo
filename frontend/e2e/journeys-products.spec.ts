import type { Locator } from '@playwright/test';
import { seedMarketBook } from './support/book';
import { expect, test } from './support/lab';

async function nearestFirst(rows: Locator) {
  const ranges = await rows.evaluateAll((items) => items.map((item) => Number(item.getAttribute('data-metres'))));
  expect(ranges.length).toBeGreaterThan(1);
  expect(ranges).toEqual([...ranges].sort((a, b) => a - b));
  return ranges;
}

test('look up a cargo by product, page through the nearest buyers and compare resale on the order slip', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-03-21T09:05:00Z') });
  await page.setViewportSize({ width: 1120, height: 720 });
  await page.goto('/?quality=low');
  await expect(page.getByRole('button', { name: 'Dock at Venice' })).toBeVisible({ timeout: 240000 });
  await seedMarketBook(page, { named: ['Sète'] });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Dock at Venice' })).toBeVisible({ timeout: 240000 });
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
  await atlas.getByRole('button', { name: 'Market prices' }).click();
  const market = atlas.getByRole('region', { name: 'Local market' });
  const slip = market.getByRole('complementary', { name: 'Order slip' });
  // Every good is ranked by its best buyer; the slip lists the lead buyers and "Other port…" by name.
  await market.getByTestId('market-grain').click();
  await expect(market.getByTestId('market-grain')).toHaveAttribute('aria-selected', 'true');
  await slip.getByRole('radio', { name: /Other port/ }).check();
  const other = slip.getByRole('searchbox', { name: 'Find another port' });
  await other.fill('sete');
  await slip.getByRole('button', { name: /^Sète · FR/ }).click();
  await expect(slip.getByRole('radio', { name: /Sète/ })).toBeChecked();
  await expect(slip).toContainText(/Sells at Sète for about\s*\d+\.\d\d/);
  await expect(slip).toContainText(/Profit per trip\s*[+−±]\d+\.\d\d/);
  await market.getByRole('tab', { name: 'Find ports' }).click();
  const finder = market.getByRole('region', { name: 'Find a product' });
  const search = finder.getByRole('searchbox', { name: 'Search products' });
  await expect(search).toBeFocused();
  await expect(finder.getByRole('button')).toHaveCount(25);
  await page.screenshot({ path: 'lab-captures/preprod/market/products.png' });
  await search.fill('unknown');
  await expect(finder).toContainText('No matching products');
  await search.fill('pepper');
  await finder.getByRole('button', { name: 'Pepper and spices' }).click();
  await expect(finder).toContainText('Not traded here');
  const sorts = finder.getByRole('group', { name: 'Sort ports' });
  const sort = (name: string) => sorts.getByRole('button', { name: 'Sort by ' + name });
  await expect(sort('nearest first')).toHaveAttribute('aria-pressed', 'true');
  await expect(sort('best gain over the local buy price first')).toBeDisabled();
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
  await sort('lowest buy price first').click();
  await expect(finder).toContainText('1–8');
  const values = async (selector: string) => {
    const cells = rows.locator(selector);
    await expect(cells).toHaveCount(8);
    return (await cells.allTextContents()).map((text) => Number(text.match(/[+-]?\d+\.\d+/)?.[0]));
  };
  const cheapest = await values('.buy strong');
  await finder.getByRole('button', { name: 'Next ports' }).click();
  const buys = [...cheapest, ...(await values('.buy strong'))];
  expect(buys).toEqual([...buys].sort((a, b) => a - b));
  await sort('highest sell price first').click();
  const sells = await values('.sell strong');
  expect(sells).toEqual([...sells].sort((a, b) => b - a));
  await sort('best gain over the local buy price first').click();
  const localBuy = Number((await finder.locator('.origin').innerText()).match(/Buy (\d+\.\d+)/)?.[1]);
  expect(await values('.gain')).toEqual(sells.map((sell) => Number((sell - localBuy).toFixed(2))));
  await expect(rows.first()).toContainText('vs here');
  await sort('nearest first').click();
  expect(await nearestFirst(rows)).toEqual(first);
  await finder.getByLabel('Trading role').selectOption('Importer');
  await expect(finder).toContainText('1–8');
  await expect(rows.filter({ hasText: 'Exporter' })).toHaveCount(0);
  await nearestFirst(rows);
  await finder.getByLabel('Trading role').selectOption('');
  await finder.getByLabel('Filter product ports').fill('Marghera');
  await expect(rows).toHaveCount(1);
  await rows.getByRole('button', { name: 'Compare resale at Marghera' }).click();
  // Compare returns to the trade desk with the good selected and Marghera as the destination.
  const glass = market.getByTestId('market-glass');
  await expect(glass).toHaveAttribute('aria-selected', 'true');
  await expect(slip.getByRole('radio', { name: /Marghera/ })).toBeChecked();
  await expect(slip).toContainText(/Sells at Marghera for about\s*\d+\.\d\d/);
  await page.setViewportSize({ width: 390, height: 844 });
  // On a phone tapping a row opens the full order sheet directly, including links and details.
  await market.getByTestId('market-grain').click();
  await market.getByRole('button', { name: 'Find ports for Grain' }).click();
  await expect(rows.first()).toContainText('Campalto');
  await expect(rows.first()).toContainText(/Room · (plenty|low|scarce)/);
  await expect(rows.first()).toBeInViewport({ ratio: 1 });
  await expect(sorts).toBeInViewport({ ratio: 1 });
  await expect(finder.getByRole('button', { name: 'Next ports' })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'lab-captures/preprod/market/grain-phone.png' });
  expect(await market.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await finder.getByRole('button', { name: 'Next ports' }).click();
  await expect(finder).toContainText('9–16');
  await nearestFirst(rows);
  await finder.getByLabel('Filter product ports').fill('Marghera');
  await finder.getByRole('button', { name: 'Show Marghera on chart' }).click();
  await expect(atlas.locator('.details strong')).toHaveText('Marghera');
  await expect(atlas.getByRole('button', { name: 'Set course', exact: true })).toBeVisible();

  await atlas.getByRole('button', { name: 'Market prices' }).click();
  const remote = market.getByTestId('market-grain');
  await expect(remote).toContainText(/(Plenty in stock|Low stock|Scarce stock)/);
  await expect(remote).not.toContainText(/\d+ in stock/);
  await remote.click();
  await expect(market.getByRole('button', { name: 'Buy Grain' })).toHaveCount(0);
  await expect(market.getByText('Trading opens at the quay.')).toBeVisible();
  await expect(market.getByText('Trading opens at the quay.')).toBeInViewport();
  await market.getByRole('button', { name: 'Find ports for Grain' }).click();
  await expect(rows.first()).toContainText(/Stock · (plenty|low|scarce)/);

  // Another trade empties the Venice stall. Away from the quay the captain keeps the prices they saw
  // there: a visible search refreshes their age without losing its filter.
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
  await expect(rows.first()).toContainText(/[1-9] min ago · seen in port/);
  await expect(rows.first()).toContainText('Stock · plenty');
  await expect(townFilter).toHaveValue('Venice');
});
