import type { Page } from '@playwright/test';
import type { CaptureControl } from '../apps/ocean-lab/src/atlas/capture';
import { test, expect } from './support/lab';

const portrait = { width: 390, height: 844 };
test.use({
  viewport: portrait,
  isMobile: true,
  hasTouch: true,
  // Keep SwiftShader for WebGL. Compositing the port canvas behind a phone
  // dialog on the same renderer can stall screenshot readback for minutes.
  launchOptions: async ({ launchOptions }, use) => {
    await use({ ...launchOptions, args: [...(launchOptions.args ?? []), '--disable-gpu-compositing'] });
  },
});

test.skip(process.env.E2E_SERVE_BUILD === '1', 'Uses the dev-only capture clock');

async function startAtVenice(page: Page) {
  // Keep the frame under review when Vite gets a hot reload during a capture.
  await page.routeWebSocket(/\?token=/, () => undefined);
  await page.clock.setFixedTime(new Date('2026-12-26T13:00:00Z'));
  await page.goto('/?quality=low&shot=1&pos=-232997,827240&heading=315&utc=2026-12-26T13:00:00Z');
  await expect(page.getByTestId('quick-dock')).toBeVisible({ timeout: 90_000 });
  await page.evaluate(() =>
    (window as unknown as { __maestrale: { capture: CaptureControl } }).__maestrale.capture.settled(120_000),
  );
  return (name: string) =>
    page.screenshot({
      timeout: 120_000,
      animations: 'disabled',
      path: 'lab-captures/mobile-proposal/' + name + '.png',
    });
}

test('touch navigation from the helm through a Venice trading call', async ({ page }) => {
  test.setTimeout(9 * 60_000);
  page.setDefaultTimeout(15000);
  const shot = await startAtVenice(page);
  const tap = (name: string) => page.getByRole('button', { name, exact: true }).tap({ timeout: 60000 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await shot('01-helm');
  await tap('Sailing menu');
  await expect(button('Open chart')).toBeVisible();
  await shot('02-menu');
  await tap('Settings');
  await expect(page.getByLabel('Graphics quality')).toBeVisible();
  await shot('03-settings');
  await tap('Done');
  await page.getByRole('button', { name: /^Ships in sight/ }).tap();
  await expect(page.getByRole('dialog', { name: 'Nearby ships' })).toBeVisible();
  await shot('06-ships');
  await tap('Close');
  await tap('Chart');
  const chart = page.getByRole('region', { name: 'Mediterranean atlas' });
  await expect(chart).toHaveAttribute('data-page', 'map');
  await shot('04-chart');
  const scale = chart.locator('.scale');
  const zoom = await scale.innerText();
  const finger = await page.context().newCDPSession(page);
  await finger.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: 160, y: 350, id: 1 },
      { x: 230, y: 350, id: 2 },
    ],
  });
  await finger.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [
      { x: 120, y: 350, id: 1 },
      { x: 270, y: 350, id: 2 },
    ],
  });
  await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(scale).not.toHaveText(zoom);
  await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 210, y: 310, id: 1 }] });
  await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 140, y: 245, id: 1 }] });
  await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await finger.detach();
  await expect(chart).toHaveAttribute('data-page', 'map');
  await tap('Zoom world out');
  await shot('04-adriatic');
  await tap('Ports');
  await expect(chart.getByLabel('Find a port')).toBeVisible();
  await shot('04-towns');
  await chart.getByLabel('Find a port').fill('Trieste');
  await chart.getByRole('navigation', { name: 'Town directory' }).locator('button[data-metres]').first().tap();
  await expect(button('Set course')).toBeVisible();
  await expect(button('Set course')).toBeInViewport({ ratio: 1 });
  await shot('05-course');
  await tap('Pin Trieste');
  const editor = chart.getByTestId('pin-editor');
  await editor.getByRole('button', { name: 'Alert' }).tap();
  await editor.getByLabel('Note').fill('Check the grain price');
  await editor.getByLabel('Note').press('Enter');
  await editor.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot('05-pin-edit');
  await tap('Pins (1)');
  await shot('05-pins');
  await tap('Ports');
  await chart.getByLabel('Find a port').fill('Venice');
  await chart.getByRole('navigation', { name: 'Town directory' }).locator('button[data-metres]').first().tap();
  await tap('Market prices');
  const market = page.getByRole('region', { name: 'Local market' });
  const grain = market.getByTestId('market-grain');
  await expect(grain).toBeVisible();
  await shot('08-market');
  await grain.tap();
  const ticket = market.getByRole('complementary', { name: 'Order slip' });
  await ticket.getByRole('spinbutton', { name: 'Quantity of Grain' }).fill('5');
  const buy = ticket.getByRole('button', { name: 'Buy Grain' });
  await expect(buy).toBeInViewport({ ratio: 1 });
  await shot('09-order');
  await ticket.getByRole('button', { name: 'Pin Grain at Venice' }).tap();
  await expect(ticket.getByRole('button', { name: 'Unpin Grain at Venice' })).toBeVisible();
  await shot('09-order-pin');
  await buy.tap();
  await expect(market.getByTestId('cargo-grain')).toBeVisible();
  await market.getByRole('tab', { name: 'Entrepôt' }).tap();
  await expect(market.getByRole('region', { name: 'Ship’s hold' })).toBeVisible();
  await shot('10-store');
  await tap('‹ Map');
  await tap('Pins (2)');
  await shot('05-trade-pins');
  await chart.locator('.pin-row', { hasText: /Grain/ }).tap();
  await expect(chart.getByTestId('pin-editor')).toBeVisible();
  await shot('05-trade-route');
  await tap('Map');
  await tap('Place pin');
  await chart.locator('.chart canvas').tap({ position: { x: 240, y: 225 } });
  await expect(button('Pins (3)')).toBeVisible();
  await expect(chart.getByTestId('pin-editor')).toBeVisible();
  await tap('Pins (3)');
  await shot('05-all-pins');
  await tap('Close');
  await tap('Cargo');
  await expect(page.getByRole('region', { name: 'Ship’s hold' })).toBeVisible();
  await shot('13-cargo');
  await tap('Close');
  await tap('Chart');
  await tap('Pins (3)');
  for (const [width, height] of [
    [320, 568],
    [844, 390],
  ] as const) {
    await page.setViewportSize({ width, height });
    await tap('Map');
    await expect(button('Place pin')).toBeInViewport({ ratio: 1 });
    await tap('Ports');
    await expect(chart.getByLabel('Find a port')).toBeInViewport({ ratio: 1 });
    await shot('chart-' + width);
    await tap('Pins (3)');
    await expect(chart.getByRole('navigation', { name: 'Pins' })).toBeVisible();
    await expect.poll(() => chart.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize(portrait);
  await chart.getByRole('button', { name: 'Close', exact: true }).tap();
  for (const [width, height] of [
    [320, 568],
    [844, 390],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.getByTestId('quick-dock')).toBeInViewport({ ratio: 1 });
    await expect(button('Raise sail')).toBeInViewport({ ratio: 1 });
    const controls = page.getByRole('region', { name: 'Helm' }).getByRole('button');
    await expect(controls).toHaveCount(6);
    await expect
      .poll(() =>
        controls.evaluateAll((items) =>
          items.every((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.width >= 44 &&
              r.height >= 44 &&
              el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
            );
          }),
        ),
      )
      .toBe(true);
  }
  await page.setViewportSize(portrait);
});

test('phone route overview fits an Adriatic sailing plan and numbered stops', async ({ page }) => {
  test.setTimeout(180_000);
  const shot = await startAtVenice(page);
  const chart = page.getByRole('region', { name: 'Mediterranean atlas' });
  const tap = (name: string) => page.getByRole('button', { name, exact: true }).tap();
  await tap('Chart');
  await expect(chart).toHaveAttribute('data-page', 'map');
  await shot('04-open-chart');
  const selectTown = async (name: string) => {
    await tap('Ports');
    await chart.getByLabel('Find a port').fill(name);
    await chart.getByRole('navigation', { name: 'Town directory' }).locator('button[data-metres]').first().tap();
  };
  await selectTown('Pula');
  await tap('Set course');
  await expect(chart.getByTestId('active-eta')).toBeVisible({ timeout: 45_000 });
  await selectTown('Zadar');
  await tap('Add stop');
  await expect(chart.locator('.itinerary')).toBeVisible({ timeout: 45_000 });
  await expect(chart.locator('.chart .notice')).toHaveCount(0, { timeout: 45_000 });
  await tap('Route');
  await shot('05-voyage');
  await chart.getByRole('button', { name: 'Show course' }).tap();
  await expect(chart).toHaveAttribute('data-page', 'map');
  await shot('05-plotted-route');
  await tap('Route');
  await tap('Find Zadar on the chart');
  await expect(chart).toHaveAttribute('data-page', 'map');
});

test('port shortcuts open the tavern and shipyard', async ({ page }) => {
  test.setTimeout(9 * 60_000);
  const shot = await startAtVenice(page);
  await page.getByTestId('quick-dock').tap();
  await expect(page.getByTestId('port-market')).toBeVisible({ timeout: 60000 });
  for (const [id, file] of [
    ['tavern', '11-tavern'],
    ['shipyard', '12-yard'],
  ] as const) {
    await page.getByTestId('port-' + id).tap({ timeout: 45000 });
    const back = page.getByRole('button', { name: 'Back to town' });
    await expect(back).toBeVisible({ timeout: 90000 });
    if (id === 'tavern') await expect(page.getByTestId('tavern-gossip')).toContainText('Venetian glass');
    await shot(file);
    await back.tap();
    await expect(page.getByTestId('port-market')).toBeVisible({ timeout: 60000 });
  }
  // Capture the loaded quay on return so the first tap can happen while the town is loading.
  await expect(page.locator('[data-captain-ready="true"]')).toBeVisible({ timeout: 90000 });
  await shot('07-venice');
  // The docking news waits behind its button, and the six destinations share one row.
  const news = page.getByLabel('Docking news');
  await expect(news).toBeHidden();
  await page.getByRole('button', { name: 'News', exact: true }).tap();
  await expect(news).toBeVisible();
  const market = (await page.getByTestId('port-market').boundingBox())!;
  const board = (await page.getByTestId('port-board').boundingBox())!;
  expect(Math.abs(market.y - board.y)).toBeLessThan(2);
});
