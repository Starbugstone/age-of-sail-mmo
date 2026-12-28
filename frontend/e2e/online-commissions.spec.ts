import { expect, test } from '@playwright/test';

/** Commissions on the shared sea (docs/commissions.md#online): the server pays once, whatever becomes of its answers. */
test(
  'a captain hands an errand over in Venice, loses the reply and the session, is paid once and takes the next paper',
  { tag: '@ci' },
  async ({ page }) => {
    test.setTimeout(8 * 60_000);
    const tag = 'work' + process.env.FLEET_RUN;
    const login = await page.request.post('/api/v1/auth/login', {
      data: { email: 'gsea-' + tag + '@example.com', password: 'harbour-' + tag + '-pass' },
    });
    expect(login.ok()).toBe(true);
    await page.setViewportSize({ width: 960, height: 700 });
    const book = page.getByTestId('captain-log');
    const call = page.getByTestId('work-call');
    const tracker = page.getByTestId('quest-tracker');
    const purse = page.getByTestId('hud-purse').first();
    const ashore = async () => {
      await page.getByTestId('quick-dock').filter({ hasText: 'Venice' }).click({ timeout: 240_000 });
      // A town that loads slowly says so, and the same order tries again.
      const again = page.getByRole('button', { name: 'Go ashore' });
      await expect(async () => {
        if ((await page.getByText('The town did not load').isVisible()) && (await again.isVisible()))
          await again.click();
        await expect(page.getByTestId('port-board')).toBeVisible({ timeout: 10_000 });
      }).toPass({ timeout: 120_000 });
    };
    await page.goto('/?quality=low');
    await expect(tracker).toContainText('Rope for Burano', { timeout: 240_000 });
    await ashore();
    await call.getByRole('button', { name: 'Decide' }).click();
    await book.getByRole('button', { name: 'Carry the order back yourself' }).click();
    const over = book.getByTestId('hand-over');
    await expect(over).toBeVisible({ timeout: 30_000 });
    await expect(purse).toHaveText('300.00');

    // The errand is handed over on the server and two answers are lost, in the log and then on the quay. Then the session
    // has ended. The page's own look at what became of the errand is held back, so that the captain asks a fourth time.
    const orders: unknown[] = [];
    await page.route(/\/api\/v1\/captain\/calling/, async (route) => {
      const order = route.request().method() === 'POST';
      if (order) orders.push((route.request().postDataJSON() as { commandId: string }).commandId);
      if (orders.length === 4) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        return route.continue();
      }
      if (!order) return route.abort();
      const headers = await route.request().allHeaders();
      if (orders.length === 3) {
        await page.context().clearCookies();
        delete headers.cookie;
      }
      const response = await route.fetch({ headers });
      expect(response.status()).toBe(orders.length === 3 ? 401 : 200);
      return orders.length === 3 ? route.fulfill({ response }) : route.abort();
    });
    await over.click();
    await expect(book.getByRole('alert')).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press('Escape');
    await call.getByRole('button', { name: 'Hand it over' }).click();
    await expect(call.getByRole('alert')).toBeVisible({ timeout: 60_000 });
    await call.getByRole('button', { name: 'Try again' }).click();
    const ended = page.getByRole('dialog', { name: 'Your session has ended' });
    await expect(ended).toBeVisible({ timeout: 60_000 });
    // Typed, because the town takes letters too.
    const password = ended.getByLabel('Password');
    await password.pressSequentially('harbour-' + tag + '-pass');
    await expect(password).toHaveValue('harbour-' + tag + '-pass');
    await ended.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(ended).toHaveCount(0);
    await call.getByRole('button', { name: 'Try again' }).click({ timeout: 60_000 });
    // The figure is the one of the receipt, and it is told once for four orders.
    const moment = page.getByTestId('log-moment').filter({ hasText: 'Mission accomplished' });
    await expect(moment).toContainText(/\+[\d.]+ silver/, { timeout: 60_000 });
    const pay = Number(/\+([\d.]+) silver/.exec((await moment.textContent())!)![1]);
    await expect(purse).toHaveText((300 + pay).toFixed(2), { timeout: 60_000 });
    await moment.getByRole('button', { name: 'Well done' }).click();
    await expect(moment).toHaveCount(0);
    expect(orders).toEqual([orders[0], orders[0], orders[0], orders[0]]);
    await expect(call).toContainText('A trait to choose');
    await call.getByRole('button', { name: 'Choose' }).click();
    await expect(book.locator('[data-calling="trader"]')).toContainText('Carrier');
    await book.locator('[data-trait="tight-stowage"]').click();
    await expect(book.locator('[data-trait="tight-stowage"]')).toHaveAttribute('aria-pressed', 'true');

    await book.locator('[data-take="hop"]').click();
    const title = (await book.getByTestId('commission').getByRole('heading').first().textContent())!.trim();
    await page.keyboard.press('Escape');

    await page.reload();
    await expect(tracker).toContainText(title, { timeout: 240_000 });
    await expect(purse).toHaveText((300 + pay).toFixed(2));
    const { calling } = (await (await page.request.get('/api/v1/captain/calling')).json()) as {
      calling: { record: { badge: string; traits: string[] } };
    };
    expect(calling.record).toMatchObject({ badge: '1.1', traits: ['tight-stowage'] });
    await ashore();
    await expect(call).toHaveCount(0);
  },
);
