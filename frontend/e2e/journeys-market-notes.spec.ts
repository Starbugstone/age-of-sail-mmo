import { test, expect, type Page } from '@playwright/test';
import type { MarketBook } from '../apps/ocean-lab/src/atlas/marketBook';

test('journeys-market-notes keeps the giver and docking time across two browsers', async ({
  browser,
  page,
  baseURL,
}) => {
  test.setTimeout(600000);
  async function launch(tab: Page, role: string) {
    await tab.setViewportSize({ width: 980, height: 600 });
    const tag = role + process.env.FLEET_RUN;
    const login = await tab.request.post('/api/v1/auth/login', {
      data: { email: 'gsea-' + tag + '@example.com', password: 'harbour-' + tag + '-pass' },
    });
    expect(login.ok()).toBe(true);
    await tab.goto('/account/captains');
    await tab.getByLabel("Captain's name").fill(tag);
    await tab.getByLabel('Home port').selectOption({ label: 'Venice' });
    await tab.getByRole('button', { name: 'Commission captain' }).click();
    const href = await tab.getByRole('link', { name: 'Sail as ' + tag }).getAttribute('href');
    await tab.goto(href + '&quality=low');
    await tab.getByRole('button', { name: 'Dock at Venice' }).waitFor({ timeout: 240000 });
    return tag;
  }
  async function dock(tab: Page) {
    await tab.getByRole('button', { name: 'Dock at Venice' }).press('Enter', { timeout: 60000 });
    await expect(tab.getByLabel('Docking news')).toContainText('Venice', { timeout: 90000 });
  }
  async function entry(tab: Page) {
    const book = (await (await tab.request.get('/api/v1/market-book?port=gn-3164603')).json()) as MarketBook;
    return book.entries['gn-3164603']!;
  }
  // Two walkable ports need independent software WebGL processes.
  const other = await browser
    .browserType()
    .launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const receiver = await other.newPage({ baseURL });
    const [name, giver] = await Promise.all([launch(receiver, 'reader'), launch(page, 'giver')]);
    await dock(receiver);
    await dock(page);
    const original = await entry(page);
    expect(original.source).toBe('docked');
    expect(original.observedAt).toBeGreaterThan((await entry(receiver)).observedAt);
    // The reply to the offer is lost, and then the tavern's own reading of the notes is refused.
    const offers: string[] = [];
    let readsRefused = 0;
    await page.route('**/api/v1/market-notes', async (route) => {
      if (route.request().method() === 'POST') {
        offers.push(route.request().postData()!);
        if (offers.length > 1) return route.continue();
        expect((await route.fetch()).ok()).toBe(true);
        return route.abort();
      }
      if (offers.length !== 1) return route.continue();
      readsRefused++;
      return route.fulfill({ status: 409, json: { error: { code: 'dock_required', message: 'Dock first.' } } });
    });
    const mine = page.getByRole('dialog', { name: 'Market notes' });
    await page.getByText('News & notes', { exact: true }).click();
    await page.getByLabel('Recipient captain').fill(name);
    await page.getByText('Send offer', { exact: true }).click();
    const again = mine.getByRole('button', { name: 'Retry command' });
    await expect(again).toBeVisible({ timeout: 30000 });
    await mine.getByRole('button', { name: 'Close notes' }).click();
    await page.getByTestId('port-tavern').click();
    await expect(page.getByRole('dialog')).toContainText('Tavern', { timeout: 90000 });
    await expect.poll(() => readsRefused).toBe(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByText('News & notes', { exact: true }).click();
    await expect(again, 'the refused reading says nothing about the offer').toBeVisible();
    await again.click();
    await expect(mine).toContainText('Offer sent', { timeout: 30000 });
    expect(offers).toEqual([offers[0], offers[0]]);
    await receiver.getByText('News & notes', { exact: true }).click();
    const notes = receiver.getByRole('dialog', { name: 'Market notes' });
    await notes.getByText('Accept gift').click();
    await expect(notes).toContainText('from ' + giver, { timeout: 30000 });
    expect(await entry(receiver)).toEqual({ ...original, source: 'shared', sourceRef: giver });
  } finally {
    await other.close();
  }
});
