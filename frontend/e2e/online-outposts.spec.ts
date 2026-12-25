import { expect, test } from '@playwright/test';

/** Provisions on the shared sea (docs/economy.md#outpost-provisions): the server owns the sale and the visit log. */
test('a captain supplies Fort Sant’Andrea, loses one reply and finds the sale after a reload', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  const tag = 'fort' + process.env.FLEET_RUN;
  const login = await page.request.post('/api/v1/auth/login', {
    data: { email: 'gsea-' + tag + '@example.com', password: 'harbour-' + tag + '-pass' },
  });
  expect(login.ok()).toBe(true);
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto('/?quality=low');
  const dock = page.getByTestId('quick-outpost');
  await expect(dock).toBeVisible({ timeout: 240000 });
  // A sale of grain gets lost, and its price has moved when it is sent again. There is wine aboard too.
  const url = '**/api/v1/outposts/sant-andrea';
  let asked = 0;
  await page.route(url, async (route) => {
    if (route.request().method() === 'POST') {
      if (++asked === 1) return route.abort();
      return route.fulfill({ status: 409, json: { error: { code: 'price_changed', message: 'The price moved.' } } });
    }
    const headers = await route.request().allHeaders();
    delete headers['if-none-match'];
    const response = await route.fetch({ headers });
    const reply = (await response.json()) as { board: Record<'hold' | 'stock', Record<string, number>> };
    reply.board.hold.wine = 2;
    if (asked) reply.board.stock.grain = (reply.board.stock.grain ?? 0) + 6;
    // This board is not the server's, so the game must not keep it under the server's tag.
    const { etag: _tag, ...answered } = response.headers();
    return route.fulfill({ response, headers: answered, json: reply });
  });
  await dock.press('Enter');
  const visit = page.getByTestId('outpost-visit');
  const purse = page.getByTestId('hud-purse');
  await expect(visit.getByTestId('provision-grain')).toContainText('12 sacks aboard', { timeout: 60000 });
  await expect(purse).toHaveText('276.00');
  await visit.getByRole('button', { name: 'Sell Grain' }).click();
  await expect(visit.getByTestId('outpost-receipt')).toContainText('Confirmation lost.', { timeout: 60000 });
  await visit.getByTestId('provision-wine').click();
  await visit.getByRole('button', { name: 'Retry sale' }).click();
  // The new total is for the grain. It must not stand on the slip of the wine, nor sell the wine.
  await expect(visit.getByRole('button', { name: 'Sell Wine' })).toBeEnabled();
  await expect(visit.getByRole('button', { name: /^Accept / })).toHaveCount(0);
  await expect(visit.getByTestId('outpost-receipt')).toContainText('Check the new total before you order.');
  await page.unroute(url);
  await visit.getByRole('button', { name: 'Back aboard' }).click();
  await page.getByRole('button', { name: 'Provisions' }).click();
  await expect(visit.getByTestId('provision-wine')).toContainText('None aboard', { timeout: 60000 });
  const total = Number(await visit.getByTestId('outpost-total').textContent());

  // The sale reaches the server and its answer is lost: the same order is asked again, and pays once.
  let lost = 0;
  await page.route(url, async (route) => {
    if (route.request().method() !== 'POST' || lost++) return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await visit.getByRole('button', { name: 'Sell Grain' }).click();
  await expect(visit.getByTestId('outpost-receipt')).toContainText('Confirmation lost.', { timeout: 60000 });
  await expect(visit.getByRole('button', { name: 'Sell Grain' })).toBeDisabled();
  await visit.getByRole('button', { name: 'Retry sale' }).click();
  await expect(visit.getByTestId('outpost-receipt')).toContainText('Sold 12 sacks of grain', { timeout: 60000 });
  await expect(purse).toHaveText((276 + total).toFixed(2));
  await page.screenshot({ path: 'lab-captures/outposts/online-sold.png' });

  await page.reload();
  await expect(dock).toBeVisible({ timeout: 240000 });
  await dock.press('Enter');
  await expect(purse).toHaveText((276 + total).toFixed(2), { timeout: 60000 });
  await expect(visit.getByTestId('provision-grain')).toContainText('None aboard');
  const seen = (await (await page.request.get('/api/v1/outposts')).json()) as { entries: Record<string, unknown> };
  expect(Object.keys(seen.entries)).toEqual(['sant-andrea']);
});
