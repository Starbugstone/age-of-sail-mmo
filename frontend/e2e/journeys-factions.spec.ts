import { expectCrewGreeting } from './support/hails';
import { expect, test } from './support/lab';

test.use({ viewport: { width: 1100, height: 720 } });

test('a merchant captain can hail a hostile pirate, report the ship and keep the reward after reload', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Date.now = () => Date.UTC(2026, 11, 13, 12, 22, 45);
  });
  await page.goto('/?quality=low');
  const nearby = page.getByRole('button', { name: /Nearby ships.*Pirates/ });
  const dialog = page.getByRole('dialog', { name: 'Nearby ships' });
  const standing = dialog.getByRole('region', { name: 'Your faction' });
  const confirm = dialog.getByRole('button', { name: 'Confirm signal' });
  await nearby.click({ timeout: 120000 });
  await expect(dialog).not.toContainText('Challenging you');
  await expect(standing).toContainText('Merchants · Neutral');
  await dialog.getByRole('button', { name: /^Pirates ·/ }).click();
  await dialog
    .getByRole('button', { name: /NPC · Pirates/ })
    .first()
    .click();
  await dialog.getByRole('button', { name: 'Hail', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('guild');
  await expect(dialog).toContainText('Hostile · Refuses trade information');
  await expect(dialog.getByRole('button', { name: 'Ask about trade' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /Sell convoy route/ })).toHaveCount(0);
  await expect(dialog).not.toContainText('Patrol ·');
  await dialog.getByRole('button', { name: /Report pirate/ }).click();
  await expect(dialog).toContainText('New standing · Merchants · Neutral · +15');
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

test('demanding tribute reverses both crews’ responses while the dialog is open', async ({ page }) => {
  await page.addInitScript(() => {
    Date.now = () => Date.UTC(2026, 11, 13, 12);
  });
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: /Nearby ships.*Pirates/ }).click({ timeout: 120000 });
  const dialog = page.getByRole('dialog', { name: 'Nearby ships' });
  const trade = dialog.getByRole('button', { name: 'Ask about trade' });
  const hail = dialog.getByRole('button', { name: 'Hail', exact: true });
  const reply = dialog.getByRole('status');
  await dialog
    .getByRole('button', { name: /NPC · Merchants/ })
    .first()
    .click();
  await trade.click();
  await expect(reply).toContainText('prices');
  await dialog.getByRole('button', { name: /Demand tribute/ }).click();
  await dialog.getByRole('button', { name: 'Confirm signal' }).click();
  await expect(dialog.getByRole('region', { name: 'Your faction' })).toContainText('Pirates');
  await expect(reply).not.toContainText('prices');
  await expect(trade).toHaveCount(0);
  await expect(dialog).not.toContainText('Passage ·');
  await expect(dialog.getByRole('button', { name: /Signal safe passage/ })).toHaveCount(0);
  await hail.click();
  await expect(reply).toContainText(/Thieves|[Pp]irate|Sheer off|black flag/);
  await dialog
    .getByRole('button', { name: /NPC · Pirates/ })
    .first()
    .click();
  await hail.click();
  await expectCrewGreeting(dialog);
  await trade.click();
  await expect(reply).toContainText('prices');
  await expect(dialog.getByRole('button', { name: /Sell convoy route/ })).toBeVisible();
});

test('an offshore raider challenges the solo captain at the helm and in Nearby ships', async ({ page }) => {
  await page.addInitScript(() => {
    Date.now = () => Date.UTC(2026, 11, 13, 12);
    localStorage.setItem(
      'maestrale.mediterranean.solo.v1',
      JSON.stringify({ pos: { x: 110122, z: -209138 }, headingRad: 0 }),
    );
  });
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: /Bloody Viper of Marseille challenges you/ }).click({ timeout: 120000 });
  await expect(page.getByRole('dialog', { name: 'Nearby ships' })).toContainText('Armed · Challenging you');
});
