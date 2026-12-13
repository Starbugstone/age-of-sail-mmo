import { test as base, type ConsoleMessage, type Page } from '@playwright/test';
import { expect, lab, test, type LabHook } from './support/lab';

// Online build against the local backend: `make journeys-online` (LAB_MODE=online, the Vite proxy to
// php, Mailpit at MAILPIT_URL). The `test` fixture fails on any console error, like the demo suites.
const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';
const LIGHT = '/?quality=low&paused=1';

const isReady = (page: Page) =>
  page.evaluate(() => (window as unknown as { __aosLab?: LabHook }).__aosLab?.ready === true);

/** Console errors except the browser's own log of an expected failed call to one of `paths`. */
function consoleErrors(page: Page, paths: readonly string[]): string[] {
  const errors: string[] = [];
  const expected = (m: ConsoleMessage) =>
    m.text().startsWith('Failed to load resource') && paths.includes(new URL(m.location().url).pathname);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !expected(m)) errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}

const waitForWorld = (page: Page) =>
  page.waitForFunction(() => (window as unknown as { __aosLab?: LabHook }).__aosLab?.ready === true, null, {
    timeout: 150_000,
  });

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

test('online build opens the front door before the world loads', async ({ page }) => {
  const session = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/auth/session');
  await page.goto(LIGHT);
  expect(await (await session).json()).toMatchObject({ authenticated: false });
  await expect(page.locator('meta[name="aos-build-mode"]')).toHaveAttribute('content', 'online');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  expect(await isReady(page)).toBe(false);
});

interface CaptainJson {
  revision: number;
  look: Record<string, string | boolean>;
  purseMinor: number;
  hold: Record<string, number>;
  berth: { dockedAt: string | null; originId: string } | null;
}

/** What the server holds, read beside the game with the page's own session cookie. */
async function serverCaptain(page: Page): Promise<CaptainJson> {
  const response = await page.request.get('/api/v1/captain');
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { captain: CaptainJson | null };
  if (!body.captain) throw new Error('the account has no captain');
  return body.captain;
}

const localKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('aos.')));

/** The real walk on foot (support/port.ts), with room for a loaded host: software WebGL walks slowly. */
const WALK_MS = 240_000;
async function walkToService(page: Page, service: 'market'): Promise<void> {
  await page.getByTestId(`port-${service}`).click();
  await page.getByRole('dialog').waitFor({ timeout: WALK_MS });
}
async function boardShip(page: Page): Promise<void> {
  await page.getByTestId('port-board').click();
  await page.getByRole('button', { name: 'Undock', exact: true }).waitFor({ timeout: WALK_MS });
}

const VELASTRA_BERTH = { x: 125, z: 43, headingDeg: 90 };
const TORRE_BERTH = { x: 2123, z: -1395, headingDeg: 180 };

/**
 * Docks through the HUD (server berth claim). The interim passage bound may refuse until the
 * straight-line passage could have been sailed at 42 m/s (shared/data/economy/online-interim.json):
 * keep asking, as a captain would, never longer than the bound plus slack.
 */
async function dockWhenAllowed(page: Page, name: string, limitMs: number): Promise<number> {
  const hud = page.getByTestId('hud-trade');
  let refusals = 0;
  const deadline = Date.now() + limitMs;
  for (;;) {
    if (Date.now() > deadline) throw new Error(`still not docked at ${name} after ${limitMs} ms`);
    // Judge each claim by its own answer: the previous refusal stays on screen while the next is pending.
    const answer = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/captain/berth', {
      timeout: 60_000,
    });
    await hud.getByRole('button', { name: `Dock at ${name}` }).click({ timeout: 60_000 });
    const response = await answer;
    if (response.ok()) break;
    expect(((await response.json()) as { error: { message: string } }).error.message).toContain(
      'The harbour master has not seen you arrive yet',
    );
    refusals += 1;
    await page.waitForTimeout(5_000);
  }
  await page.waitForFunction(
    (port) => (window as unknown as { __aosLab: LabHook }).__aosLab.trade?.docked?.name === port,
    name,
    { timeout: 60_000 },
  );
  await page.getByTestId('walkable-port').waitFor({ timeout: WALK_MS });
  return refusals;
}

// Signing in before confirming is a 403 and an early dock is a 409 (passage bound); the browser logs
// both. Those are the only console errors allowed.
base('register, confirm, commission, trade a passage through the server, reload and sign out', async ({ page }) => {
  const errors = consoleErrors(page, ['/api/v1/auth/login', '/api/v1/captain/berth']);
  base.setTimeout(1_200_000);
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

  // Commission: a new account has no captain; the look is chosen before the world loads.
  await expect(page.getByRole('heading', { name: 'Commission your captain' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('commission-name')).toHaveText(name);
  expect(await isReady(page)).toBe(false);
  expect(await (await page.request.get('/api/v1/captain')).json()).toMatchObject({
    user: { displayName: name },
    captain: null,
    features: { trade: true, fishing: false },
  });
  // Keyboard: arrow keys move through a radio group.
  await page.getByRole('radio', { name: 'Honey' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Bronze' })).toBeChecked();
  await page.getByRole('radio', { name: 'Bordeaux' }).check();
  await page.getByRole('checkbox', { name: 'Beard' }).uncheck();
  await page.getByRole('button', { name: 'Set sail' }).click();
  await waitForWorld(page);

  const commissioned = await serverCaptain(page);
  expect(commissioned).toMatchObject({
    purseMinor: 30000,
    hold: {},
    look: { skin: 'Bronze', coat: 'Bordeaux', beard: false, hat: true },
    berth: { dockedAt: null, originId: 'spawn' },
  });
  expect(await page.evaluate(() => (window as unknown as { __aosLab: LabHook }).__aosLab.look)).toMatchObject({
    skin: 'Bronze',
    coat: 'Bordeaux',
    beard: false,
  });

  const help = page.getByRole('dialog', { name: 'Sailing help and settings' });
  await page.getByRole('button', { name: /^Help/ }).click();
  await expect(help.getByTestId('captain-name')).toHaveText(name);
  await expect(help.getByTestId('captain-sync')).toHaveText('Synced');
  await expect(help.getByTestId('reset-lab-save')).toHaveCount(0);
  await help.getByRole('button', { name: /^Close/ }).click();

  // Velastra: dock (server berth), buy olive oil in the market (server trade).
  await lab(page, 'setPose', VELASTRA_BERTH);
  await dockWhenAllowed(page, 'Velastra', 60_000);
  await walkToService(page, 'market');
  const velastraMarket = page.getByRole('dialog', { name: 'Market at Velastra' });
  const oil = velastraMarket.getByTestId('market-olive-oil');
  await oil.getByLabel('Quantity of olive oil in jars').fill('100');
  // Hold the trade at the network: the dialog shows "Confirming…", disables its orders, and a double
  // click sends one command (a retry after a timeout would reuse the same commandId).
  const commandIds: string[] = [];
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/v1/economy/trades', async (route) => {
    commandIds.push((route.request().postDataJSON() as { commandId: string }).commandId);
    await held;
    await route.continue();
  });
  const buy = velastraMarket.getByRole('button', { name: /^Buy 100 olive oil for 180\.00 silver$/ });
  await buy.dblclick();
  await expect(velastraMarket.getByTestId('market-receipt')).toHaveText('Confirming…');
  await expect(buy).toBeDisabled();
  release();
  await expect(velastraMarket.getByTestId('market-receipt')).toHaveText(
    'Bought 100 jars of olive oil for 180.00 silver at Velastra.',
  );
  await page.unroute('**/api/v1/economy/trades');
  expect(new Set(commandIds).size).toBe(1);
  expect(await serverCaptain(page)).toMatchObject({ purseMinor: 12000, hold: { 'olive-oil': 100 } });
  await page.keyboard.press('Escape');
  await expect(velastraMarket).toBeHidden();
  await boardShip(page);
  await expect(page.getByTestId('hud-wallet')).toHaveText('Purse 120.00 silver');
  await page.getByTestId('hud-trade').getByRole('button', { name: 'Undock' }).click();
  await expect(page.getByTestId('hud-docked')).toHaveCount(0);
  expect((await serverCaptain(page)).berth).toMatchObject({ dockedAt: null, originId: 'velastra' });

  // Torre Grigia: the client places the ship at once (a hook the server does not trust), so the
  // harbour master refuses until the ~50 s straight-line passage could have been sailed.
  await lab(page, 'setPose', TORRE_BERTH);
  expect(await dockWhenAllowed(page, 'Torre Grigia', 90_000)).toBeGreaterThan(0);
  await walkToService(page, 'market');
  const torreMarket = page.getByRole('dialog', { name: 'Market at Torre Grigia' });
  await torreMarket.getByTestId('market-olive-oil').getByLabel('Quantity of olive oil in jars').fill('100');
  await torreMarket.getByRole('button', { name: /^Sell 100 olive oil for 265\.00 silver$/ }).click();
  await expect(torreMarket.getByTestId('market-receipt')).toHaveText(
    'Sold 100 jars of olive oil and received 265.00 silver at Torre Grigia.',
  );
  const sold = await serverCaptain(page);
  expect(sold).toMatchObject({ purseMinor: 38500, hold: {}, berth: { dockedAt: 'torre-grigia' } });
  await page.keyboard.press('Escape');
  await expect(torreMarket).toBeHidden();
  await boardShip(page);
  await expect(page.getByTestId('hud-wallet')).toHaveText('Purse 385.00 silver');

  // Reload: the cached captain paints first, the server confirms it, and the two agree.
  const userId = ((await (await page.request.get('/api/v1/me')).json()) as { user: { id: number } }).user.id;
  await page.reload();
  await waitForWorld(page);
  await expect(page.getByTestId('hud-wallet')).toHaveText('Purse 385.00 silver');
  expect(await lab(page, 'wallet')).toMatchObject({ minor: sold.purseMinor });
  expect((await lab(page, 'hold')).items).toEqual([]);
  await expect(page.getByTestId('hud-docked')).toContainText('Docked at Torre Grigia');
  expect(await serverCaptain(page)).toMatchObject({ revision: sold.revision, purseMinor: 38500, hold: {} });
  const keys = await localKeys(page);
  expect(keys).toContain(`aos.online.captain.v1.${userId}`);
  expect(keys).not.toContain('aos.tradeLab.v1');

  // Signing out reloads the page into a fresh front door and forgets the cached captain.
  await page.getByRole('button', { name: /^Help/ }).click();
  await expect(help.getByTestId('captain-sync')).toHaveText('Synced');
  const reloaded = page.waitForEvent('load', { timeout: 120_000 });
  await help.getByRole('button', { name: 'Sign out' }).click();
  await reloaded;
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
  expect(await isReady(page)).toBe(false);
  expect(await (await page.request.get('/api/v1/auth/session')).json()).toMatchObject({ authenticated: false });
  expect((await localKeys(page)).filter((k) => /^aos\.online\.(captain|voyage)\./.test(k))).toEqual([]);
  expect(errors).toEqual([]);
});

// While php is down the proxy answers 502, which the browser logs for the session endpoint.
base('harbour closed while the server is down, then recovers without the demo', async ({ page }) => {
  const errors = consoleErrors(page, ['/api/v1/auth/session']);

  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' }),
  );
  await page.goto(LIGHT);
  await expect(page.getByRole('heading', { name: 'Harbour closed' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeHidden();
  // The server decides whether guests may sail: no answer, no guest voyage.
  await expect(page.getByRole('button', { name: 'Sail as a guest' })).toHaveCount(0);
  expect(await isReady(page)).toBe(false);

  await page.unroute('**/api/v1/auth/session');
  await page.getByRole('button', { name: 'Try again now' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});

/** The admin's guest-play switch, set on the real session answer (until every backend sends it). */
async function guestPlay(page: Page, open: boolean): Promise<void> {
  await page.route('**/api/v1/auth/session', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: { ...body, guestPlay: open } });
  });
}

const WARNING = 'Guest voyage — nothing is saved when you leave. Register to keep your captain and cargo.';

test('a guest voyage plays the demo rules in this page only and ends on reload', async ({ page }) => {
  await guestPlay(page, true);
  const captainCalls: string[] = [];
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/api/v1/') && path !== '/api/v1/auth/session') captainCalls.push(path);
  });
  await page.goto(LIGHT);
  await expect(page.getByText('Nothing is saved when you leave.')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Sail as a guest' }).click();
  await waitForWorld(page);

  const warning = page.getByTestId('guest-warning');
  await expect(warning).toHaveRole('status');
  await expect(warning).toContainText(WARNING);
  await expect(warning.getByRole('link', { name: 'Register (ends this voyage)' })).toBeVisible();
  await expect(warning.getByRole('link', { name: 'Sign in (ends this voyage)' })).toBeVisible();

  // Demo rules, locally: dock and buy at Velastra.
  const purse = (await lab(page, 'wallet')).minor;
  await lab(page, 'setPose', VELASTRA_BERTH);
  expect(await lab(page, 'dock')).toMatchObject({ ok: true });
  expect(await lab(page, 'trade', { side: 'buy', commodityId: 'olive-oil', quantity: 10 })).toMatchObject({ ok: true });
  expect((await lab(page, 'wallet')).minor).toBeLessThan(purse);
  expect((await lab(page, 'hold')).usedKg).toBeGreaterThan(0);
  await expect(warning).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect(await localKeys(page)).toEqual([]);

  // A reload ends the voyage: back at the front door, and a new voyage starts afresh.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sail as a guest' })).toBeVisible({ timeout: 30_000 });
  expect(await isReady(page)).toBe(false);
  expect(await localKeys(page)).toEqual([]);
  await page.getByRole('button', { name: 'Sail as a guest' }).click();
  await waitForWorld(page);
  expect((await lab(page, 'wallet')).minor).toBe(purse);
  expect((await lab(page, 'hold')).usedKg).toBe(0);
  expect(captainCalls).toEqual([]);

  // Register leaves the voyage for the front door's registration form.
  await warning.getByRole('link', { name: 'Register (ends this voyage)' }).click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible({ timeout: 30_000 });
  expect(new URL(page.url()).searchParams.has('door')).toBe(false);
  expect(await isReady(page)).toBe(false);
  expect(await localKeys(page)).toEqual([]);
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
