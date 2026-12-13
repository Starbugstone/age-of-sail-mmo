import { expect, test } from '@playwright/test';

// Online build against the local backend: `make journeys-online` (LAB_MODE=online, the Vite proxy to
// php, Mailpit at MAILPIT_URL). Skeleton: the register → confirm → sign in → play journey lands with
// the backend's GET /api/v1/auth/session. Fails on any console error, like the demo suites.
test('online build opens the front door before the world loads', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto('/');
  await expect(page.locator('meta[name="aos-build-mode"]')).toHaveAttribute('content', 'online');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __aosLab?: { ready: boolean } }).__aosLab?.ready)).toBe(
    false,
  );
  expect(errors).toEqual([]);
});
