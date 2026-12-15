import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from './support/lab';
test.use({ viewport: { width: 980, height: 600 } });
test('visit the visible town, plot an approach and start another solo voyage', async ({ page }) => {
  await page.goto('/?quality=low');
  const visit = page.getByRole('button', { name: 'Dock at Venice' });
  await expect(visit).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('hud-heading')).toHaveText('Heading 315° NW');
  await expect(page.getByTestId('hud-wind')).toContainText('Wind from 052° NE');
  await expect(page.getByTestId('compass-wind-arrow')).toHaveAttribute('transform', /^rotate\(-127\./);
  await expect(page.getByRole('combobox', { name: 'Graphics quality' })).toHaveCount(0);
  const settings = page.getByRole('button', { name: 'Sailing menu' });
  await settings.click();
  const menu = page.getByRole('dialog', { name: 'Sailing menu' });
  const quality = menu.getByLabel('Graphics quality');
  await expect(quality).toHaveValue('low');
  await expect(menu.locator('#recommendation')).toContainText(/low|medium|high/i);
  await quality.selectOption('auto');
  await menu.getByLabel('Mute sound').check();
  await page.keyboard.press('Escape');
  await expect(settings).toBeFocused();
  await settings.press('Enter');
  await expect(quality).toHaveValue('auto');
  await expect(menu.getByLabel('Mute sound')).toBeChecked();
  await quality.selectOption('low');
  await menu.getByRole('button', { name: 'Done' }).click();
  await visit.click({ timeout: 60000 });
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  await expect(page.getByLabel('Venice on foot')).toBeVisible({ timeout: 60000 });
  await page.getByRole('button', { name: 'Customise' }).click();
  await page.getByRole('button', { name: 'Coat · Juniper' }).click();
  await page.getByRole('button', { name: 'Save appearance' }).click();
  await expect(page.locator('canvas[data-captain-ready="true"]')).toBeVisible({ timeout: 60000 });
  await page.keyboard.down('w');
  await page.screenshot({ path: 'lab-captures/atlas/walk.png' });
  await page.keyboard.up('w');
  await page.getByTestId('port-tavern').click();
  await expect(page.getByRole('dialog')).toContainText('Tavern', { timeout: 90000 });
  await page.getByRole('button', { name: 'Back to town' }).click();
  await page.getByTestId('port-board').click();
  await page.getByRole('button', { name: 'Undock' }).click({ timeout: 90000 });
  await page.keyboard.press('m');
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
  await atlas.getByRole('spinbutton', { name: 'Quantity of Grain' }).fill('5');
  await atlas.getByRole('button', { name: 'Buy Grain' }).click();
  await expect(atlas.getByRole('status')).toContainText('Bought 5 × Grain for 9.30 silver (avg 1.86)');
  // Selling the same sacks back crosses the same stock: only the spread is lost.
  await atlas.getByRole('button', { name: 'Sell Grain' }).click();
  await expect(atlas.getByRole('status')).toContainText('Sold 5 × Grain for 8.41 silver');
  await atlas.getByRole('button', { name: '‹ Map' }).click();
  await search.fill('Constantinople');
  await search.press('Enter');
  await atlas.getByRole('button', { name: 'Plot approach' }).click();
  await expect(atlas.getByTestId('active-eta')).toBeVisible({ timeout: 30000 });
  await atlas.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByText(/Pilot ·/)).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('compass-waypoint')).toBeVisible();
  await page.keyboard.press('m');
  await search.fill('Constantinople');
  await search.press('Enter');
  await atlas.getByRole('button', { name: 'Start solo here' }).click({ timeout: 60000 });
  await expect(page.getByRole('button', { name: 'Dock at Istanbul' })).toBeVisible({ timeout: 60000 });
  await settings.click();
  await expect(page.getByText('Hagia Sophia')).toBeVisible();
});

test('fishing zones stay visible across zoom levels and plot the marked water', async ({ page }) => {
  await page.goto('/?quality=low');
  await expect(page.getByRole('button', { name: 'Dock at Venice' })).toBeVisible({ timeout: 60000 });
  await page.keyboard.press('m');
  const chart = page.getByRole('region', { name: 'Mediterranean atlas' });
  const layer = chart.getByRole('button', { name: 'Fishing zones' });
  const ground = chart.getByRole('button', { name: /Plot fishing ground near Venice/ });
  await expect(ground).toBeVisible({ timeout: 30000 });
  await page.screenshot({ path: 'lab-captures/atlas/fishing-local.png' });
  await chart.getByRole('button', { name: 'Fit' }).click();
  const group = chart.getByRole('button', { name: /Zoom to \d+ fishing grounds/ }).first();
  await expect(group).toBeVisible();
  await page.screenshot({ path: 'lab-captures/atlas/fishing-overview.png' });
  await group.click();
  await expect(chart.getByTestId('active-eta')).toHaveCount(0);
  await layer.click();
  await expect(chart.locator('.fish-mark')).toHaveCount(0);
  await chart.getByRole('button', { name: 'Find nearest fishing ground' }).click();
  await expect(layer).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(ground).toBeVisible();
  await page.screenshot({ path: 'lab-captures/atlas/fishing-phone.png' });
  await ground.click();
  await expect(chart.getByTestId('active-eta')).toBeVisible({ timeout: 30000 });
});

test('fishing spots draw swimming tuna schools in the water', async ({ page }) => {
  const banks = JSON.parse(
    readFileSync(path.resolve('../shared/data/world/mediterranean/banks.json'), 'utf8'),
  ) as Record<string, { x: number; z: number }[]>;
  const today = Math.floor(Date.now() / 86400000);
  const points = banks['gn-3164603']!;
  const bank = points[today % points.length]!;
  await page.addInitScript((pos) => {
    window.localStorage.setItem('maestrale.mediterranean.solo.v1', JSON.stringify({ pos, headingRad: 0 }));
  }, bank);
  await page.goto('/?quality=medium');
  await expect(page.getByText('Slow below 1 kn, then anchor to fish.')).toBeVisible({ timeout: 60000 });
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const w = window as unknown as {
            __maestrale?: {
              inspect(): {
                groundFish: {
                  groundId: string;
                  speciesId: string;
                  form: string;
                  schools: number;
                  fish: number;
                  visibility: number;
                  nearestM: number;
                }[];
              };
            };
          };
          return w.__maestrale?.inspect().groundFish ?? [];
        }),
      { timeout: 30000 },
    )
    .toEqual([
      expect.objectContaining({
        groundId: `gn-3164603:${today}`,
        speciesId: 'bluefin-tuna',
        form: 'pelagic',
        schools: 6,
      }),
    ]);
  const drawn = await page.evaluate(() => {
    const w = window as unknown as {
      __maestrale?: { inspect(): { groundFish: { fish: number; visibility: number; nearestM: number }[] } };
    };
    return w.__maestrale!.inspect().groundFish[0]!;
  });
  expect(drawn.fish).toBeGreaterThan(40);
  expect(drawn.visibility).toBeGreaterThan(0);
  expect(drawn.nearestM).toBeLessThan(120);
  await page.screenshot({ path: 'lab-captures/atlas/fishing-tuna.png' });
});
