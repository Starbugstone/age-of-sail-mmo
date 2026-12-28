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
      await expect(book.locator('[data-goal="first-sail"]')).not.toContainText('renown');
      // Dark ink on paper, whatever a phone's shared window style says.
      await expect(book.locator('[data-goal="first-sail"]')).toHaveCSS('color', 'rgb(42, 28, 16)');
      await book.getByRole('tab', { name: 'Discoveries' }).click();
      await expect(book.locator('details[open]')).toHaveAttribute('data-region', 'italian-adriatic');
      await page.keyboard.press('Escape');
      await expect(book).toHaveCount(0);

      await press(/^(Raise sail|\+ W)$/);
      await press(/^(Raise sail|\+ W)$/);
      await expect(page.getByTestId('log-moment')).toContainText('Slip the Moorings', { timeout: 180_000 });
      await expect(page.getByTestId('log-moment')).toContainText(/\+\d+ renown/);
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

  test('the goal, a hail and a toll each have their room beside the orders', async ({ page }) => {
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
    /**
     * What lies over something else. No ship hails here and no pirate asks for a toll, so both are put up
     * in the game's own place to be measured, and taken down again.
     */
    const over = () =>
      page.evaluate(() => {
        const signals = document.querySelector('.signals')!;
        const slot = document.querySelector('#quest-slot')!;
        const scoped = signals.getAttributeNames().find((name) => name.startsWith('data-v-'))!;
        const put = (tag: string, text: string, into: Element = signals) => {
          const el = document.createElement(tag);
          el.setAttribute(scoped, '');
          el.textContent = text;
          into.append(el);
          return el;
        };
        const meet = (one: Element, other: Element) => {
          const [a, b] = [one.getBoundingClientRect(), other.getBoundingClientRect()];
          return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        };
        /** Nothing hides it at its corners or in the middle. */
        const whole = (el: Element) => {
          const { left, top, width, height } = el.getBoundingClientRect();
          return [0.1, 0.5, 0.9].every((x) =>
            [0.1, 0.5, 0.9].every((y) => el.contains(document.elementFromPoint(left + width * x, top + height * y))),
          );
        };
        const seen = (selector: string) =>
          [...document.querySelectorAll(selector)].filter((el) => getComputedStyle(el).visibility === 'visible');
        const found: string[] = [];
        const check = (one: Element, other: Element | undefined, what: string) => {
          if (other && meet(one, other)) found.push(`${one.textContent.trim() || one.ariaLabel} / ${what}`);
        };
        const putHail = () => {
          const hail = put('button', 'Santa Maria is hailing you');
          hail.className = 'plaque hail';
          return hail;
        };

        const goal = document.querySelector('[data-testid=quest-tracker]')!;
        const hail = putHail();
        check(hail, goal, 'goal');
        for (const order of seen('.quick-action')) {
          check(order, goal, 'goal');
          check(order, hail, 'hail');
        }
        hail.remove();

        // The game takes the goal and the log's news away while a pirate waits for an answer.
        const kept = [...slot.childNodes];
        slot.replaceChildren();
        const news = document.querySelector<HTMLElement>('[data-testid=log-moment]:popover-open');
        news?.hidePopover();
        const toll = put('section', '');
        toll.className = 'plaque hail toll';
        toll.ariaLabel = 'Pirate toll';
        put('strong', 'The Black Gull demands 124.50 silver', toll);
        put('p', '43 s to pay or sail on. Refuse and they may give chase. Hull damage lasts until repaired.', toll);
        const answers = [put('button', 'Pay toll', toll), put('button', 'Refuse toll', toll)];
        for (const also of ['toll', 'toll and hail']) {
          const beside = also === 'toll' ? undefined : putHail();
          for (const answer of answers) if (!whole(answer)) found.push(`${answer.textContent} hidden, ${also}`);
          for (const button of seen('.quick-action, .helm button')) check(button, signals, also);
          beside?.remove();
        }
        // Two orders alone, with long names, need a second row as well.
        const group = document.querySelector('.quick-actions');
        const all = [...(group?.childNodes ?? [])];
        const two = ['Stop and fish', 'Back to course · Chioggia'].map((name) => {
          const order = document.querySelector('.quick-action')?.cloneNode(true) as Element | undefined;
          order?.querySelector('span')?.replaceChildren(name);
          return order ?? '';
        });
        group?.replaceChildren(...two);
        for (const order of seen('.quick-action')) check(order, signals, 'toll beside two');
        group?.replaceChildren(...all);
        toll.remove();
        news?.showPopover();
        slot.replaceChildren(...kept);
        return found;
      });
    const clearAtEveryWidth = async () => {
      for (const [width, height] of [
        [740, 360],
        [700, 360],
        [640, 320],
        [892, 360],
        [568, 320],
      ] as const) {
        await page.setViewportSize({ width, height });
        // Every size is looked at, also after one that fails.
        await expect
          .configure({ soft: true })
          .poll(over, { message: `one over the other at ${width}x${height}`, timeout: 3000 })
          .toEqual([]);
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

    // In open water, with no story due for now, there is nothing up there, and a hail still leaves the goal alone.
    await lies({ x: -200000, z: 800000 });
    await save('maestrale.captain.story.v1', { seed: 1, state: { seaAt: Date.now() + 86_400_000 } });
    await page.reload();
    await expect(goal).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('quick-actions')).toHaveCount(0);
    await clearAtEveryWidth();
  });
});
