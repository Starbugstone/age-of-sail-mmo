import { expect, test } from './support/lab';

test.use({
  viewport: { width: 980, height: 600 },
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36',
});

test('graphics settings provide an honest dedicated-GPU setup path', async ({ page }) => {
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Sailing menu' }).click({ timeout: 90000 });
  const menu = page.getByRole('dialog', { name: /^(Menu|Settings)$/ });
  await menu.getByText('Graphics adapter', { exact: true }).click();
  await expect(menu.locator('#adapter')).not.toBeEmpty();
  await menu.getByText('Use NVIDIA or another dedicated GPU', { exact: true }).click();
  await expect(menu.getByRole('link', { name: 'Open Windows graphics settings' })).toHaveAttribute(
    'href',
    'ms-settings:display-advancedgraphics',
  );
  await expect(menu).toContainText('Select Google Chrome');
  await expect(menu).toContainText('Options → High performance');
  await expect(menu).toContainText('the game cannot switch GPUs by name');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(menu.getByRole('link', { name: 'Open Windows graphics settings' })).toBeVisible();
  await expect.poll(() => menu.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: 'lab-captures/celestial-performance/gpu-help.png' });
});
