import { test as base, type ConsoleMessage, type Page } from '@playwright/test';
import { expect, test, type LabHook } from './support/lab';

// Online build against the local backend: `make journeys-online` (LAB_MODE=online, the Vite proxy to
// php, Mailpit at MAILPIT_URL). The `test` fixture fails on any console error, like the demo suites.
const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';
const LIGHT = '/?quality=low&paused=1';

const isReady = (page: Page) =>
  page.evaluate(() => (window as unknown as { __aosLab?: LabHook }).__aosLab?.ready === true);

/** Console errors except the browser's own log of an expected failed call to `path`. */
function consoleErrors(page: Page, path: string): string[] {
  const errors: string[] = [];
  const expected = (m: ConsoleMessage) =>
    m.text().startsWith('Failed to load resource') && new URL(m.location().url).pathname === path;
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
  expect(await (await session).json()).toEqual({ authenticated: false });
  await expect(page.locator('meta[name="aos-build-mode"]')).toHaveAttribute('content', 'online');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  expect(await isReady(page)).toBe(false);
});

// Signing in before confirming is a 403 the browser logs; that is the only console error allowed.
base('register, confirm by email, sign in, keep the session on reload and sign out', async ({ page }) => {
  const errors = consoleErrors(page, '/api/v1/auth/login');
  base.setTimeout(300_000);
  const tag = Date.now().toString(36).slice(-6);
  const email = `pver-${tag}@example.com`;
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
  await waitForWorld(page);

  const help = page.getByRole('dialog', { name: 'Sailing help and settings' });
  await page.getByRole('button', { name: /^Help/ }).click();
  await expect(help.getByTestId('captain-name')).toHaveText(name);

  const bootstrap = await page.request.get('/api/v1/captain');
  expect(bootstrap.status()).toBe(200);
  expect(await bootstrap.json()).toMatchObject({ user: { displayName: name, admin: false }, captain: null });

  await page.reload();
  await waitForWorld(page);
  await page.getByRole('button', { name: /^Help/ }).click();
  await expect(help.getByTestId('captain-name')).toHaveText(name);

  // Signing out reloads the page into a fresh front door with no world.
  const reloaded = page.waitForEvent('load', { timeout: 120_000 });
  await help.getByRole('button', { name: 'Sign out' }).click();
  await reloaded;
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
  expect(await isReady(page)).toBe(false);
  expect(await (await page.request.get('/api/v1/auth/session')).json()).toEqual({ authenticated: false });
  expect(errors).toEqual([]);
});

// While php is down the proxy answers 502, which the browser logs for the session endpoint.
base('harbour closed while the server is down, then recovers without the demo', async ({ page }) => {
  const errors = consoleErrors(page, '/api/v1/auth/session');

  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' }),
  );
  await page.goto(LIGHT);
  await expect(page.getByRole('heading', { name: 'Harbour closed' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeHidden();
  expect(await isReady(page)).toBe(false);

  await page.unroute('**/api/v1/auth/session');
  await page.getByRole('button', { name: 'Try again now' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});
