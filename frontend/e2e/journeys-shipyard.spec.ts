import { expect, test } from './support/lab';

test.use({ viewport: { width: 1100, height: 720 } });
test('a solo captain refits the brig in Venice, boards it, and keeps refits and paired guns after reload', async ({
  page,
}) => {
  // Two sea and town loads with software WebGL on a shared runner.
  test.setTimeout(9 * 60_000);
  const yard = page.getByRole('dialog', { name: 'shipyard' });
  const dock = async () => {
    await page.getByRole('button', { name: 'Dock at Venice' }).click({ timeout: 60000 });
    await page.getByTestId('port-shipyard').click({ timeout: 60000 });
    await expect(yard).toBeVisible({ timeout: 90000 });
  };
  await page.goto('/?quality=low');
  await dock();
  await expect(page.getByTestId('hud-purse')).toHaveText('300.00');
  await expect(yard).toContainText('2.33 kn → 2.80 kn');
  await expect(yard).toContainText('4.40 s → 3.74 s');
  await page.screenshot({ path: 'lab-captures/shipyard/venice.png' });
  const sweeps = yard.getByRole('button', { name: 'Fit long sweeps · 55.00 silver' });
  await sweeps.click();
  await expect(yard.getByRole('status')).toContainText('Long sweeps fitted for 55.00 silver');
  await expect(page.getByTestId('hud-purse')).toHaveText('245.00');
  await expect(sweeps).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => yard.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: 'lab-captures/shipyard/venice-phone.png' });
  await yard.getByRole('button', { name: 'Fit light canvas · 85.00 silver' }).click();
  await expect(yard.getByRole('status')).toContainText('Light canvas fitted for 85.00 silver');
  await expect(page.getByTestId('hud-purse')).toHaveText('160.00');
  await yard.getByRole('button', { name: 'Fit 4-pounder pair · 64.00 silver' }).click();
  await expect(yard.getByTestId('gun-stations')).toContainText('1 / 3 pairs · 6 / 20 gunners · 1,440 kg fitted');
  await expect(page.getByTestId('hud-purse')).toHaveText('96.00');
  await expect.poll(() => yard.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await yard.getByRole('button', { name: 'Back to town' }).click();
  await page.getByTestId('port-board').click();
  await expect(page.getByText('Fitted · Long sweeps · Light canvas')).toBeVisible({ timeout: 90000 });
  await page.getByRole('button', { name: 'Undock' }).click();
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.reload();
  await dock();
  await expect(page.getByTestId('hud-purse')).toHaveText('96.00');
  await expect(yard.getByTestId('gun-stations')).toContainText('1 / 3 pairs · 6 / 20 gunners · 1,440 kg fitted');
  await expect(yard.getByText('✓ Fitted')).toHaveCount(2);
  await expect(yard.getByRole('button', { name: /^Fit (long sweeps|light canvas)/ })).toHaveCount(0);
  await page.screenshot({ path: 'lab-captures/shipyard/venice-fitted.png' });
});
