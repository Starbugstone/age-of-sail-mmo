import { readFileSync } from 'node:fs';
import { test, expect } from './support/lab';

test('inspect cargo under way, split a stack ashore and keep its cost across reload', async ({ page }) => {
  const catalogue = (file: string, key: string) => {
    const data = JSON.parse(readFileSync('../shared/data/economy/' + file + '.json', 'utf8')) as Record<
      string,
      { id: string }[]
    >;
    return data[key]!.map((item) => item.id);
  };
  const goods = [...catalogue('commodities', 'commodities'), ...catalogue('goods', 'goods')];
  const hold = { ...Object.fromEntries(goods.map((id) => [id, 1])), grain: 70, 'fresh-fish': 4 };
  await page.addInitScript((hold) => {
    const key = 'maestrale.solo.trade.v1';
    const cost = { hold: { grain: 13020, 'fresh-fish': 0 }, entrepot: {} };
    if (!localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify({ purse: 16980, hold, cost, markets: {} }));
  }, hold);
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto('/?quality=low');
  const dock = page.getByRole('button', { name: 'Dock at Venice' });
  await expect(dock).toBeVisible({ timeout: 90000 });
  await page.keyboard.press('i');
  // Cargo at sea, the entrepôt ashore: the same squares.
  const inventory = page.getByRole('dialog', { name: /Cargo|Entrepôt/ });
  const aboard = inventory.getByRole('region', { name: 'Ship’s hold' });
  const partial = aboard.getByRole('button', { name: 'Grain, 6 of 64, stack 2' });
  await expect(partial).toBeVisible({ timeout: 30000 });
  const box = await partial.boundingBox();
  expect(box!.width).toBeCloseTo(box!.height, 0);
  await partial.click();
  await expect(inventory).toContainText('Paid 1.86 silver per sack on average');
  await expect(inventory.getByRole('button', { name: 'Deposit' })).toHaveCount(0);
  await expect(page.getByTestId('hud-purse')).toHaveText('169.80');
  await page.screenshot({ path: 'lab-captures/preprod/inventory/hold.png' });
  await aboard.getByRole('button', { name: /Next/ }).click();
  await expect(aboard.getByRole('button', { name: /Chios mastic/ })).toBeVisible();
  await page.screenshot({ path: 'lab-captures/preprod/inventory/regional.png' });
  await page.keyboard.press('i');
  await expect(inventory).toBeHidden();

  await dock.click();
  await page.getByTestId('port-inventory').click({ timeout: 90000 });
  await partial.click({ timeout: 90000 });
  const amount = inventory.getByRole('spinbutton', { name: 'Transfer quantity' });
  await expect(amount).toHaveValue('6');
  await amount.fill('3');
  // A double click is one order, though the rest of the stack is picked again at once. The delay is a hand's:
  // without it the second press lands while the first order is still on its way.
  await inventory.getByRole('button', { name: 'Deposit' }).dblclick({ delay: 120 });
  await expect(inventory.getByRole('status')).toContainText('Stored 3 sacks of grain.');
  const store = inventory.getByRole('region', { name: 'Entrepôt', exact: true });
  await store.getByRole('button', { name: /Grain, 3 of 64/ }).click();
  await expect(inventory).toContainText('Paid 1.86 silver per sack on average');
  await expect(aboard.getByRole('button', { name: 'Next ›' })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'lab-captures/preprod/inventory/transfer.png' });
  await amount.fill('2');
  await inventory.getByRole('button', { name: 'Withdraw' }).click();
  await expect(inventory.getByRole('status')).toContainText('Withdrew 2 sacks of grain.');
  await inventory.getByRole('button', { name: 'Back to town' }).click();
  await page.getByTestId('port-board').click({ timeout: 90000 });
  await page.getByRole('button', { name: 'Undock' }).click({ timeout: 90000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole('button', { name: 'Cargo' }).click({ timeout: 90000 });
  await aboard.getByRole('button', { name: /Grain, 5 of 64/ }).click();
  await expect(inventory).toContainText('69 aboard');
  await expect(inventory).toContainText('Paid 1.86 silver per sack on average');
  await expect(inventory).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'lab-captures/preprod/inventory/phone.png' });
  await page.keyboard.press('Escape');
  await expect(inventory).toBeHidden();
});

test('reads fish with no recorded cost as paid zero, aboard and on the quay', async ({ page }) => {
  await page.addInitScript(() => {
    const key = 'maestrale.solo.trade.v1';
    // A save from before costs were kept: fish aboard, no cost entry for it.
    const cost = { hold: {}, entrepot: {} };
    if (!localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify({ purse: 16980, hold: { 'fresh-fish': 6 }, cost, markets: {} }));
  });
  await page.goto('/?quality=low');
  const dock = page.getByRole('button', { name: 'Dock at Venice' });
  await expect(dock).toBeVisible({ timeout: 90000 });
  await page.keyboard.press('i');
  const inventory = page.getByRole('dialog', { name: 'Cargo' });
  await inventory.getByRole('button', { name: /Fresh fish, 6 of/ }).click({ timeout: 30000 });
  await expect(inventory).toContainText('Paid 0.00 silver per crate · no purchase recorded');
  await page.keyboard.press('i');
  await expect(inventory).toBeHidden();

  await page.getByRole('button', { name: 'Open chart' }).click();
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  const towns = atlas.getByRole('navigation', { name: 'Town directory' }).locator('button[data-metres]');
  await expect(towns.first()).toContainText('Venice');
  await towns.first().click();
  await atlas.getByRole('button', { name: 'Market prices' }).click();
  const market = atlas.getByRole('region', { name: 'Local market' });
  const fish = market.getByTestId('cargo-fresh-fish');
  // Unrecorded cost is never read as paid 0 on the trade desk: the row shows the proceeds, not a profit.
  await expect(fish.getByTestId('paid-hold')).toHaveText('Cost unknown', { timeout: 30000 });
  await expect(fish).toContainText(/\d+\.\d\d here/);
  await expect(fish).not.toContainText(/[+−]\d+\.\d\d here/);
  // The fallback is display-only: the save still records no cost for the fish.
  const read = async () => {
    const saved = await page.evaluate(() => localStorage.getItem('maestrale.solo.trade.v1'));
    return JSON.parse(saved!) as { hold: Record<string, number>; cost: { hold: Record<string, number | null> } };
  };
  expect((await read()).cost.hold['fresh-fish'] ?? null).toBeNull();

  // Buying 2 crates counts the 6 unrecorded ones as paid 0: the 8 average what the 2 cost.
  await fish.click();
  const slip = market.getByRole('complementary', { name: 'Order slip' });
  await expect(slip).toContainText('Cost unknown');
  await slip.getByRole('button', { name: 'Buy · load' }).click();
  await slip.getByRole('spinbutton', { name: 'Quantity of Fresh fish' }).fill('2');
  const buy = slip.getByRole('button', { name: 'Buy Fresh fish', exact: true });
  await expect(buy).toBeEnabled({ timeout: 30000 });
  await expect(buy).toHaveText(/^Buy 2 crates · \d+\.\d\d$/);
  const total = Math.round(Number((await buy.textContent())!.split('·').pop()!.trim()) * 100);
  await buy.click();
  await expect(fish.getByTestId('paid-hold')).toHaveText('Paid ' + (Math.round(total / 8) / 100).toFixed(2) + ' each');
  const after = await read();
  expect(after.hold['fresh-fish']).toBe(8);
  expect(after.cost.hold['fresh-fish']).toBe(total);
});

test('says what a damaged save lost, once, and keeps the rest', async ({ page }) => {
  const key = 'maestrale.solo.trade.v1';
  await page.addInitScript((key) => {
    if (!localStorage.getItem(key + '.damaged-1'))
      localStorage.setItem(key, JSON.stringify({ purse: 16980, hold: [], markets: {} }));
  }, key);
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto('/?quality=low');
  const note = page.getByTestId('save-note');
  const dock = page.getByRole('button', { name: 'Dock at Venice' });
  await expect(dock).toBeVisible({ timeout: 90000 });
  await expect(note).toContainText('could not be read: cargo aboard');
  await expect(page.getByTestId('hud-purse')).toHaveText('169.80');
  await page.screenshot({ path: 'lab-captures/solo-saves/note-desk.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(note).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'lab-captures/solo-saves/note-phone.png' });
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(note).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'lab-captures/solo-saves/note-landscape.png' });
  await note.getByRole('button', { name: 'Got it' }).click();
  await expect(note).toBeHidden();
  expect(await page.evaluate((key) => localStorage.getItem(key + '.damaged-1'), key)).toContain('"hold":[]');
  await page.reload();
  await expect(dock).toBeVisible({ timeout: 90000 });
  await expect(note).toBeHidden();
});
