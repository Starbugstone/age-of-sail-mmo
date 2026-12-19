import type { Page } from '@playwright/test';
import type { CaptureControl } from '../apps/ocean-lab/src/atlas/capture';
import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';
import { test, expect } from './support/lab';

test.skip(process.env.E2E_SERVE_BUILD === '1', 'Uses the dev-only capture clock');
test.use({ viewport: { width: 375, height: 690 }, isMobile: true, hasTouch: true });

async function read(page: Page, seconds = 0) {
  return page.evaluate(async (elapsed) => {
    const game = (window as unknown as { __maestrale: { capture: CaptureControl; inspect(): SailingInspection } })
      .__maestrale;
    if (elapsed) await game.capture.step(elapsed);
    const pose = await game.capture.settled(120000);
    return { pos: pose.pos, range: game.inspect().gunnery! };
  }, seconds);
}

test('phone gun deck spends only practice shot and brings both batteries to bear', async ({ page }) => {
  test.setTimeout(300000);
  await page.routeWebSocket(/\?token=/, () => undefined);
  const api: string[] = [];
  const voices: string[] = [];
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith('/api/')) api.push(req.url());
    if (path.includes('/audio/kraken-')) voices.push(path);
  });
  const save = 'maestrale.mediterranean.solo.v1';
  await page.addInitScript((key) => localStorage.setItem(key, 'reserved voyage'), save);
  await page.goto('/?practice=guns&shot=1&quality=low&heading=140&pos=0,0');
  await page.waitForFunction(() => '__maestrale' in window, null, { timeout: 90000 });
  const first = await read(page);
  expect(first.range).toMatchObject({ heading: 0, side: 'starboard', shot: 18, charges: 18, hits: 0 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(page.getByText('Sirocco · 78 m')).toBeInViewport({ ratio: 1 });
  await button('Hide controls').tap();
  await expect(button('Fire starboard')).toBeHidden();
  await page.keyboard.press('h');
  await button('Fire starboard').tap();
  const flight = await read(page, 0.31);
  expect(flight.range).toMatchObject({ state: 'firing', shot: 15, charges: 15, hits: 0 });
  await expect(button('Next target')).toBeDisabled();
  const hull = await read(page, 1.3);
  expect(hull.range).toMatchObject({ hull: 0, sail: 8, hits: 3, down: 1, port: { ready: 3 }, starboard: { ready: 0 } });
  await page.getByRole('button', { name: 'Next target', exact: true }).last().tap();
  await expect(button('Fire wide')).toBeEnabled();
  const turn = await button('Turn right').boundingBox();
  if (!turn) throw Error('Missing turn control');
  await page.mouse.move(turn.x + turn.width / 2, turn.y + turn.height / 2);
  await page.mouse.down();
  await read(page, 1.78);
  await page.mouse.up();
  const aligned = await read(page, 1.2);
  expect(aligned.range).toMatchObject({ bears: true, side: 'port', mark: { name: 'Mistral' } });
  await button('Aim at sail').tap();
  await button('Fire port').tap();
  const sail = await read(page, 2);
  expect(sail.range).toMatchObject({ hull: 12, sail: 0, shot: 12, charges: 12, down: 2, hits: 6 });
  expect(sail.pos).toEqual(first.pos);
  await button('Instructions').tap();
  await button('Restart drill').tap();
  expect((await read(page)).range).toMatchObject({ heading: 0, down: 0, shot: 18, hits: 0 });
  expect(await page.evaluate((key) => localStorage.getItem(key), save)).toBe('reserved voyage');
  expect(api).toEqual([]);
  expect(voices).toEqual([]);
});
