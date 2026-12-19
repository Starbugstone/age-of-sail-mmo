import { expect, test } from './support/lab';
test.use({ viewport: { width: 920, height: 560 } });
test('the game starts off Venice and responds to the helm', { tag: '@quick' }, async ({ page }) => {
  const landmark = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/campanile.glb') && r.ok(), {
    timeout: 60000,
  });
  await page.goto('/?quality=low');
  expect(new URL((await landmark).url()).searchParams.get('v')).toMatch(/^[a-f0-9]{16}$/);
  await expect(page.getByRole('button', { name: 'Dock at Venice' })).toBeVisible({ timeout: 60000 });
  await expect(page.locator('canvas#renderCanvas')).toBeVisible();
  await expect(page.getByTestId('minimap')).toBeVisible();
  await page.keyboard.press('w');
  await expect(page.getByTestId('sail-setting')).toHaveText('reefed', { timeout: 20000 });
  await expect(page.getByTestId('hud-speed')).not.toHaveText('0.0 kn', { timeout: 20000 });
  await page.keyboard.press('m');
  await expect(page.getByRole('button', { name: 'Find ship' })).toBeVisible({ timeout: 20000 });
  await page.screenshot({ path: 'lab-captures/smoke/mediterranean-chart.png' });
});
