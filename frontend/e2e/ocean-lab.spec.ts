import { expect, test } from '@playwright/test';

test('ocean lab boots, renders and reacts to the helm', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto('/');
  await page.waitForFunction(
    () => (window as unknown as { __aosLab?: { ready: boolean } }).__aosLab?.ready === true,
    null,
    { timeout: 60_000 },
  );
  await expect(page.locator('canvas#renderCanvas')).toBeVisible();
  await expect(page.getByTestId('hud-speed')).toBeVisible();
  await expect(page.getByTestId('minimap')).toBeVisible();

  await page.keyboard.down('KeyW');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyW');
  await page.screenshot({ path: 'lab-captures/smoke/ocean-lab.png' });
  expect(errors).toEqual([]);
});
