import { test, expect } from './support/lab';
test.use({ viewport: { width: 980, height: 600 } });
test('visit the visible town, plot an approach and start another solo voyage', async ({ page }) => {
  await page.goto('/?quality=low');
  const visit = page.getByRole('button', { name: 'Visit Venice' });
  await visit.click({ timeout: 60000 });
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  await expect(atlas.getByText(/Sea approach/)).toBeVisible({ timeout: 60000 });
  await atlas.getByRole('button', { name: 'Go ashore' }).click();
  await expect(atlas.getByLabel('Venice on foot')).toBeVisible();
  await page.keyboard.down('w');
  await page.screenshot({ path: 'lab-captures/atlas/walk.png' });
  await page.keyboard.up('w');
  await atlas.getByRole('button', { name: /‹ Map/ }).click();
  await atlas.getByRole('button', { name: 'Fit' }).click();
  const chart = atlas.locator('.chart canvas');
  await expect
    .poll(
      () =>
        chart.evaluate(
          (el: HTMLCanvasElement) => el.width > 300 && el.getContext('2d')!.getImageData(80, 80, 1, 1).data[3],
        ),
      { timeout: 60000 },
    )
    .toBe(255);
  await page.screenshot({ path: 'lab-captures/atlas/map.png' });
  const search = atlas.getByRole('searchbox');
  await search.fill('Piraeus');
  await search.press('Enter');
  await expect(atlas.locator('.details strong')).toHaveText('Athens (Piraeus) · GR');
  await atlas.getByRole('button', { name: 'Market', exact: true }).click();
  await expect(atlas.getByRole('button', { name: 'Buy Grain' })).toBeDisabled();
  await atlas.getByRole('button', { name: '‹ Map' }).click();
  await search.fill('Venice');
  await search.press('Enter');
  await atlas.getByRole('button', { name: 'Market', exact: true }).click();
  await atlas.getByLabel('Lot').selectOption('5');
  await atlas.getByRole('button', { name: 'Buy Grain' }).click();
  await expect(atlas.getByRole('status')).toContainText('Bought 5 × Grain for 9.32 silver');
  await atlas.getByRole('button', { name: 'Sell Grain' }).click();
  await expect(atlas.getByRole('status')).toContainText('Sold 5 × Grain for 8.40 silver');
  await atlas.getByRole('button', { name: '‹ Map' }).click();
  await search.fill('Constantinople');
  await search.press('Enter');
  await atlas.getByRole('button', { name: 'Plot approach' }).click();
  await expect(page.getByText(/Pilot ·/)).toBeVisible({ timeout: 20000 });
  await page.keyboard.press('m');
  await search.fill('Constantinople');
  await search.press('Enter');
  await atlas.getByRole('button', { name: 'Start solo here' }).click({ timeout: 60000 });
  await expect(page.getByRole('button', { name: 'Visit Istanbul' })).toBeVisible({ timeout: 60000 });
  await expect(page.getByText('Hagia Sophia')).toBeVisible();
});
