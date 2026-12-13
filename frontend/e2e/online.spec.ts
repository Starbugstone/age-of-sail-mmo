import { test, expect, type ConsoleMessage, type Page } from '@playwright/test';

// Online build against the local backend: `make journeys-online` (LAB_MODE=online, the Vite proxy to
// php, Mailpit at MAILPIT_URL). Each test collects console errors and allows only the expected ones.
const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';
const LIGHT = '/?quality=low';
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

/** API calls other than the session check, to prove a guest voyage talks to no game endpoint. */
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
const atlas = (page: Page) => page.getByRole('region', { name: 'Mediterranean atlas' });

/** The ship starts at the Venice quay, stopped with sails furled: open its market from the HUD. */
async function openVeniceMarket(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Visit Venice' }).click({ timeout: WORLD_MS });
  await atlas(page).getByRole('button', { name: 'Market', exact: true }).click({ timeout: WORLD_MS });
}
const market = (page: Page) => atlas(page).getByRole('region', { name: 'Local market' });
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
test('register, confirm, sign in, buy at the Venice quay on the shared market, reload and sign out', async ({
  page,
}) => {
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

  // The Mediterranean game loads and joins the shared sea; the HUD names the captain.
  await expect(sailing(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('captain-name')).toHaveText(name, { timeout: WORLD_MS });
  await liveOnSea(page);
  await expect(page.getByTestId('guest-warning')).toHaveCount(0);

  // Buy at the quay: the shared market debits the server-held purse.
  const boardAnswer = page.waitForResponse(
    (r) => /^\/api\/v1\/markets\/gn-\d+$/.test(new URL(r.url()).pathname) && r.request().method() === 'GET',
  );
  await openVeniceMarket(page);
  const marketPath = new URL((await boardAnswer).url()).pathname;
  await expect(market(page)).toContainText('Shared market');
  const before = (await (await page.request.get(marketPath)).json()) as { board: Board };
  await market(page).getByLabel('Lot').selectOption('5');
  // The server sells only to a ship holding a live movement lease. A software-GL tab on a loaded host
  // can let it lapse ("Rejoin the ship"); the client renews it, so a captain would simply try again.
  const status = market(page).getByRole('status');
  for (let attempt = 1; ; attempt++) {
    await liveOnSea(page);
    await market(page).getByRole('button', { name: 'Buy Grain' }).click();
    await expect(status).toContainText(/Bought|Rejoin the ship/, { timeout: 30_000 });
    if (!(await status.textContent())?.includes('Rejoin the ship') || attempt === 3) break;
  }
  await expect(status).toContainText(/Bought 5 × Grain for \d+\.\d\d silver\./);
  const after = (await (await page.request.get(marketPath)).json()) as { board: Board };
  expect(after.board.hold.grain).toBe((before.board.hold.grain ?? 0) + 5);
  expect(after.board.purse).toBeLessThan(before.board.purse);
  await expect(purseText(page)).toHaveText(`${(after.board.purse / 100).toFixed(2)} silver`);

  // Reload: the server answers the same purse and hold; nothing of the captain is kept in the browser.
  await page.reload();
  await openVeniceMarket(page);
  await expect(purseText(page)).toHaveText(`${(after.board.purse / 100).toFixed(2)} silver`, { timeout: 30_000 });
  const reloaded = (await (await page.request.get(marketPath)).json()) as { board: Board };
  expect(reloaded.board).toMatchObject({ purse: after.board.purse, hold: { grain: after.board.hold.grain } });
  expect(await gameKeys(page)).toEqual([]);

  // Sign out from the HUD's captain menu: back to the front door.
  await atlas(page).getByRole('button', { name: 'Close', exact: true }).click();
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

test('a guest sails solo in this page only: no storage, no game API, gone on reload', async ({ page }) => {
  const errors = consoleErrors(page);
  const calls = apiCalls(page);
  test.setTimeout(600_000);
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

  // The solo market: a local purchase debits the local purse.
  await openVeniceMarket(page);
  await expect(market(page)).toContainText('Solo market');
  const start = await purseText(page).textContent();
  await market(page).getByLabel('Lot').selectOption('5');
  await market(page).getByRole('button', { name: 'Buy Grain' }).click();
  await expect(market(page).getByRole('status')).toContainText('Bought 5 × Grain for');
  await expect(purseText(page)).not.toHaveText(start ?? '');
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
  expect(calls).toEqual([]);

  // Register leaves the voyage for the front door's registration form.
  await atlas(page).getByRole('button', { name: 'Close', exact: true }).click();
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
