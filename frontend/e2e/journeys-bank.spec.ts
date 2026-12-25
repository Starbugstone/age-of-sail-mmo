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
  // The town of the first dock comes only after the bank was opened from the berth.
  let townComes = () => {};
  const town = new Promise<void>((resolve) => (townComes = resolve));
  await page.route(/\/ShoreVisit[.-][^/]*$/, async (route) => {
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
  const berth = page.locator('.berth');
  // Read at once: the game gives a town six seconds to load.
  const styles = await berth.getByRole('button', { name: 'Bank', exact: true }).evaluate((bank) => {
    const look = (button: Element) => {
      const { color, backgroundColor, borderTopColor, borderRadius, fontWeight, minHeight } = getComputedStyle(button);
      return { color, backgroundColor, borderTopColor, borderRadius, fontWeight, minHeight };
    };
    return [bank, bank.nextElementSibling!].map(look);
  });
  expect.soft(styles[0], 'the Bank button looks like Go ashore').toEqual(styles[1]);
  await berth.getByRole('button', { name: 'Bank', exact: true }).click();
  const a = page.getByRole('dialog', { name: 'Fleet bank' });
  await a.getByLabel('Amount in silver').fill('100');
  await a.getByRole('button', { name: 'Deposit' }).click();
  await expect(a).toContainText('No confirmation.');
  townComes();
  await expect(page.getByRole('region', { name: 'Venice on foot' })).toBeAttached({ timeout: 60000 });
  await expect(a, 'the window stays open as the town opens').toContainText('No confirmation.');
  // Close it, and open it again in the town.
  await a.getByRole('button', { name: 'Close bank' }).click();
  await page.getByRole('button', { name: 'Bank', exact: true }).click();
  await a.getByRole('button', { name: 'Retry transfer' }).click();
  await expect(a).toContainText('Transfer confirmed.');
  await expect(a).toContainText('Bank 100.00 silver');
  expect(deposits).toHaveLength(2);
  expect(deposits[1]).toBe(deposits[0]);
  await other.goto(links[1]!);
  const ashore = await counter(other, 'Genoa');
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
