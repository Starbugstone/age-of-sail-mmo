import { test, expect } from './support/lab';

test.use({ viewport: { width: 980, height: 600 } });
test('Mediterranean routing from the minimap and atlas reaches the helm', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-13T11:00:00Z'));
  const relief = page.waitForResponse((r) => r.url().endsWith('/relief/N45E012.bin') && r.ok(), { timeout: 110000 });
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Visit Venice' }).waitFor({ timeout: 80000 });
  await relief;
  await expect(page.locator('.location')).toContainText('Daylight');
  await page.screenshot({ path: 'lab-captures/atlas/venice-day.png' });
  await page.clock.setFixedTime(new Date('2026-12-13T20:00:00Z'));
  await expect(page.locator('.location')).toContainText('Night', { timeout: 20000 });
  await page.screenshot({ path: 'lab-captures/atlas/venice-night.png' });
  const mini = page.getByTestId('minimap').locator('canvas');
  const box = (await mini.boundingBox())!;
  // Open water between Venice and the Lido, on the north-up 3.4 km inset.
  await mini.click({ position: { x: box.width * (0.5 + 942 / 3400), y: box.height / 2 + (box.width * 825) / 3400 } });
  const pilot = page.getByText(/Pilot ·/);
  await expect(pilot).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('waypoint-eta')).toHaveText(/Est\. \d+ (s|min)/);
  await page.keyboard.press('m');
  await expect(page.getByTestId('active-eta')).toContainText(/\d+ (s|min) remaining/);
  await page.keyboard.press('m');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(pilot).toBeHidden();
  await page.keyboard.press('m');
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  await atlas.getByRole('button', { name: 'Find ship', exact: true }).click();
  const map = atlas.locator('.chart canvas');
  const rect = (await map.boundingBox())!;
  await map.click({
    position: { x: rect.width * (0.5 + 942 / 12000), y: rect.height / 2 + (825 * rect.width) / 12000 },
  });
  await expect(pilot).toBeVisible({ timeout: 15000 });
});
