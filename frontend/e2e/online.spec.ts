import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';
import { test, expect, type Browser, type ConsoleMessage, type Page } from '@playwright/test';

// Online build against the local backend: `make journeys-online` (LAB_MODE=online, the Vite proxy to
// php, Mailpit at MAILPIT_URL). Each test collects console errors and allows only the expected ones.
const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';
const LIGHT = '/?quality=low';
/** All a guest voyage may call: its server identity and the shared sea (docs/movement-sync.md#guests). */
const GUEST_API =
  /^\/api\/v1\/(auth\/guest|market-book|movement\/(join|intent|sync|leave|anchor\/(down|up)|dock\/gn-\d+|hail\/-?\d+))$/;
/** Loading the Mediterranean coast in software WebGL under a loaded host. */
const WORLD_MS = 180_000;

/** Console errors except the browser's own log of an expected failed call to one of `paths`. */
function consoleErrors(page: Page, paths: readonly string[] = []): string[] {
  const errors: string[] = [];
  const expected = (m: ConsoleMessage) =>
    m.text().startsWith('Failed to load resource') && paths.includes(new URL(m.location().url).pathname);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message} ${e.stack ?? ''}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !expected(m)) errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}

/** API calls other than the session check, to prove what a guest voyage talks to. */
function apiCalls(page: Page): string[] {
  const calls: string[] = [];
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/api/') && path !== '/api/v1/auth/session') calls.push(path);
  });
  return calls;
}

/** The confirmation link from Mailpit, as a same-origin path: the email points at DEFAULT_URI, not the lab. */
async function verifyPath(email: string): Promise<string> {
  const query = encodeURIComponent(`to:"${email}"`);
  let id = '';
  await expect
    .poll(
      async () => {
        const found = (await (await fetch(`${MAILPIT}/api/v1/search?query=${query}`)).json()) as {
          messages: { ID: string }[];
        };
        id = found.messages[0]?.ID ?? '';
        return id;
      },
      { timeout: 30_000, message: `confirmation email to ${email} in Mailpit` },
    )
    .not.toBe('');
  const message = (await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json()) as { Text: string };
  const link = /https?:\/\/\S+\/verify-email\?token=[^\s"<>]+/.exec(message.Text)?.[0];
  if (!link) throw new Error(`no /verify-email link in the email to ${email}`);
  const url = new URL(link);
  return url.pathname + url.search;
}

/** Game keys in this browser: the island lab's, the account layer's and the solo voyage's. */
const gameKeys = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('aos.') || k.startsWith('maestrale.')));

const sailing = (page: Page) => page.getByRole('main', { name: 'Mediterranean sailing' });
async function boardShip(page: Page) {
  await page.getByRole('button', { name: 'Back to town' }).click();
  await page.getByTestId('port-board').click();
  await expect(page.getByRole('button', { name: 'Undock' })).toBeVisible({ timeout: WORLD_MS });
}

/** The ship starts at the Venice quay, stopped with sails furled: open its market from the HUD. */
async function openVeniceMarket(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Dock at Venice' }).click({ timeout: WORLD_MS });
  await page.getByTestId('port-market').click({ timeout: WORLD_MS });
  await expect(market(page)).toBeVisible({ timeout: WORLD_MS });
}
const market = (page: Page) => page.getByRole('region', { name: 'Local market' });
const purseText = (page: Page) => market(page).locator('strong').first();

/** The shared-sea client holds a live session with an epoch (`window.__aosMultiplayer`, src/multiplayer). */
const liveOnSea = (page: Page) =>
  page.waitForFunction(
    () => {
      type Inspect = { state: string; epoch: number | null };
      const mp = (window as unknown as { __aosMultiplayer?: { inspect(): Inspect } }).__aosMultiplayer?.inspect();
      return mp?.state === 'live' && (mp.epoch ?? 0) > 0;
    },
    null,
    { timeout: WORLD_MS },
  );

interface Board {
  purse: number;
  hold: Record<string, number>;
  cost?: { hold: Record<string, number | null> };
  index?: { goods: Record<string, { average: number; ports: number }> };
}

test('online build opens the front door before the world loads', async ({ page }) => {
  const errors = consoleErrors(page);
  const session = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/auth/session');
  await page.goto(LIGHT);
  expect(await (await session).json()).toMatchObject({ authenticated: false });
  await expect(page.locator('meta[name="aos-build-mode"]')).toHaveAttribute('content', 'online');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect(sailing(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

// Signing in before confirming is a 403, which the browser logs. It is the only console error allowed.
test('register, confirm, sign in, buy at the Venice quay, reload, refit and inspect the captain', async ({ page }) => {
  const errors = consoleErrors(page, ['/api/v1/auth/login']);
  test.setTimeout(900_000);
  const tag = Date.now().toString(36).slice(-6);
  const email = `pcli-${tag}@example.com`;
  const name = `Captain ${tag}`;
  const password = `harbour-${tag}-pass`;

  await page.goto(LIGHT);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Captain name').fill(name);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();

  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Confirm your email address first');

  await page.goto(await verifyPath(email));
  await page.getByRole('button', { name: 'Confirm email address' }).click();
  await expect(page.getByRole('heading', { name: 'Email confirmed' })).toBeVisible();

  await page.goto(LIGHT);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // An account without a captain commissions one first, choosing a name and home port (docs/captains.md).
  await expect(page.getByRole('heading', { name: 'Commission your first captain' })).toBeVisible({ timeout: 30_000 });
  await commissionCaptain(page, name, 'Venice');
  await expect(page.getByRole('link', { name: 'Play', exact: true })).toHaveAttribute('href', '/');
  await page.goto(LIGHT);

  // The Mediterranean game loads and joins the shared sea; the HUD names the captain.
  await expect(sailing(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('captain-name')).toHaveText(name, { timeout: WORLD_MS });
  await liveOnSea(page);
  const ports = page.getByRole('list', { name: 'Ports in view' });
  await expect(ports.getByRole('listitem').filter({ hasText: 'Venice' })).toBeVisible({ timeout: WORLD_MS });
  await expect(page.getByTestId('guest-warning')).toHaveCount(0);

  // Buy at the quay: the shared market debits the server-held purse.
  const boardAnswer = page.waitForResponse(
    (r) => /^\/api\/v1\/markets\/gn-\d+$/.test(new URL(r.url()).pathname) && r.request().method() === 'GET',
  );
  await openVeniceMarket(page);
  const marketPath = new URL((await boardAnswer).url()).pathname;
  await expect(market(page)).toContainText('Shared market');
  const before = (await (await page.request.get(marketPath)).json()) as { board: Board };
  // The trade desk: select the good in the ledger, then set the quantity on the order slip.
  await market(page).getByTestId('market-grain').click();
  await market(page).getByRole('spinbutton', { name: 'Quantity of Grain' }).fill('5');
  // The server sells only to a ship holding a live movement lease. A software-GL tab on a loaded host
  // can let it lapse ("Rejoin the ship"); the client renews it, so a captain would simply try again.
  const status = market(page).getByRole('status');
  for (let attempt = 1; ; attempt++) {
    await liveOnSea(page);
    await market(page).getByRole('button', { name: 'Buy Grain' }).click();
    await expect(status).toContainText(/Bought|Rejoin the ship/, { timeout: 30_000 });
    if (!(await status.textContent())?.includes('Rejoin the ship') || attempt === 3) break;
  }
  await expect(status).toContainText(/Bought 5 × Grain for \d+\.\d\d silver \(avg \d+\.\d\d\)\./);
  const after = (await (await page.request.get(marketPath)).json()) as { board: Board };
  expect(after.board.hold.grain).toBe((before.board.hold.grain ?? 0) + 5);
  expect(after.board.purse).toBeLessThan(before.board.purse);
  await expect(purseText(page)).toHaveText(`${(after.board.purse / 100).toFixed(2)} silver`);
  // Only Venice's own goods, priced against the server's map average, with the price paid for the hold.
  const grain = market(page).getByTestId('cargo-grain');
  const paid = Math.round(after.board.cost!.hold.grain! / after.board.hold.grain!);
  await expect(grain.getByTestId('paid-hold')).toHaveText(`Paid ${(paid / 100).toFixed(2)} each`);
  await expect(market(page).getByTestId('market-grain').getByTestId('versus-average')).toContainText(
    /map average of \d+\.\d\d/,
  );
  await expect(market(page).getByTestId('market-glass')).toContainText('Made here');
  // Trade leads come from the server's survey: the glass row names its most profitable buyer.
  type Lead = { km: number; units: number; profit: number | null; proceeds: number };
  const { leads } = (await (await page.request.get(marketPath + '/leads')).json()) as {
    leads: { buy: Record<string, Lead[]> };
  };
  const value = (l: Lead) => l.profit ?? l.proceeds;
  const glassLead = [...leads.buy.glass!].sort((a, b) => value(b) - value(a) || a.km - b.km)[0]!;
  await expect(market(page).getByTestId('market-glass')).toContainText(glassLead.units.toLocaleString('en') + ' → ');
  await expect(market(page).getByTestId('market-glass')).toContainText(glassLead.km.toLocaleString('en') + ' km');
  await expect(market(page).getByTestId('market-spices')).toHaveCount(0);
  await expect(market(page).getByTestId('market-rumours')).toContainText('Word on the quay');
  expect(after.board.index!.goods.glass!.ports).toBeGreaterThan(1);

  // The price history opens from the board and ends at this port's live public price.
  const historyAnswer = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/v1/markets/history/grain' && new URL(r.url()).search !== '',
  );
  await market(page).getByRole('button', { name: 'Price history of Grain' }).click();
  const { history } = (await (await historyAnswer).json()) as {
    history: { port: string; ports: number; live: { buy: number; sell: number } };
  };
  expect(history.port).toBe(marketPath.split('/').pop());
  expect(history.ports).toBe(1);
  const chart = market(page).getByRole('region', { name: 'Price history' });
  await expect(chart.getByRole('heading', { level: 3 })).toHaveText('Grain at Venice');
  await expect(chart).toContainText('Buy ' + (history.live.buy / 100).toFixed(2));
  await expect(chart).toContainText('Sell ' + (history.live.sell / 100).toFixed(2));
  await chart.getByRole('group', { name: /^Grain at Venice\./ }).focus();
  await page.keyboard.press('End');
  await expect(chart.locator('figcaption')).toContainText(
    'Live price now · Buy ' + (history.live.buy / 100).toFixed(2) + ' · Sell ' + (history.live.sell / 100).toFixed(2),
  );
  const mapAnswer = page.waitForResponse((r) => r.url().endsWith('/api/v1/markets/history/grain'));
  await chart.getByRole('radio', { name: 'Map average' }).check();
  expect((await mapAnswer).status()).toBe(200);
  await expect(chart.getByRole('heading', { level: 3 })).toContainText(/Grain · map average of \d+ towns/);
  await chart.getByRole('button', { name: '‹ Back' }).click();
  await expect(grain).toBeVisible();

  // The product search reads only the visible page. It uses this captain's actual paid cost.
  const calls = apiCalls(page);
  const offersAnswer = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/markets/product/grain',
  );
  await market(page).getByRole('button', { name: 'Find ports for Grain' }).click();
  const reply = await offersAnswer;
  expect(reply.status()).toBe(200);
  expect(reply.request().headers()['x-maestrale-captain']).toMatch(/^[1-9]\d*$/);
  const { offers } = (await reply.json()) as {
    offers: { port: string; buy: number; sell: number; stockBand: string; roomBand: string }[];
  };
  expect(offers).toHaveLength(8);
  const campalto = offers[0]!;
  expect(campalto.port).toBe('gn-3181051');
  const first = market(page).getByRole('listitem').first();
  await expect(first).toContainText('Campalto');
  await expect(first).toContainText('Buy ' + (campalto.buy / 100).toFixed(2));
  await expect(first).toContainText('Sell ' + (campalto.sell / 100).toFixed(2));
  expect(Object.keys(campalto).sort()).toEqual(['buy', 'port', 'roomBand', 'sell', 'stockBand']);
  await expect(first).toContainText('Stock · ' + campalto.stockBand);
  await expect(first).toContainText('Room · ' + campalto.roomBand);
  await expect(first).toContainText(((campalto.sell - paid) / 100).toFixed(2) + ' vs paid');
  expect(calls.filter((path) => path.startsWith('/api/v1/markets/'))).toEqual(['/api/v1/markets/product/grain']);
  const sorts = market(page).getByRole('group', { name: 'Sort ports' });
  const sort = (name: string) => sorts.getByRole('button', { name: 'Sort by ' + name });
  const surveyPath = '/api/v1/markets/product/grain/survey';
  const survey = page.waitForResponse((response) => new URL(response.url()).pathname === surveyPath);
  await sort('lowest buy price first').click();
  const { offers: surveyed } = (await (await survey).json()) as { offers: typeof offers };
  const others = surveyed.filter(({ port }) => !marketPath.endsWith('/' + port));
  const lowest = Math.min(...others.map((offer) => offer.buy));
  const highest = Math.max(...others.map((offer) => offer.sell));
  await expect(first).toContainText('Buy ' + (lowest / 100).toFixed(2));
  await expect(first).toContainText('vs paid');
  await market(page).getByLabel('Next ports').click();
  await sort('best gain over the local buy price first').click();
  await expect(first).toContainText('Sell ' + (highest / 100).toFixed(2));
  await expect(first).toContainText('vs here');
  expect(calls.filter((path) => path === surveyPath)).toHaveLength(1);
  await sort('nearest first').click();
  await expect(first).toContainText('vs paid');
  const publicPrices = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/markets/' + campalto.port);
  await first.getByRole('button', { name: 'Compare resale at Campalto' }).click();
  const { board: remote } = (await (await publicPrices).json()) as {
    board: { stock: Record<string, number>; lines?: unknown; quotes: { grain: { sell: number } } };
  };
  expect(remote.stock).toEqual({});
  expect(remote.lines).toBeUndefined();
  expect(remote.quotes.grain.sell).toBe(campalto.sell);
  // Back on the trade desk, the order slip compares the resale at Campalto (posted price online).
  const slip = market(page).getByRole('complementary', { name: 'Order slip' });
  await expect(slip.getByRole('radio', { name: /Campalto/ })).toBeChecked();
  await expect(slip).toContainText('every unit at the posted price there');

  // Reload: the server answers the same purse and hold; nothing of the captain is kept in the browser.
  await page.reload();
  await openVeniceMarket(page);
  await expect(purseText(page)).toHaveText(`${(after.board.purse / 100).toFixed(2)} silver`, { timeout: 30_000 });
  const reloaded = (await (await page.request.get(marketPath)).json()) as { board: Board };
  expect(reloaded.board).toMatchObject({ purse: after.board.purse, hold: { grain: after.board.hold.grain } });
  expect(await gameKeys(page)).toEqual([]);

  await page.getByRole('button', { name: 'Back to town' }).click();
  await page.getByTestId('port-shipyard').click({ timeout: WORLD_MS });
  const yard = page.getByRole('dialog', { name: 'Shipyard' });
  await yard.getByRole('button', { name: 'Fit long sweeps · 55.00 silver' }).click({ timeout: WORLD_MS });
  await expect(yard.getByRole('status')).toContainText('Long sweeps fitted for 55.00 silver');
  const balance = `${((after.board.purse - 5500) / 100).toFixed(2)} silver`;
  await expect(yard).toContainText(balance);
  await boardShip(page);
  await expect(page.getByText('Fitted · Long sweeps')).toBeVisible();
  await page.getByRole('button', { name: 'Inventory', exact: true }).click();
  const inventory = page.getByRole('dialog', { name: 'Inventory' });
  await inventory.getByRole('button', { name: /Grain, 5 of 64/ }).click({ timeout: 30_000 });
  await expect(inventory).toContainText('5 sacks · 250 kg');
  await expect(inventory).toContainText(balance);
  await expect(inventory.getByRole('button', { name: 'Deposit' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(inventory).toBeHidden();
  expect(await gameKeys(page)).toEqual([]);

  // The account can inspect the same gear, cargo and price paid without taking the helm.
  const account = await page.context().newPage();
  const accountErrors = consoleErrors(account);
  try {
    await account.goto('/account');
    await account.locator('.captain-roll-link').filter({ hasText: name }).click();
    const details = account.getByRole('dialog', { name });
    await expect(details).toContainText(balance);
    await expect(details).toContainText('Fitted long sweeps at Venice');
    await expect(details.getByRole('table', { name: 'Cargo in the hold' })).toContainText(
      `${(paid / 100).toFixed(2)} silver`,
    );
    await expect(details).toContainText('250 of 120 000 kg used');
    expect(accountErrors).toEqual([]);
  } finally {
    await account.close();
  }
  await liveOnSea(page);

  // Sign out from the HUD's captain menu: back to the front door.
  await page.getByRole('button', { name: 'Sailing menu' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 120_000 });
  await expect(sailing(page)).toHaveCount(0);
  expect(await (await page.request.get('/api/v1/auth/session')).json()).toMatchObject({ authenticated: false });
  expect(await gameKeys(page)).toEqual([]);
  expect(errors).toEqual([]);
});

// While php is down the proxy answers 502, which the browser logs for the session endpoint.
test('harbour closed while the server is down, then recovers without the demo', async ({ page }) => {
  const errors = consoleErrors(page, ['/api/v1/auth/session']);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' }),
  );
  await page.goto(LIGHT);
  await expect(page.getByRole('heading', { name: 'Harbour closed' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeHidden();
  // The server decides whether guests may sail: no answer, no guest voyage.
  await expect(page.getByRole('button', { name: 'Sail as a guest' })).toHaveCount(0);
  await expect(sailing(page)).toHaveCount(0);

  await page.unroute('**/api/v1/auth/session');
  await page.getByRole('button', { name: 'Try again now' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});

/** The admin's guest-play switch, set on the real session answer so the test does not depend on it. */
async function guestPlay(page: Page, open: boolean): Promise<void> {
  await page.route('**/api/v1/auth/session', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: { ...body, guestPlay: open } });
  });
}

const WARNING = 'Guest voyage — nothing is saved when you leave. Register to keep your captain and cargo.';

test('a guest on a phone sees a failed join and reaches the helm when the server recovers', async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 412, height: 915 });
  const errors = consoleErrors(page, ['/api/v1/movement/join']);
  let unavailable = true;
  await page.route('**/api/v1/movement/join', (route) =>
    unavailable
      ? route.fulfill({ status: 500, json: { error: { code: 'server_error', message: 'Server error.' } } })
      : route.continue(),
  );
  await page.goto(LIGHT);
  await page.getByRole('button', { name: 'Sail as a guest' }).click({ timeout: 30_000 });
  const retry = sailing(page).getByText('Could not join the shared sea. Retrying automatically.');
  await expect(retry).toBeVisible({ timeout: WORLD_MS });
  await expect(sailing(page).getByRole('button', { name: 'Back to sign-in' })).toBeInViewport();
  unavailable = false;
  await liveOnSea(page);
  await expect(sailing(page).getByRole('button', { name: 'Sailing menu' })).toBeInViewport({ timeout: WORLD_MS });
  await expect(retry).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a guest sails the shared sea with a solo market in this page only: no storage, gone on reload', async ({
  page,
}) => {
  const errors = consoleErrors(page);
  const calls = apiCalls(page);
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 980, height: 600 });
  await guestPlay(page, true);
  await page.goto(LIGHT);
  await expect(page.getByText('Nothing is saved when you leave.')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Sail as a guest' }).click();

  const warning = page.getByTestId('guest-warning');
  await expect(warning).toHaveRole('status');
  await expect(warning).toContainText(WARNING, { timeout: 30_000 });
  await expect(warning.getByRole('link', { name: 'Register (ends this voyage)' })).toBeVisible();
  await expect(warning.getByRole('link', { name: 'Sign in (ends this voyage)' })).toBeVisible();
  await expect(page.getByTestId('captain-name')).toHaveCount(0);
  // The server gave this voyage a guest identity, so the ship sails the shared sea.
  await liveOnSea(page);

  // The solo market: a local purchase debits the local purse.
  await openVeniceMarket(page);
  await expect(market(page)).toContainText('Solo market');
  const start = await purseText(page).textContent();
  await market(page).getByTestId('market-grain').click();
  await market(page).getByRole('spinbutton', { name: 'Quantity of Grain' }).fill('25');
  // Twenty-five sacks pay along the curve. Solo prices follow the clock (merchants, regional
  // events), so the quote is read off the button. The posted price is rounded up to a whole soldo,
  // which can outweigh the curve over 25 sacks (about 16 soldi at Venice), so compare below it.
  const buyGrain = market(page).getByRole('button', { name: 'Buy Grain' });
  await expect(buyGrain).toHaveText(/^Buy 25 sacks · \d+\.\d\d$/);
  const quoted = Math.round(Number((await buyGrain.textContent())!.split('·').pop()) * 100);
  const posted = Math.round(
    Number(await market(page).getByTestId('market-grain').locator('.price b').textContent()) * 100,
  );
  expect(quoted).toBeGreaterThan(25 * (posted - 1));
  await buyGrain.click();
  // A merchant call can land between the quote and the click: the order then fills at the new
  // price within the 2% limit, so the receipt is read rather than assumed equal to the quote.
  const receipt = market(page).getByRole('status');
  await expect(receipt).toContainText(/Bought 25 × Grain for \d+\.\d\d silver \(avg \d+\.\d\d\)\./);
  const paid = Math.round(Number(/for (\d+\.\d\d) silver/.exec((await receipt.textContent())!)![1]) * 100);
  expect(Math.abs(paid - quoted)).toBeLessThanOrEqual(Math.floor(quoted / 50));
  await expect(receipt).toContainText(`(avg ${(paid / 2500).toFixed(2)}).`);
  await expect(purseText(page)).not.toHaveText(start ?? '');
  // The solo board surveys its own map: average labels, the price paid and the quay's trade links.
  await expect(market(page).getByTestId('cargo-grain').getByTestId('paid-hold')).toHaveText(
    `Paid ${(Math.round(paid / 25) / 100).toFixed(2)} each`,
  );
  // The average follows the clock too: about 1.86 at rest.
  await expect(market(page).getByTestId('market-grain').getByTestId('versus-average')).toContainText(
    /map average of 1\.[89]\d/,
  );
  await expect(market(page).getByTestId('market-spices')).toHaveCount(0);
  await expect(market(page).getByTestId('market-rumours')).toContainText('fetches a high price at');
  await market(page).getByTestId('market-rumours').locator('summary').click();
  await page.screenshot({ path: 'lab-captures/atlas/market-regional-goods.png' });
  await expect(warning).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect(await gameKeys(page)).toEqual([]);

  // A reload ends the voyage: back at the front door, and a new voyage starts afresh.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sail as a guest' })).toBeVisible({ timeout: 30_000 });
  await expect(sailing(page)).toHaveCount(0);
  expect(await gameKeys(page)).toEqual([]);
  await page.getByRole('button', { name: 'Sail as a guest' }).click();
  await openVeniceMarket(page);
  await expect(purseText(page)).toHaveText(start ?? '');
  // Only the guest identity and the movement routes: no captain, market, weather or economy call.
  expect(calls.filter((path) => !GUEST_API.test(path))).toEqual([]);
  expect(calls).toContain('/api/v1/auth/guest');
  expect(calls).toContain('/api/v1/movement/join');

  // Register leaves the voyage for the front door's registration form.
  await boardShip(page);
  await warning.getByRole('link', { name: 'Register (ends this voyage)' }).click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible({ timeout: 30_000 });
  expect(new URL(page.url()).searchParams.has('door')).toBe(false);
  await expect(sailing(page)).toHaveCount(0);
  expect(await gameKeys(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('closed guest voyages show no guest button', async ({ page }) => {
  await guestPlay(page, false);
  await page.goto(LIGHT);
  await expect(page.getByTestId('guest-closed')).toHaveText(
    'Guest voyages are closed for now. Register or sign in to sail.',
    { timeout: 30_000 },
  );
  await expect(page.getByRole('button', { name: 'Sail as a guest' })).toHaveCount(0);
});

interface SeaRemote {
  actorId: number;
  kind: 'captain' | 'guest';
  name: string;
  away: boolean;
  label: string | null;
  nameplate: { text: string; tag: string | null; away: boolean; opacity: number } | null;
}
const remotes = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __aosMultiplayer?: { inspect(): { remotes: SeaRemote[] } } }).__aosMultiplayer?.inspect()
        .remotes ?? [],
  );

/** Waits until this page draws a nameplate over the remote ship called `name`. */
async function nameplateOf(page: Page, name: string): Promise<SeaRemote> {
  let found: SeaRemote | undefined;
  await expect
    .poll(
      async () => {
        const all = await remotes(page);
        found = all.find((r) => r.name === name && r.nameplate !== null);
        return found ? 'drawn' : JSON.stringify(all);
      },
      { timeout: 120_000, intervals: [1000], message: `a nameplate over ${name}` },
    )
    .toBe('drawn');
  return found!;
}

/** A confirmed, signed-in account in its own browser context, set up through the API. */
async function signedInCaptain(
  browser: Browser,
  tag: string,
  homePort: string | null = 'Venice',
): Promise<{ page: Page; name: string }> {
  const page = await (await browser.newContext()).newPage();
  const email = `gsea-${tag}@example.com`;
  const name = `Captain ${tag}`;
  const password = `harbour-${tag}-pass`;
  if (!process.env.FLEET_RUN || !tag.endsWith(process.env.FLEET_RUN)) {
    expect(
      (await page.request.post('/api/v1/auth/register', { data: { email, displayName: name, password } })).status(),
    ).toBe(202);
    await page.goto(await verifyPath(email));
    await page.getByRole('button', { name: 'Confirm email address' }).click();
    await expect(page.getByRole('heading', { name: 'Email confirmed' })).toBeVisible();
  }
  expect((await page.request.post('/api/v1/auth/login', { data: { email, password } })).status()).toBe(200);
  await page.goto('/account/captains');
  if (homePort !== null) await commissionCaptain(page, name, homePort);
  return { page, name };
}

/** Commissions a captain on the captains page; the new captain becomes the account's default. */
async function commissionCaptain(page: Page, name: string, homePort: string): Promise<void> {
  await page.getByLabel("Captain's name").fill(name);
  await page.getByLabel('Home port').selectOption({ label: homePort });
  await page.getByRole('button', { name: 'Commission captain' }).click();
  await expect(page.getByRole('status').filter({ hasText: `Captain ${name} is commissioned` })).toBeVisible();
}

test('inspect either captain from the account or a shared berth without switching the default', async ({ browser }) => {
  const tag = 'info' + process.env.FLEET_RUN;
  const { page, name } = await signedInCaptain(browser, tag);
  const errors = consoleErrors(page);
  const mate = `Mate ${tag}`;
  try {
    // Both ships sail from Venice. They can be drawn on exactly the same chart point.
    const join = async () => {
      const response = await page.request.post('/api/v1/movement/join', {
        data: { sceneId: 'sea:mediterranean', hullId: 'hero-merchant' },
      });
      expect(response.ok()).toBe(true);
    };
    await join();
    await page.getByLabel('Captain’s appearance').selectOption('female');
    await commissionCaptain(page, mate, 'Venice');
    await join();
    await page.goto('/account');
    const dialog = page.getByRole('dialog');
    const first = page.locator('.captain-roll-link').filter({ hasText: name });
    await first.press('Enter');
    await expect(dialog.getByRole('heading', { name, exact: true })).toBeFocused();
    await expect(dialog).toContainText('Ship and gear');
    await expect(dialog).toContainText('Entrepôt');
    await expect(dialog).toContainText('Recent activity');
    await page.keyboard.press('Escape');
    await expect(first).toBeFocused();
    await page.goto('/account/captains');
    const chart = page.locator('#captains-map');
    const label = (who: string) => chart.getByRole('link', { name: 'Details for ' + who }).locator('text');
    for (const who of [name, mate]) {
      await label(who).click();
      await expect(dialog.getByRole('heading', { name: who, exact: true })).toBeFocused();
      if (who === mate) await expect(dialog).toContainText('Female');
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toBeHidden();
    }
    const box = (await label(mate).boundingBox())!;
    const initial = await chart.getAttribute('viewBox');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    expect(await chart.getAttribute('viewBox')).not.toBe(initial);
    await expect(dialog).toBeHidden();
    await page.reload();
    await expect(page.locator('.captain-card.active h3')).toContainText(mate);
    expect(errors).toEqual([]);
  } finally {
    await page.context().close();
  }
});

test('sound preferences follow the account to a new browser session and a different captain', async ({ browser }) => {
  test.setTimeout(480_000);
  const tag = 'sound' + process.env.FLEET_RUN;
  const { page } = await signedInCaptain(browser, tag);
  const errors = consoleErrors(page);
  const menu = page.getByRole('dialog', { name: 'Sailing menu' });
  await page.goto(LIGHT);
  await liveOnSea(page);
  await page.getByRole('button', { name: 'Sailing menu' }).click();
  await menu.getByLabel('Mute sound').check();
  await menu.getByRole('slider', { name: 'Master volume' }).press('ArrowLeft');
  await menu.getByRole('slider', { name: 'Ambience' }).press('Home');
  await menu.getByRole('slider', { name: 'Effects' }).press('ArrowLeft');
  await expect(menu.getByText('Sound settings apply to all your captains.')).toBeVisible({ timeout: 30000 });
  const teardown: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/movement/leave') || path.endsWith('/auth/logout')) teardown.push(path);
  });
  await menu.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 120000 });
  expect(teardown).toEqual(['/api/v1/movement/leave', '/api/v1/auth/logout']);
  expect(errors).toEqual([]);
  await page.context().close();

  const other = await (await browser.newContext()).newPage();
  const otherErrors = consoleErrors(other);
  try {
    const data = { email: `gsea-${tag}@example.com`, password: `harbour-${tag}-pass` };
    expect((await other.request.post('/api/v1/auth/login', { data })).status()).toBe(200);
    await other.goto('/account/captains');
    const name = `Mate ${tag}`;
    await commissionCaptain(other, name, 'Naples');
    await other.goto(LIGHT);
    await expect(other.getByTestId('captain-name')).toHaveText(name, { timeout: WORLD_MS });
    await other.getByRole('button', { name: 'Sailing menu' }).click();
    const prefs = other.getByRole('dialog', { name: 'Sailing menu' });
    await expect(prefs.getByLabel('Mute sound')).toBeChecked();
    await expect(prefs.getByRole('slider', { name: 'Master volume' })).toHaveValue('59');
    await expect(prefs.getByRole('slider', { name: 'Ambience' })).toHaveValue('0');
    await expect(prefs.getByRole('slider', { name: 'Effects' })).toHaveValue('99');
    expect(await gameKeys(other)).toEqual([]);
    expect(otherErrors).toEqual([]);
  } finally {
    await other.context().close();
  }
});

// One account, two captains, two tabs (docs/captains.md#tabs): each tab opens from its captain's
// "Sail as" link, names that captain on every movement and market request, and sees the other
// captain's ship on the shared sea. Both start at Naples, away from the Venice spawn the other
// journeys share, so their ships never compete for those journeys' nameplates.
test('one account sails two captains in two tabs at once', async ({ browser }) => {
  test.setTimeout(600_000);
  const tag = 'tabs' + process.env.FLEET_RUN;
  const first = await signedInCaptain(browser, tag, 'Naples');
  const mate = `Mate ${tag}`;
  await commissionCaptain(first.page, mate, 'Naples');
  const sailLink = async (name: string) => {
    const href = await first.page.getByRole('link', { name: `Sail as ${name}` }).getAttribute('href');
    expect(href).toMatch(/^\/\?captain=\d+$/);
    return { href: `${href!}&quality=low`, id: href!.replace(/\D+/g, '') };
  };
  const [one, two] = [await sailLink(first.name), await sailLink(mate)];
  const context = first.page.context();
  const second = await context.newPage();
  const tabs = [
    { page: first.page, captain: one, sees: mate },
    { page: second, captain: two, sees: first.name },
  ];
  const sent = new Map<Page, Set<string>>();
  const errors = tabs.map(({ page }) => consoleErrors(page));
  for (const { page } of tabs) {
    sent.set(page, new Set());
    await page.setViewportSize({ width: 980, height: 600 });
    page.on('request', (r) => {
      if (/\/api\/v1\/(movement|markets)\//.test(new URL(r.url()).pathname)) {
        sent.get(page)!.add(r.headers()['x-maestrale-captain'] ?? 'none');
      }
    });
  }
  for (const { page, captain } of tabs) await page.goto(captain.href);
  await Promise.all(tabs.map(({ page }) => liveOnSea(page)));
  for (const { page, captain, sees } of tabs) {
    expect(new URL(page.url()).searchParams.get('captain')).toBeNull();
    expect(await page.evaluate(() => sessionStorage.getItem('aos.online.tabCaptain.v1'))).toBe(captain.id);
    expect(await nameplateOf(page, sees)).toMatchObject({ kind: 'captain', away: false, label: sees });
  }
  for (const { page, captain } of tabs) expect([...sent.get(page)!]).toEqual([captain.id]);
  expect(errors).toEqual([[], []]);
  await context.close();
});

test('journeys-factions shares tribute with another captain on the next sync', async ({ browser }) => {
  test.setTimeout(360_000);
  const tag = 'flag' + process.env.FLEET_RUN;
  const { page, name } = await signedInCaptain(browser, tag);
  const context = page.context();
  try {
    const mate = `Mate ${tag}`;
    await commissionCaptain(page, mate, 'Venice');
    const other = await context.newPage();
    const link = (captain: string) => page.getByRole('link', { name: `Sail as ${captain}` }).getAttribute('href');
    const links = [await link(name), await link(mate)];
    for (const [i, tab] of [page, other].entries()) {
      await tab.goto(`${links[i]}&quality=low`);
      await liveOnSea(tab);
      await tab.getByRole('button', { name: /Nearby ships/ }).click({ timeout: WORLD_MS });
      await expect(tab.getByRole('region', { name: 'Your faction' })).toContainText('Merchants · Neutral');
    }
    const ships = other.getByRole('dialog', { name: 'Nearby ships' });
    await ships
      .getByRole('button', { name: /NPC · Merchants/ })
      .first()
      .click();
    await ships.getByRole('button', { name: /Demand tribute/ }).click();
    await ships.getByRole('button', { name: 'Confirm signal' }).click();
    await expect(ships.getByRole('alert')).toContainText('-15 reputation');
    const standing = page.getByRole('region', { name: 'Your faction' });
    await expect(standing).toContainText('Pirates', { timeout: 30000 });
    await expect(standing).toContainText('-15 reputation');
    await expect(standing).toContainText('5 paid signals');
  } finally {
    await context.close();
  }
});

// Chart pins live on the server with the captain (docs/chart-pins.md): the other captain of the same
// account, in the next tab, has their own chart, and nothing is kept in the browser.
test('each captain keeps their own chart pins across a reload', async ({ browser }) => {
  test.setTimeout(600_000);
  const tag = 'pins' + process.env.FLEET_RUN;
  const first = await signedInCaptain(browser, tag, 'Naples');
  const mate = `Mate ${tag}`;
  await commissionCaptain(first.page, mate, 'Naples');
  const sailLink = async (name: string) => {
    const href = await first.page.getByRole('link', { name: `Sail as ${name}` }).getAttribute('href');
    return { href: `${href!}&quality=low`, id: href!.replace(/\D+/g, '') };
  };
  const [one, two] = [await sailLink(first.name), await sailLink(mate)];
  const second = await first.page.context().newPage();
  const errors = [consoleErrors(first.page), consoleErrors(second)];
  const atlas = (page: Page) => page.getByRole('region', { name: 'Mediterranean atlas' });
  const count = (page: Page, n: number) =>
    atlas(page)
      .getByRole('group', { name: 'Directory' })
      .getByRole('button', { name: `Pins (${n})` });
  const saved = (page: Page, method: string) =>
    page.waitForResponse(
      (r) =>
        r.request().method() === method && /^\/api\/v1\/captain\/pins\/[a-f0-9]{32}$/.test(new URL(r.url()).pathname),
    );
  for (const [page, captain] of [
    [first.page, one],
    [second, two],
  ] as const) {
    await page.setViewportSize({ width: 1120, height: 720 });
    await page.goto(captain.href);
  }
  await Promise.all([liveOnSea(first.page), liveOnSea(second)]);

  await first.page.keyboard.press('m');
  const chart = atlas(first.page);
  const details = chart.locator('.details');
  await chart.getByRole('navigation', { name: 'Town directory' }).locator('button[data-metres]').first().click();
  const town = (await details.locator('strong').innerText()).split(' · ')[0]!;
  let answer = saved(first.page, 'PUT');
  await details.getByRole('button', { name: 'Pin town' }).click();
  const put = await answer;
  expect(put.status()).toBe(200);
  expect(put.request().headers()['x-maestrale-captain']).toBe(one.id);
  await expect(count(first.page, 1)).toBeVisible();
  answer = saved(first.page, 'PUT');
  await chart.getByTestId('pin-editor').getByRole('button', { name: 'Anchorage' }).click();
  expect((await answer).status()).toBe(200);
  const pin = chart.getByTestId('chart-pins').getByRole('button', { name: `Anchorage at ${town}`, exact: true });
  await expect(pin).toBeVisible();
  expect(await first.page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('pins')))).toEqual([]);

  await second.keyboard.press('m');
  await expect(count(second, 0)).toBeVisible();

  await first.page.reload();
  await liveOnSea(first.page);
  await first.page.getByRole('button', { name: 'Open chart' }).click({ timeout: WORLD_MS });
  await expect(count(first.page, 1)).toBeVisible({ timeout: 30_000 });
  await pin.click();
  answer = saved(first.page, 'DELETE');
  await chart.getByTestId('pin-editor').getByRole('button', { name: 'Remove pin' }).click();
  expect((await answer).status()).toBe(200);
  await expect(count(first.page, 0)).toBeVisible();
  await expect(details.getByRole('button', { name: 'Undo' })).toBeVisible();
  expect(errors).toEqual([[], []]);
  await first.page.context().close();
});

async function sharedMerchants(a: Page, b: Page) {
  const read = (page: Page) =>
    page.evaluate(() => (window as unknown as { __maestrale: { inspect(): SailingInspection } }).__maestrale.inspect());
  await expect.poll(async () => (await read(a)).merchants.length, { timeout: 60000 }).toBeGreaterThanOrEqual(3);
  const first = await read(a);
  await expect
    .poll(
      async () => {
        const [left, right] = await Promise.all([read(a), read(b)]);
        const lag = Math.abs(left.utcMs - right.utcMs) / 1000;
        return left.merchants.filter((p) => {
          const other = right.merchants.find((q) => q.id === p.id);
          const old = first.merchants.find((q) => q.id === p.id);
          return (
            other &&
            old &&
            p.name === other.name &&
            Math.hypot(p.x - old.x, p.z - old.z) > 1 &&
            Math.hypot(p.x - other.x, p.z - other.z) <= 5 * lag + 2
          );
        }).length;
      },
      { timeout: 60000, message: 'Same moving merchants at shared clock times' },
    )
    .toBeGreaterThanOrEqual(2);
}

// Two browsers on the shared sea, both at the Venice quay: a signed-in captain and a guest from the
// front door. Each draws the other's nameplate: the account's display name, or the guest label with
// a GUEST tag (text, not colour). "Names over ships: Captains only" hides the guest for the captain.
test('a captain and a guest see each other on the shared sea with their nameplates', async ({ browser }) => {
  test.setTimeout(600_000);
  const tag = Date.now().toString(36).slice(-6);
  const captain = await signedInCaptain(browser, tag);
  const guest = await (await browser.newContext()).newPage();
  for (const page of [captain.page, guest]) await page.setViewportSize({ width: 980, height: 600 });
  const captainErrors = consoleErrors(captain.page);
  const guestErrors = consoleErrors(guest);
  await guestPlay(guest, true);

  await captain.page.goto(LIGHT);
  await guest.goto(LIGHT);
  await guest.getByRole('button', { name: 'Sail as a guest' }).click({ timeout: 30_000 });
  await Promise.all([liveOnSea(captain.page), liveOnSea(guest)]);
  const session = (await (await guest.request.get('/api/v1/auth/session')).json()) as { guest?: { label: string } };
  const label = session.guest?.label ?? '';
  expect(label).toMatch(/^Guest \d{4}$/);

  const seenByCaptain = await nameplateOf(captain.page, label);
  expect(seenByCaptain).toMatchObject({
    kind: 'guest',
    label: `${label} (guest)`,
    nameplate: { text: label, tag: 'GUEST', away: false },
  });
  await sharedMerchants(captain.page, guest);
  const guestPlate = captain.page.getByTestId(`mp-captain-${seenByCaptain.actorId}`);
  await expect(guestPlate).toBeVisible();
  await expect(guestPlate).toHaveAttribute('data-kind', 'guest');
  await expect(guestPlate.locator('.mp-name')).toHaveText(label);
  await expect(guestPlate.locator('.mp-guest-tag')).toHaveText('GUEST');

  const seenByGuest = await nameplateOf(guest, captain.name);
  expect(seenByGuest).toMatchObject({
    kind: 'captain',
    away: false,
    label: captain.name,
    nameplate: { text: captain.name, tag: null, away: false },
  });
  const captainPlate = guest.getByTestId(`mp-captain-${seenByGuest.actorId}`);
  await expect(captainPlate.locator('.mp-name')).toHaveText(captain.name);
  await expect(captainPlate.locator('.mp-guest-tag')).toBeHidden();
  // Nobody gets a nameplate over their own ship.
  expect((await remotes(guest)).some((r) => r.actorId === seenByCaptain.actorId)).toBe(false);

  await guest.getByRole('button', { name: /Nearby ships/ }).click();
  await guest.getByRole('button', { name: new RegExp(captain.name) }).click();
  await guest.getByRole('button', { name: 'Hail', exact: true }).click();
  await expect(guest.getByText('Greeting signalled', { exact: false })).toBeVisible({ timeout: 30000 });
  await expect(captain.page.getByRole('button', { name: /is hailing you/ })).toBeVisible({ timeout: 30000 });
  await guest.getByRole('button', { name: 'Follow', exact: true }).click();
  await expect(guest.getByText('Standing by ' + captain.name, { exact: false })).toBeVisible({ timeout: 30000 });
  await guest.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(captain.page.getByTestId('captain-name')).toBeHidden();
  await expect(captain.page.getByTestId('hud-wind')).toBeVisible();
  expect((await captain.page.locator('.conditions').boundingBox())!.height).toBeLessThan(115);
  expect((await captain.page.locator('.location').boundingBox())!.height).toBeLessThan(90);
  await captain.page.screenshot({ path: 'lab-captures/atlas/desktop-instruments.png' });
  await sailing(captain.page).getByRole('button', { name: 'Sailing menu' }).click();
  await expect(captain.page.getByTestId('captain-name')).toBeVisible();
  await expect(captain.page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await captain.page.screenshot({ path: 'lab-captures/atlas/desktop-menu.png' });
  await captain.page.getByLabel('Names over ships').selectOption('captains');
  await captain.page.getByRole('button', { name: 'Done' }).click();
  await expect(guestPlate).toBeHidden();
  expect(await captain.page.evaluate(() => localStorage.getItem('aos.nameplates'))).toBe('captains');

  expect(captainErrors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await captain.page.context().close();
  await guest.context().close();
});

test('a guest can hail and follow a merchant and plot open water near Venice on the full chart', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const errors = consoleErrors(page);
  await guestPlay(page, true);
  await page.goto(LIGHT);
  await page.getByRole('button', { name: 'Sail as a guest' }).click({ timeout: 30000 });
  await liveOnSea(page);
  await page.getByRole('button', { name: /Nearby ships/ }).click({ timeout: WORLD_MS });
  const ships = page.getByRole('dialog', { name: 'Nearby ships' });
  await ships
    .getByRole('button', { name: /NPC · Merchants/ })
    .first()
    .click({ timeout: WORLD_MS });
  await ships.getByRole('button', { name: 'Hail', exact: true }).click();
  await expect(ships.getByRole('status')).toContainText('Fair winds');
  await ships.getByRole('button', { name: 'Ask about trade' }).click();
  await expect(ships.getByRole('status')).toContainText('prices');
  await ships.getByRole('button', { name: 'Follow', exact: true }).click();
  await expect(page.locator('.course')).toContainText(/Following|Standing by/, { timeout: 30000 });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.keyboard.press('m');
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  const map = page.locator('.chart canvas');
  // Open Adriatic, inside the old 20px click target for Venice at this zoom.
  const position = await map.evaluate((el) => {
    const w = el.clientWidth,
      h = el.clientHeight;
    const metresPerPixel = Math.max((1929870 * 2) / w, (1001880 * 2) / h) * 1.015;
    return { x: w / 2 - 185676 / metresPerPixel, y: h / 2 - 773276 / metresPerPixel };
  });
  await map.click({ position });
  await expect(page.getByTestId('active-eta')).toBeVisible({ timeout: 30000 });
  await expect(map).toBeVisible();
  await page.keyboard.press('m');
  await expect(page.getByText(/Pilot ·/)).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('compass-waypoint')).toBeVisible();
  for (const key of ['w', 's']) {
    await page.keyboard.press(key);
    await expect(page.getByRole('button', { name: 'Auto sails' })).toBeVisible({ timeout: 20000 });
  }
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Oars', exact: true }).click();
    await expect(page.getByTestId('compass-waypoint')).toBeVisible();
  }
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Resume', exact: true }).click({ timeout: 20000 });
  await expect(page.getByText(/Pilot ·/)).toBeVisible({ timeout: 20000 });
  expect(errors).toEqual([]);
});

const sailingState = (page: Page) =>
  page.evaluate(() => (window as unknown as { __maestrale: { inspect(): SailingInspection } }).__maestrale.inspect());

async function hideGame(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function showGame(page: Page) {
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function plotShortLeg(page: Page) {
  await expect(page.getByRole('button', { name: /Nearby ships/ })).toBeVisible({ timeout: WORLD_MS });
  await page.keyboard.press('m');
  await page.getByRole('button', { name: 'Find ship' }).click();
  const map = page.locator('.chart canvas');
  // Find ship centres a 12 km chart. Plot a short leg into open water from the current position.
  const position = await map.evaluate((el) => ({
    x: el.clientWidth / 2 + (el.clientWidth * 27) / 12000,
    y: el.clientHeight / 2 - (el.clientWidth * 100) / 12000,
  }));
  await map.click({ position });
  await expect(page.getByTestId('active-eta')).toBeVisible({ timeout: 30000 });
  return map;
}

test('a sleeping guest stops at the chart waypoint and registers arrival on return', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const errors = consoleErrors(page);
  await guestPlay(page, true);
  await page.goto(LIGHT);
  await page.getByRole('button', { name: 'Sail as a guest' }).click({ timeout: 30000 });
  await liveOnSea(page);
  await plotShortLeg(page);
  await page.keyboard.press('m');
  const mark = (await sailingState(page)).target!;

  await page.waitForFunction(
    () => {
      type Inspect = { ownPlan?: { end: string } };
      return (
        (window as unknown as { __aosMultiplayer: { inspect(): Inspect } }).__aosMultiplayer.inspect().ownPlan?.end ===
        'arrived'
      );
    },
    null,
    { timeout: 45000 },
  );
  await hideGame(page);
  // Wait for a real background poll after the planned arrival with the pilot still suspended.
  await page.waitForResponse(
    async (response) => {
      if (!response.url().endsWith('/movement/sync') || !response.ok()) return false;
      const { plan, serverTimeMs } = (await response.json()) as {
        plan: { end: string; endMs: number };
        serverTimeMs: number;
      };
      return plan.end === 'arrived' && serverTimeMs >= plan.endMs;
    },
    { timeout: 50000 },
  );
  expect((await sailingState(page)).target).toEqual(mark);
  await showGame(page);
  await expect(page.locator('.course')).toContainText('At destination', { timeout: 20000 });
  const ship = await sailingState(page);
  expect(ship.target).toBeNull();
  expect(Math.hypot(ship.pos.x - mark.x, ship.pos.z - mark.z)).toBeLessThanOrEqual(40);
  expect(ship.speedKn).toBeCloseTo(0);
  expect(errors).toEqual([]);
});

test('the signed-in chart advances past a completed leg while the tab is hidden', async ({ browser }) => {
  const { page } = await signedInCaptain(browser, 'hidden' + process.env.FLEET_RUN, null);
  await page.setViewportSize({ width: 1280, height: 800 });
  const errors = consoleErrors(page);
  await page.goto(LIGHT);
  await liveOnSea(page);
  const map = await plotShortLeg(page);
  const position = await map.evaluate((el) => ({
    x: el.clientWidth / 2 + (el.clientWidth * 950) / 12000,
    y: el.clientHeight / 2 + (el.clientWidth * 550) / 12000,
  }));
  const accepted = page.waitForResponse(
    (r) =>
      r.url().endsWith('/movement/voyage') &&
      r.ok() &&
      (r.request().postDataJSON() as { waypoints?: unknown[] }).waypoints?.length === 2,
  );
  await map.click({ position, modifiers: ['Shift'] });
  await accepted;
  await expect.poll(async () => (await sailingState(page)).legs.length).toBe(2);
  const destination = (await sailingState(page)).legs[1]!;
  await hideGame(page);
  // Only network callbacks run here. The local pilot cannot advance the course.
  await expect.poll(async () => (await sailingState(page)).legs.length, { timeout: 60000, intervals: [1000] }).toBe(1);
  await showGame(page);
  const target = (await sailingState(page)).target!;
  expect(Math.hypot(target.x - destination.x, target.z - destination.z)).toBeLessThan(0.01);
  expect(errors).toEqual([]);
  await page.context().close();
});

test('a captain and a guest see each other ashore, walk, trade in bulk and board', async ({ browser, baseURL }) => {
  test.setTimeout(480000);
  const captain = await signedInCaptain(browser, Date.now().toString(36).slice(-6));
  // Keep the two software WebGL towns on independent Chromium GPU processes.
  const second = await browser
    .browserType()
    .launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const guest = await second.newPage({ baseURL });
    const errors = [consoleErrors(guest), consoleErrors(captain.page)];
    await guestPlay(guest, true);
    for (const page of [guest, captain.page]) {
      await page.setViewportSize({ width: 980, height: 600 });
      await page.goto(LIGHT);
      if (page === guest) await page.getByRole('button', { name: 'Sail as a guest' }).click({ timeout: 30000 });
      await liveOnSea(page);
      await page.getByRole('button', { name: 'Dock at Venice' }).press('Enter', { timeout: WORLD_MS });
      await expect(page.getByTestId('walkable-port')).toBeVisible({ timeout: WORLD_MS });
    }
    const session = (await (await guest.request.get('/api/v1/auth/session')).json()) as { guest: { label: string } };
    const visitor = guest.locator('.visitors [data-actor-id]').filter({ hasText: captain.name });
    const guestVisitor = captain.page.locator('.visitors [data-actor-id]').filter({ hasText: session.guest.label });
    await expect(visitor).toBeVisible({ timeout: 60000 });
    await expect(guestVisitor).toBeVisible({ timeout: 60000 });
    await guest.screenshot({ path: 'lab-captures/atlas/town-visitors.png' });
    const initial = await visitor.getAttribute('style');
    await captain.page.getByTestId('port-market').click();
    await expect.poll(() => visitor.getAttribute('style'), { timeout: 60000 }).not.toBe(initial);
    const board = market(captain.page);
    await expect(board).toBeVisible({ timeout: WORLD_MS });
    const grain = board.getByTestId('market-grain');
    const unit = grain.locator('.price b');
    const prices = await unit.textContent();
    await grain.click();
    await board.getByRole('button', { name: /^Max \d/ }).click();
    const quantity = board.getByRole('spinbutton', { name: 'Quantity of Grain' });
    expect(Number(await quantity.inputValue())).toBeGreaterThan(10);
    await quantity.fill('20');
    await expect(board.getByTestId('order-summary')).toContainText(/20 sacks · avg \d+\.\d\d/);
    await board.getByRole('button', { name: 'Buy Grain' }).click();
    await expect(board.getByRole('status')).toContainText('Bought 20 × Grain', { timeout: 30000 });
    // The purchase moved the live price: the next sack costs more.
    await expect(unit).not.toHaveText(prices!);
    await captain.page.screenshot({ path: 'lab-captures/atlas/town-market.png' });
    await boardShip(captain.page);
    await expect(visitor).toHaveCount(0, { timeout: 45000 });
    expect(errors).toEqual([[], []]);
  } finally {
    await second.close();
    await captain.page.context().close();
  }
});

test('a signed-in captain returning from a closed tab resumes a route with an upwind leg', async ({ browser }) => {
  test.setTimeout(240000);
  const { page } = await signedInCaptain(browser, 'resume' + process.env.FLEET_RUN, null);
  const context = page.context();
  await page.setViewportSize({ width: 980, height: 600 });
  const errors = consoleErrors(page);
  await page.goto(LIGHT);
  await liveOnSea(page);
  await expect(page.getByRole('button', { name: /Nearby ships/ })).toBeVisible({ timeout: WORLD_MS });
  await page.keyboard.press('m');
  const chart = page.getByRole('region', { name: 'Mediterranean atlas' });
  const map = chart.locator('.chart canvas');
  const origin = await map.evaluate((el) => ({
    x: el.clientWidth / 2,
    y: el.clientHeight / 2,
    scale: el.clientWidth / 12000,
  }));
  const plot = async (x: number, z: number, append: boolean) => {
    const accepted = page.waitForResponse((r) => r.url().endsWith('/movement/voyage'));
    await map.click({
      position: { x: origin.x + x * origin.scale, y: origin.y - z * origin.scale },
      modifiers: append ? ['Shift'] : [],
    });
    const answer = await accepted;
    expect(answer.status()).toBe(200);
    await expect(chart.getByTestId('offline-status')).toHaveText('Sails offline');
  };
  await plot(1800, -1400, false);
  // Northwest, directly into the local server's fallback wind.
  await plot(1000, -600, true);
  const before = await sailingState(page);
  expect(before.legs).toHaveLength(2);
  expect(errors).toEqual([]);
  await page.close();
  // No active game tab can steer the ship during the absence.
  // Give the ship time to turn away from the headwind, staying within the first 30 s step.
  await new Promise((resolve) => setTimeout(resolve, 21000));
  const next = await context.newPage();
  const nextErrors = consoleErrors(next);
  await next.setViewportSize({ width: 980, height: 600 });
  const joining = next.waitForResponse((r) => r.url().endsWith('/movement/join'));
  await next.goto(LIGHT);
  await liveOnSea(next);
  const resumed = (await (await joining).json()) as {
    voyage: { status: string; currentIndex: number; waypoints: unknown[] };
  };
  expect(resumed.voyage.status).toBe('sailing');
  expect(resumed.voyage.waypoints).toHaveLength(2);
  await expect(next.getByTestId('offline-status')).toHaveText('Sails offline', { timeout: 30000 });
  const after = await sailingState(next);
  expect(after.legs).toHaveLength(2);
  for (const [i, p] of before.legs.entries())
    expect(Math.hypot(p.x - after.legs[i]!.x, p.z - after.legs[i]!.z)).toBeLessThan(0.01);
  expect(Math.hypot(after.pos.x - before.pos.x, after.pos.z - before.pos.z)).toBeGreaterThan(1);
  expect(nextErrors).toEqual([]);
  await context.close();
});

test('an offline voyage cannot be hailed by another browser', async ({ browser }) => {
  test.setTimeout(240000);
  const owner = await signedInCaptain(browser, 'away' + process.env.FLEET_RUN, null);
  const watcher = await signedInCaptain(browser, 'watch' + process.env.FLEET_RUN, null);
  try {
    const join = async (page: Page) => {
      const response = await page.request.post('/api/v1/movement/join', {
        data: { sceneId: 'sea:mediterranean', hullId: 'hero-merchant' },
      });
      expect(response.ok()).toBeTruthy();
      return (await response.json()) as { epoch: number; plan: { actorId: number; start: { x: number; z: number } } };
    };
    const observing = watcher.page.waitForResponse((response) => response.url().endsWith('/movement/join'));
    await watcher.page.goto(LIGHT);
    await liveOnSea(watcher.page);
    const observer = (await (await observing).json()) as { epoch: number };
    const { epoch, plan } = await join(owner.page);
    const voyage = await owner.page.request.post('/api/v1/movement/voyage', {
      data: {
        epoch,
        commandId: 'offline-journey-0001',
        waypoints: [{ x: plan.start.x + 1800, z: plan.start.z - 1400 }],
        sails: 'full',
      },
    });
    expect(await voyage.json()).toMatchObject({ voyage: { status: 'sailing' } });
    const leave = await owner.page.request.post('/api/v1/movement/leave', { data: { epoch } });
    expect(leave.status()).toBe(200);
    await watcher.page.getByRole('button', { name: /Nearby ships/ }).click({ timeout: WORLD_MS });
    const ships = watcher.page.getByRole('dialog', { name: 'Nearby ships' });
    const contact = ships.getByRole('button', { name: new RegExp(owner.name) });
    await expect(contact).toContainText('under way, offline', { timeout: 30000 });
    await contact.click();
    await expect(ships.getByRole('button', { name: 'Hail', exact: true })).toBeDisabled();
    await expect(ships.getByRole('button', { name: /Demand tribute/ })).toHaveCount(0);
    const hail = await watcher.page.request.post('/api/v1/movement/hail/' + plan.actorId, {
      data: { epoch: observer.epoch },
    });
    expect(hail.status()).toBe(409);
    expect(await hail.json()).toMatchObject({ error: { code: 'out_of_range' } });
  } finally {
    await owner.page.context().close();
    await watcher.page.context().close();
  }
});

test('pirate toll at Trogir settles against silver aboard', async ({ browser }) => {
  test.setTimeout(300_000);
  const { page, name } = await signedInCaptain(browser, 'toll' + process.env.FLEET_RUN, null);
  try {
    const link = await page.getByRole('link', { name: 'Sail as ' + name }).getAttribute('href');
    await page.goto(link + '&quality=low');
    await liveOnSea(page);
    const demand = page.getByRole('region', { name: 'Pirate toll' });
    await expect(demand).toContainText('60.00 silver', { timeout: 150_000 });
    await page.keyboard.press('w');
    await expect(page.getByTestId('sail-setting')).toHaveText('reefed');
    await demand.getByRole('button', { name: 'Pay toll' }).click();
    const log = page.getByRole('region', { name: 'Voyage log' });
    await expect(log).toContainText('Paid 60.00 silver');
    await expect(log).toContainText('240.00 silver');
    await page.keyboard.press('i');
    await expect(page.getByRole('dialog')).toContainText('240.00 silver');
  } finally {
    await page.context().close();
  }
});
