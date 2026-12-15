import { expect, test } from './support/lab';

test.use({ viewport: { width: 1100, height: 720 } });

test('a solo captain can review a pirate offer, report the ship and keep the reward after reload', async ({ page }) => {
  await page.addInitScript(() => {
    Date.now = () => Date.UTC(2026, 11, 13, 12);
  });
  await page.goto('/?quality=low');
  const nearby = page.getByRole('button', { name: /Nearby ships.*Pirates/ });
  const dialog = page.getByRole('dialog', { name: 'Nearby ships' });
  const standing = dialog.getByRole('region', { name: 'Your faction' });
  const confirm = dialog.getByRole('button', { name: 'Confirm signal' });
  await nearby.click({ timeout: 120000 });
  await expect(standing).toContainText('Merchants · Neutral');
  await dialog.getByRole('button', { name: /^Pirates ·/ }).click();
  await dialog
    .getByRole('button', { name: /NPC · Pirates/ })
    .first()
    .click();
  await dialog.getByRole('button', { name: /Sell convoy route/ }).click();
  await expect(dialog).toContainText('New standing · Pirates · -10');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(standing).toContainText('6 paid signals');
  await dialog.getByRole('button', { name: /Report pirate/ }).click();
  await confirm.click();
  await expect(dialog.getByRole('alert')).toContainText('+15 reputation · 3.00 silver');
  await expect(dialog.getByRole('button', { name: /Report pirate/ })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Inventory' }).click();
  await expect(page.getByRole('dialog', { name: 'Inventory' })).toContainText('303.00 silver');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole('button', { name: 'Sailing menu' }).click({ timeout: 120000 });
  await nearby.click({ timeout: 120000 });
  await expect(standing).toContainText('+15 reputation');
  await expect(standing).toContainText('5 paid signals');
  await dialog.getByRole('button', { name: /^Merchants ·/ }).click();
  await dialog
    .getByRole('button', { name: /NPC · Merchants/ })
    .first()
    .click();
  await expect(dialog.getByRole('button', { name: /Demand tribute/ })).toBeDisabled();
  await expect.poll(() => dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});
