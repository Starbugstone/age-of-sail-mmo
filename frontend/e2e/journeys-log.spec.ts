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
