import { test, expect, type Page } from '@playwright/test';

test('journeys-bank transfers silver between Venice and Genoa across a reload', async ({ page }) => {
  test.setTimeout(600000);
  const tag = 'bank' + process.env.FLEET_RUN;
  const login = await page.request.post('/api/v1/auth/login', {
    data: { email: 'gsea-' + tag + '@example.com', password: 'harbour-' + tag + '-pass' },
  });
  expect(login.ok()).toBe(true);
  await page.goto('/account/captains');
  const links: string[] = [];
  for (const port of ['Venice', 'Genoa']) {
    const name = port + ' ' + tag;
    await page.getByLabel("Captain's name").fill(name);
    await page.getByLabel('Home port').selectOption({ label: port });
    await page.getByRole('button', { name: 'Commission captain' }).click();
    const href = await page.getByRole('link', { name: 'Sail as ' + name }).getAttribute('href');
    links.push(href + '&quality=low');
  }
  const other = await page.context().newPage();
  async function counter(tab: Page, port: string) {
    await tab.getByRole('button', { name: 'Dock at ' + port }).click({ timeout: 180000 });
    await tab.getByRole('button', { name: 'Bank', exact: true }).click({ timeout: 90000 });
    return tab.getByRole('dialog', { name: 'Fleet bank' });
  }
  // The game gives a town six seconds to load. Here it waits for the real backend too, so it gets a minute.
  await page.addInitScript(() => {
    const later = window.setTimeout.bind(window);
    window.setTimeout = ((run: TimerHandler, ms?: number, ...rest: unknown[]) =>
      later(run, ms === 6000 ? 60000 : ms, ...rest)) as typeof window.setTimeout;
  });
  // The first town fails to load, so she stays at her berth. The next one comes when the test says so.
  let townRefused = true;
  let townComes = () => {};
  const town = new Promise<void>((resolve) => (townComes = resolve));
  await page.route(/\/ShoreVisit[.-][^/]*$/, async (route) => {
    if (townRefused) return route.abort();
    await town;
    await route.continue();
  });
  const deposits: string[] = [];
  await page.route('**/api/v1/bank/deposit', async (route) => {
    deposits.push(route.request().postData()!);
    if (deposits.length > 1) return route.continue();
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await route.abort();
  });
  await page.goto(links[0]!);
  await page.getByRole('button', { name: 'Dock at Venice' }).click({ timeout: 180000 });
  await expect(page.getByText('The town did not load.')).toBeAttached({ timeout: 90000 });
  const berth = page.locator('.berth');
  const styles = await berth.getByRole('button', { name: 'Bank', exact: true }).evaluate((bank) => {
    const look = (button: Element) => {
      const { color, backgroundColor, borderTopColor, borderRadius, fontWeight, minHeight } = getComputedStyle(button);
      return { color, backgroundColor, borderTopColor, borderRadius, fontWeight, minHeight };
    };
    return [bank, bank.nextElementSibling!].map(look);
  });
  expect.soft(styles[0], 'the Bank button looks like Go ashore').toEqual(styles[1]);
  // The Market first, then the Bank while the town still loads: the last choice stays in front.
  townRefused = false;
  await berth.getByRole('button', { name: 'Market', exact: true }).click();
  await berth.getByRole('button', { name: 'Bank', exact: true }).click();
  const a = page.getByRole('dialog', { name: 'Fleet bank' });
  await a.getByLabel('Amount in silver').fill('100');
  await a.getByRole('button', { name: 'Deposit' }).click();
  await expect(a).toContainText('No confirmation.');
  await expect(a).toContainText('Deposit of 100.00 silver');
  await expect(a.getByRole('button', { name: 'Drop transfer' })).toHaveCount(0);
  townComes();
  await expect(page.getByRole('region', { name: 'Venice on foot' })).toBeAttached({ timeout: 60000 });
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(a, 'the window stays open as the town opens').toContainText('No confirmation.');
  // Close it, and open it again in the town.
  await a.getByRole('button', { name: 'Close bank' }).click();
  await page.getByRole('button', { name: 'Bank', exact: true }).click();
  await expect(a, 'a fresh statement while the transfer waits').toContainText('Bank 100.00 silver');
  await a.getByRole('button', { name: 'Retry transfer' }).click();
  await expect(a).toContainText('Transfer confirmed.');
  await expect(a).toContainText('Bank 100.00 silver');
  expect(deposits).toHaveLength(2);
  expect(deposits[1]).toBe(deposits[0]);
  // A Bank file that does not come leaves the town its controls, and the same button tries again.
  let bankFile: Promise<void> | false = false;
  let bankComes = () => {};
  await other.route(/\/FleetBank[.-][^/]*$/, async (route) => {
    if (!bankFile) return route.abort();
    await bankFile;
    await route.continue();
  });
  await other.goto(links[1]!);
  await other.getByRole('button', { name: 'Dock at Genoa' }).click({ timeout: 180000 });
  await expect(other.getByRole('region', { name: 'Genoa on foot' })).toBeAttached({ timeout: 90000 });
  await other.getByRole('button', { name: 'Bank', exact: true }).click();
  const again = other.getByRole('button', { name: 'Bank did not open. Try again.' });
  await expect(again).toBeVisible();
  await expect(other.getByTestId('port-board')).toBeVisible();
  // The last choice counts: the notes opened while the file is on its way stay alone.
  bankFile = new Promise<void>((resolve) => (bankComes = resolve));
  await again.click();
  await expect(other.getByRole('button', { name: 'Opening bank…' })).toBeVisible();
  await other.getByRole('button', { name: 'News & notes' }).click();
  const notes = other.getByRole('dialog', { name: 'Market notes' });
  const arrived = other.waitForResponse(/\/FleetBank[.-][^/]*$/);
  bankComes();
  await (await arrived).finished();
  await other.waitForTimeout(1000);
  await expect(other.getByRole('dialog')).toHaveCount(1);
  await notes.getByRole('button', { name: 'Close notes' }).click();
  await other.getByRole('button', { name: 'Bank', exact: true }).click();
  const ashore = other.getByRole('dialog', { name: 'Fleet bank' });
  await expect(ashore).toContainText('Bank 100.00 silver');
  await ashore.getByRole('button', { name: 'Close bank' }).click();
  await other.getByTestId('port-board').click();
  await other.getByRole('button', { name: 'Bank', exact: true }).click({ timeout: 60000 });
  const b = other.getByRole('dialog', { name: 'Fleet bank' });
  await b.getByLabel('Amount in silver').fill('50');
  await expect(b).toContainText('Total debit 50.50 silver');
  // Lose the first docking request and then the successful withdrawal response.
  let docks = 0;
  const transfers: string[] = [];
  await other.route('**/api/v1/movement/dock/*', (route) => (++docks === 1 ? route.abort() : route.continue()));
  await other.route('**/api/v1/bank/withdraw', async (route) => {
    transfers.push(route.request().postData()!);
    if (transfers.length > 1) return route.continue();
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await route.abort();
  });
  await b.getByRole('button', { name: 'Withdraw' }).click();
  await expect(b).toContainText('Withdrawal of 50.00 silver has not left.');
  await expect(b.getByRole('button', { name: 'Drop transfer' })).toBeVisible();
  const retry = b.getByRole('button', { name: 'Retry transfer' });
  await retry.click();
  await expect(b).toContainText('No confirmation.');
  await retry.click();
  await expect(b).toContainText('Bank 49.50 silver');
  expect(docks).toBe(2);
  expect(transfers).toHaveLength(2);
  expect(transfers[1]).toBe(transfers[0]);
  // Reload the ship at the berth first so the other tab stays ashore during the sea load.
  for (const [tab, port, purse] of [
    [other, 'Genoa', '50.00'],
    [page, 'Venice', '200.00'],
  ] as const) {
    await tab.reload();
    const bank = await counter(tab, port);
    await expect(bank).toContainText('Bank 49.50 silver');
    await expect(bank).toContainText('Purse ' + purse + ' silver');
    await expect(bank).toContainText('Fee -0.50');
  }
});
