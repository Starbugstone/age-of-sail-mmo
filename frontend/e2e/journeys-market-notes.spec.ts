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
    await page.getByText('News & notes', { exact: true }).click();
    await page.getByLabel('Recipient captain').fill(name);
    await page.getByText('Send offer', { exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Market notes' })).toContainText('Offer sent', { timeout: 30000 });
    await receiver.getByText('News & notes', { exact: true }).click();
    const notes = receiver.getByRole('dialog', { name: 'Market notes' });
    await notes.getByText('Accept gift').click();
    await expect(notes).toContainText('shared Captain ' + giver, { timeout: 30000 });
    expect(await entry(receiver)).toEqual({ ...original, source: 'shared', sourceRef: 'Captain ' + giver });
  } finally {
    await other.close();
  }
});
