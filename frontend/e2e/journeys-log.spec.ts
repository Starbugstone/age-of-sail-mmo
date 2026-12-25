import { expect, test } from './support/lab';

// The captain's log (docs/captains-log.md): the first goal on screen, the book, and a goal reached.
const views = [
  { name: 'desktop', use: { viewport: { width: 1600, height: 900 } } },
  { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
];
for (const { name, use } of views)
  test.describe(name, () => {
    test.use(use);

    test('the first goal leads to sea and the log keeps it', async ({ page }) => {
      test.setTimeout(8 * 60_000);
      // A day with the wind abeam at the start, so raising sail is enough.
      await page.addInitScript(() => {
        const now = Date.now.bind(Date);
        const ahead = Date.parse('2026-06-21T13:30:00Z') - now();
        Date.now = () => now() + ahead;
      });
      await page.goto('/?quality=low');
      const tracker = page.getByTestId('quest-tracker');
      await expect(tracker).toContainText('Slip the Moorings', { timeout: 240_000 });
      const press = (label: string | RegExp) =>
        page.getByRole('button', { name: label }).first().dispatchEvent('click');

      if (name === 'phone') await press('Captain’s log');
      else await page.keyboard.press('l');
      const book = page.getByTestId('captain-log');
      await expect(book.getByRole('heading', { name: 'Deckhand' })).toBeVisible();
      await expect(book.locator('[data-goal="first-sail"]')).toContainText('On the tracker');
      // Dark ink on paper, whatever a phone's shared window style says.
      await expect(book.locator('[data-goal="first-sail"]')).toHaveCSS('color', 'rgb(42, 28, 16)');
      await book.getByRole('tab', { name: 'Discoveries' }).click();
      await expect(book.locator('details[open]')).toHaveAttribute('data-region', 'italian-adriatic');
      await page.keyboard.press('Escape');
      await expect(book).toHaveCount(0);

      await press(/^(Raise sail|\+ W)$/);
      await press(/^(Raise sail|\+ W)$/);
      await expect(page.getByTestId('log-moment')).toContainText('Slip the Moorings', { timeout: 180_000 });
      await expect(tracker).toContainText('A Rope Ashore');

      // The same browser opens the same log.
      await page.reload();
      await expect(tracker).toContainText('A Rope Ashore', { timeout: 240_000 });
    });
  });

test.describe('first cargo', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('a first cargo names its buyer, and its course outlives a reload', async ({ page }) => {
    test.setTimeout(8 * 60_000);
    await page.goto('/?quality=low');
    const press = (name: string | RegExp) =>
      page.getByRole('button', { name, exact: true }).first().dispatchEvent('click', undefined, { timeout: 90_000 });
    const inspect = () =>
      page.evaluate(() => {
        type Lab = { __maestrale: { inspect(): { pos: { x: number; z: number }; legs: unknown[] } } };
        return (window as unknown as Lab).__maestrale.inspect();
      });
    const metresOff = async (from: { x: number; z: number }) => {
      const { pos } = await inspect();
      return Math.hypot(pos.x - from.x, pos.z - from.z);
    };
    // A first captain raises sail, runs straight up to Venice and lies right against the quay.
    const quay = { x: -233225, z: 827466 };
    await press('Raise sail');
    await expect.poll(() => metresOff(quay), { timeout: 150_000, intervals: [250] }).toBeLessThan(40);
    await press('Stop and dock');
    await press(/^Board ship/);
    await expect(page.getByRole('button', { name: 'Undock', exact: true })).toBeVisible({ timeout: 60_000 });
    expect(await metresOff(quay)).toBeLessThan(8);
    await press('Market');
    const market = page.getByRole('region', { name: 'Local market' });
    const salt = market.getByTestId('market-salt');
    await expect(salt).toContainText(/→ Chioggia · \d+ min/, { timeout: 60_000 });
    await salt.click();
    await press('Buy Salt');
    await expect(market.getByTestId('cargo-salt')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // Laden, she touches the bank there, but she is made fast.
    await expect(page.getByRole('button', { name: 'Undock', exact: true })).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.locator('.course', { hasText: 'Aground' })).toHaveCount(0);

    // The goal in hand knows whom the cargo was bought for, and one tap sets the course.
    await press('Captain’s log');
    await expect(page.locator('[data-goal="first-profit"]')).toContainText('Sell the salt at Chioggia.');
    await page
      .getByTestId('captain-log')
      .getByRole('button', { name: /^Set course/ })
      .click();
    // The course casts her off. The pilot cannot turn her against the quay, so she is rowed clear first.
    const bound = page.getByTestId('bound-for');
    const says = page.getByTestId('pilot-says');
    await expect(says).toContainText(/shore/, { timeout: 60_000 });
    // One press stops the oars and leaves her course, though she touches the quay. The crew can take her out again.
    const oars = page.getByRole('button', { name: 'Oars', exact: true });
    await expect(oars).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 });
    await press('Oars');
    await expect(oars).toHaveAttribute('aria-pressed', 'false');
    await page.waitForTimeout(4000);
    await expect(oars).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('course')).toContainText('Chioggia');
    expect((await inspect()).legs.length).toBeGreaterThan(0);
    await press('Row clear of shore');
    await expect(says).toContainText(/shore/, { timeout: 60_000 });
    // A pause keeps it too, and on resuming she is rowed clear once more.
    const order = (name: string) => page.locator('.course button', { hasText: name }).dispatchEvent('click');
    await order('Pause');
    await expect(says).toContainText('Course paused.');
    await order('Resume');
    await expect(says).toContainText(/shore/, { timeout: 60_000 });
    // The anchor keeps it as well. Once it is up again, she goes on from there.
    await press('Anchor');
    await expect(says).toContainText('At anchor.');
    await expect(page.getByTestId('course')).toContainText('Chioggia');
    await press('Weigh');
    await expect(page.getByRole('button', { name: 'Anchor', exact: true })).toBeVisible({ timeout: 60_000 });
    await order('Resume');
    await expect(page.getByTestId('course')).toContainText('Chioggia');
    await expect(bound).toContainText('Bound for Chioggia', { timeout: 120_000 });
    await expect.poll(() => metresOff(quay), { timeout: 120_000 }).toBeGreaterThan(60);
    expect((await inspect()).legs.length).toBeGreaterThan(0);

    await page.reload();
    await press('Back to course · Chioggia');
    await expect(bound).toContainText('Bound for Chioggia', { timeout: 120_000 });
  });

  test('a captain who trades before ever sailing is led to the buyer', async ({ page }) => {
    test.setTimeout(4 * 60_000);
    await page.goto('/?quality=low');
    const press = (name: string | RegExp) =>
      page.getByRole('button', { name, exact: true }).first().dispatchEvent('click', undefined, { timeout: 90_000 });
    // The market opens over the ship at her quay, and leaving it returns to the helm.
    await press('Market');
    const market = page.getByRole('region', { name: 'Local market' });
    const salt = market.getByTestId('market-salt');
    await expect(salt).toContainText(/→ Chioggia · \d+ min/, { timeout: 60_000 });
    await salt.click();
    await press('Buy Salt');
    await expect(market.getByTestId('cargo-salt')).toBeVisible();
    await press('Back aboard');
    const goal = page.getByTestId('quest-tracker');
    await expect(goal).toContainText('Slip the Moorings', { timeout: 60_000 });
    await expect(goal).toContainText('Sell the salt at Chioggia.');
    await goal.getByRole('button', { name: /Set course\.$/ }).click();
    await expect(page.getByTestId('course')).toContainText('Chioggia', { timeout: 60_000 });
  });
});

test.describe('a phone held sideways', () => {
  test.use({ viewport: { width: 740, height: 360 }, hasTouch: true });

  test('the goal and a hail stand below every row of orders', async ({ page }) => {
    test.setTimeout(4 * 60_000);
    // Off the quay of Venice, with room to row clear.
    const pos = { x: -233216, z: 827459 };
    const save = (key: string, value: unknown) =>
      page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [key, JSON.stringify(value)]);
    const lies = (at: typeof pos) =>
      page.addInitScript(
        (voyage) => localStorage.setItem('maestrale.mediterranean.solo.v1', voyage),
        JSON.stringify({ pos: at, headingRad: 5.5 }),
      );
    await lies(pos);
    const orders = page.locator('.quick-action');
    const goal = page.getByTestId('quest-tracker');
    /** The orders whose box meets the goal's or the place of a hail, and the hail when that meets the goal. */
    const over = () =>
      goal.evaluate((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        const hail = document.querySelector('.signals')!.getBoundingClientRect();
        const orders = [...document.querySelectorAll('.quick-action')]
          .filter((order) => {
            const box = order.getBoundingClientRect();
            return (
              box.bottom > hail.top || (box.left < right && box.right > left && box.top < bottom && box.bottom > top)
            );
          })
          .map((order) => order.textContent.trim());
        return hail.right > left ? [...orders, 'A hail'] : orders;
      });
    const clearAtEveryWidth = async () => {
      for (const width of [740, 700, 640, 892, 568]) {
        await page.setViewportSize({ width, height: 360 });
        await expect.poll(over, { message: `orders over the goal or a hail, ${width} px wide` }).toEqual([]);
      }
    };
    await page.goto('/?quality=low');
    await expect(orders).toHaveText([/^Dock at Venice/, 'Market', 'Row clear of shore'], { timeout: 90_000 });
    await expect(goal).toBeVisible();
    await clearAtEveryWidth();

    // With the course she was left on there is one more.
    await save('maestrale.mediterranean.solo.course.v1', {
      name: 'Chioggia',
      stops: [{ x: -239539, z: 803550 }],
      at: pos,
    });
    await page.reload();
    await expect(orders).toHaveCount(4, { timeout: 90_000 });
    await expect(orders.last()).toHaveText('Back to course · Chioggia');
    await expect(goal).toBeVisible();
    await clearAtEveryWidth();

    // In open water there are none, and a hail still leaves the goal alone.
    await lies({ x: -200000, z: 800000 });
    await page.reload();
    await expect(goal).toBeVisible({ timeout: 90_000 });
    await expect(orders).toHaveCount(0);
    await clearAtEveryWidth();
  });
});
