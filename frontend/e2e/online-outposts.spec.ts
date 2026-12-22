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
  await dock.press('Enter');
  const visit = page.getByTestId('outpost-visit');
  const purse = visit.getByTestId('outpost-purse');
  await expect(visit.getByTestId('provision-grain')).toContainText('12 sacks aboard', { timeout: 60000 });
  await expect(purse).toHaveText('276.00 silver');
  const total = Number(await visit.getByTestId('outpost-total').textContent());

  // The sale reaches the server and its answer is lost: the same order is asked again, and pays once.
  let lost = 0;
  const url = '**/api/v1/outposts/sant-andrea';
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
  await expect(purse).toHaveText((276 + total).toFixed(2) + ' silver');
  await page.screenshot({ path: 'lab-captures/outposts/online-sold.png' });

  await page.reload();
  await expect(dock).toBeVisible({ timeout: 240000 });
  await dock.press('Enter');
  await expect(purse).toHaveText((276 + total).toFixed(2) + ' silver', { timeout: 60000 });
  await expect(visit.getByTestId('provision-grain')).toContainText('None aboard');
  const seen = (await (await page.request.get('/api/v1/outposts')).json()) as { entries: Record<string, unknown> };
  expect(Object.keys(seen.entries)).toEqual(['sant-andrea']);
});
