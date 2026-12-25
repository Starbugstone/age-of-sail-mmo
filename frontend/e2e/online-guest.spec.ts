import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';
import { expect, test, type Page } from '@playwright/test';

/** Loading the Mediterranean coast in software WebGL under a loaded host. */
const WORLD_MS = 180_000;

const inspect = (page: Page) =>
  page.evaluate(() => {
    const { pos, legs } = (
      window as unknown as { __maestrale: { inspect(): SailingInspection } }
    ).__maestrale.inspect();
    return { pos, legs: legs.length };
  });

// The server does not sail a guest's course, so the pilot in the page has to leave the quay by himself.
test('a guest’s crew rows her clear of the quay and she keeps her course', { tag: '@ci' }, async ({ page }) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 980, height: 600 });
  await page.route('**/api/v1/auth/session', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), guestPlay: true } });
  });
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Sail as a guest' }).click({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Dock at Venice' })).toBeVisible({ timeout: WORLD_MS });
  // As in the solo journey (journeys-log.spec.ts): she runs straight up to Venice and lies right against the quay.
  const quay = { x: -233225, z: 827466 };
  const metresOff = async () => {
    const { pos } = await inspect(page);
    return Math.hypot(pos.x - quay.x, pos.z - quay.z);
  };
  const press = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: true }).first().dispatchEvent('click', undefined, { timeout: WORLD_MS });
  await press(/^(Raise sail|\+ W)$/);
  await expect.poll(metresOff, { timeout: WORLD_MS, intervals: [250] }).toBeLessThan(40);
  await press('Stop and dock');
  await press(/^Board ship/);
  await expect(page.getByRole('button', { name: 'Undock' })).toBeVisible({ timeout: WORLD_MS });
  expect(await metresOff()).toBeLessThan(12);

  await page.keyboard.press('m');
  const chart = page.getByRole('region', { name: 'Mediterranean atlas' });
  await chart.getByRole('searchbox', { name: 'Find a port' }).fill('Chioggia');
  await chart.getByRole('searchbox', { name: 'Find a port' }).press('Enter');
  await chart.getByRole('button', { name: 'Set course', exact: true }).click();
  await expect(chart.getByTestId('active-eta')).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('m');
  await press(/^Undock/);

  const course = page.locator('.course');
  await expect(course).toContainText(/(Turning away from|Rowing clear of) shore/, { timeout: 60_000 });
  await expect(page.getByTestId('course')).toContainText('Chioggia');
  // Clear of the quay the pilot takes the same course up, and the server has moved her with him.
  await expect.poll(metresOff, { timeout: 240_000 }).toBeGreaterThan(60);
  await expect(page.getByTestId('course')).toContainText('Chioggia');
  expect((await inspect(page)).legs).toBeGreaterThan(0);
});
