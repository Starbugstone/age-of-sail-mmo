import type { Page } from '@playwright/test';
import { expect, test } from './support/lab';

/**
 * The wreck on the sandbar, solo, through the real game (docs/quest-presence.md): a ship aground under a gold
 * sign, a mark on the chart, an end that can be seen, and her owner on the quay when the promise is due.
 */
const key = 'maestrale.captain.story.v1';
type Seen = {
  pos: { x: number; z: number };
  headingRad: number;
  tale?: { id: string; choice?: string; hulls: string[] };
};
const look = (page: Page) =>
  page.evaluate(() => (window as unknown as { __maestrale: { inspect(): Seen } }).__maestrale.inspect());
const story = (state: object) => ({
  // With this seed the boat comes back with the timber, and her owner hears of it.
  seed: 1,
  dress: '',
  state: { count: 6, open: null, threads: [], done: [], finds: {}, seaAt: 4e12, quayAt: 4e12, ...state },
});

test.use({ actionTimeout: 40_000 });

test('a wreck lies where the story says, goes down once she is stripped, and her owner waits on the quay', async ({
  page,
  consoleErrors,
}) => {
  test.setTimeout(8 * 60_000);
  await page.setViewportSize({ width: 1100, height: 720 });
  const save = (state: object) =>
    page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [key, JSON.stringify(story(state))]);
  const helm = async () => {
    await page.goto('/?quality=low');
    await expect(page.getByTestId('quest-tracker')).toBeVisible({ timeout: 240_000 });
  };
  await helm();
  const venice = await page.getByTestId('quick-actions').getAttribute('data-port');
  const { pos, headingRad } = await look(page);
  const wreck = { x: pos.x + 110 * Math.sin(headingRad + 0.12), z: pos.z + 110 * Math.cos(headingRad + 0.12) };
  await save({ open: { id: 'wreck-shallows', at: 'sea', port: venice, ...wreck, until: 4e12 } });
  await helm();

  // The hull, the bar and what floats round them, under the sign of something new.
  await expect
    .poll(async () => (await look(page)).tale, { timeout: 60_000 })
    .toMatchObject({ id: 'wreck-shallows', hulls: ['drawn'] });
  const sign = page.locator('.sea-mark');
  await expect(sign).toBeVisible({ timeout: 60_000 });
  await expect(sign.locator('.quest-mark')).toHaveText('!');
  await expect(sign).toContainText('Wreck on the Sandbar');

  await page.getByTestId('story-call').getByRole('button', { name: 'What is it?' }).click();
  const book = page.getByTestId('story');
  await expect(book).toContainText('A personal matter');
  await expect(book).toContainText('What is at stake');
  await expect(book).not.toContainText(/\+\d|% chance/);
  await book.getByRole('button', { name: 'Send your boat across to empty her' }).click();
  await expect(book.getByTestId('story-changes')).toContainText('+4 timber');
  // She is still there behind the page, and goes down once it is closed.
  expect((await look(page)).tale!.choice).toBeUndefined();
  await book.getByRole('button', { name: 'Close' }).click();
  await expect.poll(async () => (await look(page)).tale?.choice, { timeout: 30_000 }).toBe('salvage');
  await expect(sign).toBeHidden();
  expect((await look(page)).tale!.hulls).toEqual(['drawn']);
  await expect.poll(async () => (await look(page)).tale?.hulls, { timeout: 90_000 }).toEqual(['gone']);

  // A day later a man is asking about timber from a wreck.
  await page.evaluate((k) => {
    const saved = JSON.parse(localStorage.getItem(k)!) as { state: { threads: { id: string; from: number }[] } };
    saved.state.threads.find(({ id }) => id === 'wreck-owner')!.from = 1;
    localStorage.setItem(k, JSON.stringify(saved));
  }, key);
  await helm();
  await expect(page.locator('.port-name').filter({ hasText: 'Venice' }).locator('.quest-mark')).toHaveText('?', {
    timeout: 60_000,
  });
  await page.keyboard.press('m');
  await expect(page.getByTestId('quest-pin')).toHaveAttribute('aria-label', /^Waiting for you · /);
  await page.keyboard.press('m');
  await page.getByTestId('quick-dock').filter({ hasText: 'Venice' }).click({ timeout: 60_000 });
  await expect(page.getByTestId('port-board')).toBeVisible({ timeout: 90_000 });
  const owner = page.getByTestId('quay-giver').filter({ hasText: 'Wreck owner' });
  await expect(owner.locator('.quest-mark')).toHaveText('?', { timeout: 90_000 });
  expect(consoleErrors).toEqual([]);
});
