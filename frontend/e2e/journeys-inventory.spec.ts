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
  const inventory = page.getByRole('dialog', { name: 'Inventory' });
  const aboard = inventory.getByRole('region', { name: 'Ship’s hold' });
  const partial = aboard.getByRole('button', { name: 'Grain, 6 of 64, stack 2' });
  await expect(partial).toBeVisible({ timeout: 30000 });
  const box = await partial.boundingBox();
  expect(box!.width).toBeCloseTo(box!.height, 0);
  await partial.click();
  await expect(inventory).toContainText('Paid 1.86 silver per sack on average');
  await expect(inventory.getByRole('button', { name: 'Deposit' })).toHaveCount(0);
  await expect(inventory).toContainText('169.80 silver');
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
  await inventory.getByRole('button', { name: 'Deposit' }).click();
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
  await page.getByRole('button', { name: 'Sailing menu' }).click({ timeout: 90000 });
  await page.getByRole('button', { name: 'Inventory' }).click();
  await aboard.getByRole('button', { name: /Grain, 5 of 64/ }).click();
  await expect(inventory).toContainText('69 aboard');
  await expect(inventory).toContainText('Paid 1.86 silver per sack on average');
  await expect(inventory).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'lab-captures/preprod/inventory/phone.png' });
  await page.keyboard.press('Escape');
  await expect(inventory).toBeHidden();
});
