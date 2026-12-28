import type { Page } from '@playwright/test';
import { expect, test } from './support/lab';

/**
 * A first commission, solo, through the real game (docs/commissions.md): a paper from the board in Venice,
 * the chart, the errand in Marghera, the decision, the silver, a title and a trait, and a reload in between.
 */
const views = [
  { name: 'desktop', use: { viewport: { width: 1100, height: 720 } } },
  { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
];
const key = 'maestrale.captain.calling.v1';
/** On this day the short hop from Venice carries sealed letters to Marghera, eleven kilometres away. */
const day = Date.parse('2026-06-11T13:30:00Z');

async function dockAt(page: Page, port: string) {
  // By its id: on a phone the goal is a button too, and its name also says where to dock.
  await page.getByTestId('quick-dock').filter({ hasText: port }).click({ timeout: 60_000 });
  await expect(page.getByTestId('port-board')).toBeVisible({ timeout: 90_000 });
}
const silver = async (page: Page) =>
  Number((await page.getByTestId('hud-purse').first().textContent())!.replace(/[^\d.]/g, ''));

for (const { name, use } of views)
  test.describe(name, { tag: name === 'desktop' ? '@ci' : [] }, () => {
    test.use(use);

    test('a first commission leads to Marghera, pays once and teaches a trait', async ({ page, consoleErrors }) => {
      test.setTimeout(8 * 60_000);
      await page.addInitScript(
        ({ ahead, key }) => {
          const now = Date.now.bind(Date);
          Date.now = () => now() + ahead;
          // One courier's errand is behind them, so that this one brings the first title.
          if (!localStorage.getItem(key))
            localStorage.setItem(key, JSON.stringify({ record: { rev: 1, xp: { merchants: 1 } } }));
        },
        { ahead: day - Date.now(), key },
      );
      const open = async () => {
        await page.goto('/?quality=low');
        await expect(page.getByTestId('quest-tracker')).toBeVisible({ timeout: 240_000 });
      };
      const call = page.getByTestId('work-call');
      const book = page.getByTestId('captain-log');
      const tracker = page.getByTestId('quest-tracker');
      const moment = page.getByTestId('log-moment');
      await open();

      await dockAt(page, 'Venice');
      const signs = page.getByTestId('quay-giver');
      const board = signs.filter({ hasText: 'Notice board' });
      await expect(board).toHaveAttribute('data-figure', 'Quay • notice board', { timeout: 90_000 });
      await expect(board.locator('.quest-mark')).toHaveText('!');
      await call.getByRole('button', { name: 'Read it' }).click();
      // The first board loads the list of sea routes.
      await expect(book.getByTestId('board').locator('> li')).toHaveCount(3, { timeout: 60_000 });
      expect(await book.evaluate((el) => el.scrollWidth - el.clientWidth), 'nothing is cut off at the side').toBe(0);
      const paper = book.locator('[data-span="hop"]');
      await expect(paper).toContainText('Sealed letters for Marghera');
      await expect(paper).toContainText('A personal matter');
      await expect(paper).toContainText('What is at stake');
      await expect(paper).not.toContainText(/\d silver|experience|renown/);
      await paper.getByRole('button', { name: /^Take this/ }).click();
      const hand = book.getByTestId('commission');
      await expect(hand).toContainText('Dock at Marghera');
      await expect(hand).toBeFocused();
      await expect(book.locator('[data-take]').first()).toBeDisabled();
      // "Give it up?" is about this paper. Another tab puts the next one in its place.
      await hand.getByRole('button', { name: 'Give it up' }).click();
      const yes = hand.getByRole('button', { name: 'Yes, give it up' });
      await expect(yes).toBeVisible();
      const otherTab = (paper?: string) =>
        page.evaluate(
          ([key, paper]) => {
            const saved = JSON.parse(localStorage.getItem(key!)!) as { task: { rev: number; now: { key: string } } };
            const was = saved.task.now.key;
            saved.task.rev++;
            saved.task.now.key = paper ?? was;
            localStorage.setItem(key!, JSON.stringify(saved));
            dispatchEvent(new StorageEvent('storage', { key }));
            return was;
          },
          [key, paper],
        );
      const own = await otherTab('another-paper');
      await expect(yes).toHaveCount(0);
      await expect(hand.getByRole('button', { name: 'Give it up' })).toBeVisible();
      await otherTab(own);
      await expect(yes, 'the question was about the paper before').toHaveCount(0);
      await hand.getByRole('button', { name: 'Give it up' }).click();
      await expect(yes).toBeVisible();
      await otherTab();
      await expect(yes, 'the other tab moved the same paper on').toHaveCount(0);
      await hand.getByRole('button', { name: 'Give it up' }).click();
      await hand.getByRole('button', { name: 'Keep it' }).click();
      await page.keyboard.press('Escape');
      await expect(tracker).toContainText('Sealed letters for Marghera');
      await expect(board).toHaveCount(0);

      // A reload on the way, on a line that loses the words: the tracker says at once where to go.
      // The dev server serves them by name, a build in the separate tales chunk.
      const words = /callings\/tales\.json|\/tales-/;
      let lost = 0;
      await page.route(words, (route) => (lost++, route.abort()));
      await open();
      expect(await tracker.textContent()).toContain('Sealed letters for Marghera');
      // The slips and the log each ask for them, and the browser reports both. Nothing else may go wrong.
      const report = 'console.error: Failed to load resource: net::ERR_FAILED';
      await expect.poll(() => consoleErrors, { timeout: 60_000 }).toEqual([report, report]);
      expect(lost).toBe(2);
      // The log cannot open without them. It says so and leaves the helm free, and the next press opens it.
      consoleErrors.length = 0;
      const note = page.getByText('The log did not load. Check the connection and open it again.');
      const log = tracker.locator('button[aria-haspopup="dialog"]').first();
      await log.click();
      await expect(note).toBeVisible();
      await page.unroute(words);
      await log.click();
      await expect(book.getByTestId('commission')).toContainText('Sealed letters for Marghera');
      await page.keyboard.press('Escape');
      await expect(book).toHaveCount(0);
      for (const error of consoleErrors) expect(error).toMatch(/ERR_FAILED|dynamically imported module/);
      consoleErrors.length = 0;
      // Then the chart: the mark stands on Marghera.
      if (name === 'phone')
        await page
          .getByRole('button', { name: /^Chart$/ })
          .first()
          .click();
      else await page.keyboard.press('m');
      const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
      await atlas.getByRole('button', { name: 'Goal · Sealed letters for Marghera · Marghera' }).click(); // run-time name: 'Goal · ' + the paper + the port, in WorldAtlas.vue
      await atlas.getByText('More about this place').click();
      await atlas.getByRole('button', { name: 'Start solo here' }).click();

      await dockAt(page, 'Marghera');
      // It waits behind the slip for the town, and without a GPU the page stands still while the quay is drawn.
      await expect(moment).toContainText('Next: choose how it ends', { timeout: 60_000 });
      const patron = signs.filter({ hasText: 'Vidal Montaner' });
      await expect(patron).toHaveAttribute('data-figure', 'Quay • vidal', { timeout: 90_000 });
      await expect(patron.locator('.quest-mark')).toHaveText('?');
      await expect(patron).toHaveAccessibleName(/Waiting for you.*Vidal Montaner/);
      await expect(call).toContainText('Vidal Montaner');
      await patron.click({ timeout: 60_000 });
      const sealed = book.locator('article').first();
      await expect(sealed).toContainText('Right here in Marghera');
      // What an end costs is said, and that both pay. What they bring waits until it is done.
      await expect(book.locator('article').nth(1)).toContainText('Vidal is let down');
      await expect(book.getByTestId('commission')).not.toContainText(/\d silver|experience|renown|your friend/);
      await sealed.getByRole('button').click();

      const over = book.getByTestId('hand-over');
      await expect(over).toHaveText('Hand it over');
      const before = await silver(page);
      await page.keyboard.press('Escape');
      await expect(patron).toBeVisible();
      await expect(call).toHaveAttribute('data-kind', 'over');
      await page.keyboard.press('e');
      await expect(patron).toHaveCount(0);
      await expect(call).toHaveAttribute('data-kind', 'trait');
      // Everything it brought, on one sheet that stays until it is put away. A reload before that shows it again.
      await expect(moment).toContainText('Mission accomplished', { timeout: 60_000 });
      const pay = Number(/\+([\d.]+) silver/.exec((await moment.textContent())!)![1]);
      await expect.poll(() => silver(page)).toBeCloseTo(before + pay, 2);
      for (const words of ['A new title: Courier', '+5 renown', 'Vidal is your friend now', 'What comes next'])
        await expect(moment).toContainText(words);
      await moment.getByRole('button', { name: 'Well done' }).click();
      await expect(moment).toHaveCount(0);
      await call.getByRole('button', { name: 'Choose', exact: true }).click();
      await expect(over).toHaveCount(0);
      await expect(book.locator('[data-calling="merchants"]')).toContainText('Courier');

      const trait = book.locator('[data-trait="good-master"]');
      await expect(book.getByTestId('paid-errand')).toContainText('+' + pay.toFixed(2).replace('.00', '') + ' silver');
      await trait.click();
      await expect(trait).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');

      await open();
      if (name === 'desktop') await expect(page.getByLabel('Captain and ship')).toContainText('Courier');
      const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!) as unknown, key);
      expect(saved).toMatchObject({
        record: { xp: { merchants: 2 }, traits: ['good-master'], regard: { vidal: 1 } },
        task: { now: null },
      });
      expect(await silver(page)).toBeCloseTo(before + pay, 2);
      await expect(moment, 'told once').toHaveCount(0);
    });
  });

test.describe('a phone held sideways', () => {
  test.use({ viewport: { width: 667, height: 375 }, hasTouch: true });

  test('news of a town in trouble leaves the commission readable, at sea and ashore', async ({ page }) => {
    test.setTimeout(5 * 60_000);
    /** Fever in Alicante, on its worst day. */
    const outbreak = Date.parse('2026-06-21T13:30:00Z');
    await page.addInitScript((ahead) => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + ahead;
    }, outbreak - Date.now());
    const told = 'maestrale.solo.crisis-told.v1';
    await page.goto('/?quality=low');
    const tracker = page.getByTestId('quest-tracker');
    await expect(tracker).toBeVisible({ timeout: 240_000 });
    await page.evaluate((key) => {
      const goals = ['first-sail', 'first-dock', 'first-profit'];
      const entries = goals.map((id) => ({ kind: 'goal', id, at: Date.now(), near: null }));
      localStorage.setItem('maestrale.captain.log.v1', JSON.stringify({ counters: {}, hailed: [], entries }));
      const ports = { home: 'gn-3164603', there: 'gn-3171286', near: 'gn-3175980', km: 22, nearKm: 71 };
      const offer = { key: 'a', work: 'lost-sword', span: 'hop', good: null, until: Date.now() + 1e7, ...ports };
      const now = { ...offer, leg: 0, count: 0, crews: [], end: null };
      localStorage.setItem(key, JSON.stringify({ record: { rev: 1 }, task: { rev: 1, now } }));
    }, key);
    const ribbon = page.getByTestId('sea-banner').locator('.ribbon.crisis');
    const clear = async (where: string) => {
      await expect(ribbon).toContainText('fever outbreak', { timeout: 120_000 });
      await expect(tracker).toContainText('The sword he lost at cards');
      const [news, goal] = [await ribbon.boundingBox(), await tracker.boundingBox()];
      const apart = news!.y >= goal!.y + goal!.height || news!.y + news!.height <= goal!.y;
      expect(apart, where + ': ' + JSON.stringify({ news, goal })).toBe(true);
    };
    for (const width of [667, 740]) {
      await page.setViewportSize({ width, height: 375 });
      await page.evaluate((k) => localStorage.removeItem(k), told);
      await page.reload();
      await clear('at sea, ' + width + ' px wide');
    }
    // Told at sea, so nothing is said until the page forgets it, on the way in.
    await page.reload();
    await expect(tracker).toBeVisible({ timeout: 120_000 });
    await page.evaluate((k) => localStorage.removeItem(k), told);
    await dockAt(page, 'Venice');
    await clear('ashore');
  });
});
