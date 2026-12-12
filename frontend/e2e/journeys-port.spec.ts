import { walkToService, boardShip } from './support/port';
import { expect, lab, labState, openLab, test } from './support/lab';

const velastra = { x: 125, z: 43, headingDeg: 90 };
const torre = { x: 2123, z: -1395, headingDeg: 180 };

test('inventory: split, store, reload, withdraw at the other port and merge stacks', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLab(page, { quality: 'low', paused: 1 });
  await lab(page, 'setPose', velastra);
  await lab(page, 'dock');
  await lab(page, 'trade', { side: 'buy', commodityId: 'olive-oil', quantity: 100 });
  await page.keyboard.press('i');
  const dialog = page.getByRole('dialog', { name: 'Inventory' });
  const hold = dialog.getByRole('region', { name: 'Ship’s hold' });
  const store = dialog.getByRole('region', { name: 'Entrepôt' });
  await expect(hold.getByRole('button')).toHaveText(['64', '36']);
  await expect(store).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Go ashore' }).click();
  await walkToService(page, 'inventory');
  await hold.getByRole('button').first().click();
  await dialog.getByLabel('Transfer quantity').fill('65');
  await expect(dialog.getByRole('button', { name: 'Deposit' })).toBeDisabled();
  await dialog.getByLabel('Transfer quantity').fill('17');
  await dialog.getByRole('button', { name: 'Deposit' }).click();
  await expect(hold.getByRole('button')).toHaveText(['64', '19']);
  await expect(store.getByRole('button')).toHaveText('17');
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await boardShip(page);
  await lab(page, 'undock');
  await page.getByRole('button', { name: /Inventory I/ }).click();
  await expect(dialog).toContainText('Visit the entrepôt');
  await expect(store).toHaveCount(0);
  await page.keyboard.press('Escape');
  await lab(page, 'setPose', torre);
  await lab(page, 'dock');
  await openLab(page, { quality: 'low', paused: 1 });
  await page.getByRole('button', { name: 'Go ashore' }).click();
  await walkToService(page, 'inventory');
  await expect(dialog).toContainText('Torre Grigia');
  await store.getByRole('button').click();
  await dialog.getByRole('button', { name: 'Withdraw' }).click();
  await expect(hold.getByRole('button')).toHaveText(['64', '36']);
  await expect(store.getByRole('button')).toHaveCount(0);
  expect((await labState(page)).trade).toMatchObject({
    hold: { usedKg: 6000 },
    captain: { oilUnits: 100 },
    wallet: { minor: 12000 },
  });
});

test('Velastra: customise, visit the entrepôt, resume on foot and return to the same ship', async ({ page }) => {
  await page.setViewportSize({ width: 880, height: 550 });
  await openLab(page, { quality: 'low', paused: 1 });
  await lab(page, 'setPose', velastra);
  await lab(page, 'dock');
  await lab(page, 'trade', { side: 'buy', commodityId: 'timber', quantity: 35 });
  const ashore = page.getByRole('button', { name: 'Go ashore' });
  await ashore.click();
  const port = page.getByTestId('walkable-port');
  const customise = port.getByRole('button', { name: 'Customise' });
  await customise.click();
  await page.getByRole('button', { name: 'Coat · Juniper' }).click();
  await page.getByLabel('Tricorne').uncheck();
  await page.getByRole('button', { name: 'Save appearance' }).click();
  await page.getByTestId('port-inventory').click();
  const dialog = page.getByRole('dialog', { name: 'Inventory' });
  await expect(dialog).toBeVisible({ timeout: 90000 });
  await dialog.getByRole('button', { name: /Timber, 32/ }).click();
  await dialog.getByRole('button', { name: 'Deposit' }).click();
  await page.keyboard.press('Escape');
  const before = await labState(page);
  expect(before.ui.ashore).toMatchObject({ x: -4, z: 5.5 });
  await page.reload();
  await expect(customise).toBeVisible({ timeout: 60000 });
  expect((await labState(page)).ui.ashore).toEqual(before.ui.ashore);
  await customise.click();
  await expect(page.getByRole('button', { name: 'Coat · Juniper' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Tricorne')).not.toBeChecked();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByTestId('port-board').click();
  await expect(ashore).toBeVisible({ timeout: 90000 });
  await lab(page, 'nextFrames', 2);
  expect((await labState(page)).trade).toMatchObject({
    docked: { settlementId: 'velastra' },
    hold: { usedKg: 360 },
    entrepot: { timber: 32 },
  });
  await ashore.click();
  await page.getByTestId('port-board').click();
  await expect(port).toHaveCount(0);
  await page.getByRole('button', { name: 'Undock' }).click();
  expect((await labState(page)).trade?.docked).toBeNull();
});

test('Torre Grigia: the tavern is busier after dark and sound follows the captain back aboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLab(page, { quality: 'low', paused: 1, hour: 22 });
  await lab(page, 'setPose', torre);
  await page.getByRole('button', { name: 'Dock at Torre Grigia' }).click();
  const sound = page.getByRole('button', { name: 'Town sound' });
  const mix = async () => (await lab(page, 'inspect')).audio;
  await expect.poll(async () => (await mix()).marketLevel, { timeout: 30000 }).toBeGreaterThan(0);
  const quay = await mix();
  await sound.click();
  expect((await mix()).muted).toBe(true);
  await sound.click();
  expect((await mix()).muted).toBe(false);
  await page.getByTestId('port-tavern').click();
  const tavern = page.getByRole('dialog', { name: 'The Salt Bell' });
  await expect(tavern).toBeVisible({ timeout: 90000 });
  expect((await mix()).marketLevel).toBeGreaterThan(quay.marketLevel);
  expect((await mix()).gullRate).toBeLessThan(quay.gullRate);
  await page.keyboard.press('Escape');
  await boardShip(page);
  expect((await mix()).marketLevel).toBe(0);
});
