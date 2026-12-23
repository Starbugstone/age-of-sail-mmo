import type { Page } from '@playwright/test';
import { expect, test } from './support/lab';

// The fleet's faction and the captain's purse stay in sight everywhere
// (docs/navigation-and-hud.md#fleet-standing-and-purse).
const save = (page: Page, purse: number, reputation: number) =>
  page.addInitScript(
    ([purse, reputation]) => {
      Date.now = () => Date.UTC(2026, 11, 13, 12, 22, 45);
      const key = 'maestrale.solo.trade.v1';
      if (localStorage.getItem(key)) return;
      const standing = { sequence: 1, reputation, paid: 0, appliedAtMs: 0, recent: [] };
      localStorage.setItem(key, JSON.stringify({ purse, hold: {}, markets: {}, standing }));
    },
    [purse, reputation] as const,
  );

/** Both values are read, on top of everything, and no control is under them or cut by them. */
async function inSight(page: Page, side: string, purse: string | RegExp) {
  const plate = page.getByTestId('fleet-standing');
  await expect(page.getByTestId('hud-faction')).toHaveText(side);
  await expect(page.getByTestId('hud-purse')).toHaveText(purse);
  await expect(plate).toBeInViewport({ ratio: 1 });
  await expect
    .poll(
      () =>
        plate.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const problems = [];
          for (const x of [r.left + 4, r.x + r.width / 2, r.right - 4])
            if (!el.contains(document.elementFromPoint(x, r.y + r.height / 2))) problems.push('covered at ' + x);
          for (const other of document.querySelectorAll<HTMLElement>('button, a, input, select, h1, h2, .conditions')) {
            if (other === el || !other.checkVisibility({ visibilityProperty: true })) continue;
            const o = other.getBoundingClientRect();
            if (o.right <= r.left || o.left >= r.right || o.bottom <= r.top || o.top >= r.bottom) continue;
            // What lies behind an open window is out of play.
            const top = document.elementFromPoint(o.x + o.width / 2, o.y + o.height / 2);
            if (top && other.contains(top)) problems.push('over ' + (other.ariaLabel ?? other.innerText));
          }
          return problems;
        }),
      // Software WebGL can hold one frame for longer than the default wait.
      { timeout: 60_000 },
    )
    .toEqual([]);
}

const views = [
  { name: 'desktop', use: { viewport: { width: 1600, height: 900 } } },
  { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
];
for (const { name, use } of views)
  test.describe(name, () => {
    test.use(use);

    test('faction and silver stay in sight at sea, on the chart, ashore and in the market', async ({ page }) => {
      test.setTimeout(12 * 60_000);
      await save(page, 30300, 15);
      await page.goto('/?quality=low');
      const press = (label: string | RegExp) =>
        page.getByRole('button', { name: label, exact: true }).first().dispatchEvent('click');
      await expect(page.getByTestId('quick-dock')).toBeVisible({ timeout: 240_000 });
      await inSight(page, 'Merchants', '303.00');
      if (name === 'phone')
        expect((await page.getByTestId('fleet-standing').boundingBox())!.height).toBeGreaterThanOrEqual(44);

      // The panel opens from the keyboard, says whose standing it is, and Escape closes it alone.
      const plate = page.getByTestId('fleet-standing');
      await plate.focus();
      await page.keyboard.press('Enter');
      const panel = page.getByRole('region', { name: 'Standing and purse in detail' });
      await expect(panel).toContainText('every captain shares it');
      await expect(panel).toContainText('Carried by this captain alone');
      await expect(panel).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(plate).toBeFocused();

      await press('Cargo');
      await expect(page.getByRole('dialog', { name: 'Cargo' })).toBeVisible();
      await inSight(page, 'Merchants', '303.00');
      // Over a window, too, the panel closes before the window does.
      await plate.dispatchEvent('click');
      await expect(panel).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(page.getByRole('dialog', { name: 'Cargo' })).toBeVisible();
      await page.keyboard.press('Escape');
      // The chart waits until the window is gone, not just closed.
      await expect(page.locator('dialog[aria-labelledby="hold-heading"]')).toHaveCount(0);

      await press(/^(Chart|Open chart)$/);
      const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
      await expect(atlas).toBeVisible();
      await inSight(page, 'Merchants', '303.00');
      await atlas.getByRole('button', { name: 'Close', exact: true }).dispatchEvent('click');

      await page.getByTestId('quick-dock').dispatchEvent('click');
      await expect(page.getByTestId('port-market')).toBeVisible({ timeout: 150_000 });
      await inSight(page, 'Merchants', '303.00');
      await page.getByTestId('port-market').dispatchEvent('click');
      const market = page.getByRole('region', { name: 'Local market' });
      await expect(market.getByTestId('market-grain')).toBeVisible({ timeout: 150_000 });
      await inSight(page, 'Merchants', '303.00');

      // A trade moves the purse at once, with the change beside it for a moment.
      await market.getByTestId('market-grain').dispatchEvent('click');
      await market.getByRole('spinbutton', { name: 'Quantity of Grain' }).fill('5');
      await market.getByRole('button', { name: 'Buy Grain' }).dispatchEvent('click');
      await expect(page.getByTestId('purse-change')).toHaveText(/^▼ \d+\.\d\d$/);
      await expect(page.getByTestId('purse-change')).toHaveCount(0, { timeout: 15_000 });
      await inSight(page, 'Merchants', /^29\d\.\d\d$/);
      const spent = await page.getByTestId('hud-purse').innerText();
      await page.keyboard.press('Escape');

      await page.getByTestId('port-board').dispatchEvent('click');
      await expect(page.getByRole('button', { name: 'Undock' })).toBeVisible({ timeout: 240_000 });
      await inSight(page, 'Merchants', spent);
    });
  });

test('a great purse, a pirate fleet and small screens keep the plate whole', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  await save(page, 999_999_999_999, -100);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?quality=low');
  await expect(page.getByTestId('quick-dock')).toBeVisible({ timeout: 240_000 });
  // 640 × 400 and 800 × 450 are a 1280 × 800 and a 1600 × 900 window at 200 % zoom.
  for (const [width, height] of [
    [320, 568],
    [375, 690],
    [844, 390],
    [900, 700],
    [1100, 720],
    [640, 400],
    [580, 330],
    [800, 450],
  ] as const) {
    await page.setViewportSize({ width, height });
    await inSight(page, 'Pirates', '9,999M');
    await page.getByTestId('fleet-standing').dispatchEvent('click');
    const panel = page.getByRole('region', { name: 'Standing and purse in detail' });
    await expect(panel).toContainText('9,999,999,999.99 silver');
    await expect(panel).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
  }
});
