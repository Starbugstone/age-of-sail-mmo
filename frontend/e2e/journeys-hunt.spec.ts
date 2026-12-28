import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';
import { test, expect } from './support/lab';

// A solo voyage on the ordinary game: no practice scene, no server and no capture clock.
const { haunts } = JSON.parse(readFileSync('../shared/data/pve/kraken-online.json', 'utf8')) as {
  haunts: { name: string; x: number; z: number }[][];
};
const ground = haunts[0]!.find((w) => w.name === 'Northern Adriatic')!;
const tradeKey = 'maestrale.solo.trade.v1';
const placeKey = 'maestrale.mediterranean.solo.v1';
/** Half an hour into his stay in the Northern Adriatic, in daylight. */
const opening = Date.UTC(2026, 11, 23, 8, 30);
const wait = { timeout: 90000 };

interface Voyage {
  purse: number;
  hold: Record<string, number>;
  kraken?: {
    rests?: Record<string, number>;
    hunt?: { reserve: number; battle: { hull: number; strength: number; repairs: number; tick: number } };
  };
}
const saved = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!) as unknown, tradeKey) as Promise<Voyage>;
const inspect = (page: Page) =>
  page.evaluate(() => (window as unknown as { __maestrale: { inspect(): SailingInspection } }).__maestrale.inspect());

/** Turn on the bearing the helm asks for and fire as soon as it can. */
async function shoot(page: Page) {
  const fired = page.getByTestId('kraken-fire');
  let held = '';
  const hold = async (key: string) => {
    if (key === held) return;
    if (held) await page.keyboard.up(held);
    if (key) await page.keyboard.down(key);
    held = key;
  };
  await expect(async () => {
    const advice = (await page.getByTestId('kraken-aim').textContent()) ?? '';
    await hold(advice.startsWith('Turn left') ? 'a' : advice.startsWith('Turn right') ? 'd' : '');
    await expect(fired).toBeEnabled({ timeout: 200 });
    await fired.click({ timeout: 1000 });
    await expect(page.getByTestId('kraken-cost')).toContainText(' open ·', { timeout: 3000 });
  }).toPass({ ...wait, intervals: [100] });
  await hold('');
}

test('a solo captain finds both Kraken on the chart, sails in, fires, reloads and is paid once', async ({ page }) => {
  test.setTimeout(420000);
  const calls: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) calls.push(r.url());
  });
  const models: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('kraken.glb')) models.push(r.url());
  });
  await page.setViewportSize({ width: 1120, height: 700 });
  await page.addInitScript(
    ({ shift, trade, place, start, kits }) => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + shift;
      if (localStorage.getItem(trade)) return;
      localStorage.setItem(trade, JSON.stringify(kits));
      localStorage.setItem(place, JSON.stringify(start));
    },
    {
      shift: opening - Date.now(),
      trade: tradeKey,
      place: placeKey,
      // Outside the ring and too far for the model, heading for the middle.
      start: { pos: { x: ground.x - 1540, z: ground.z }, headingRad: Math.PI / 2 },
      kits: {
        purse: 5000,
        hold: { powder: 3, shot: 3 },
        markets: {},
        shipyard: ['gun-4-1', 'gun-6-2', 'gun-4-3'].map((item) => ({
          item,
          commandId: 'journey-fitting-' + item,
          port: 'venice',
          total: 1,
        })),
      },
    },
  );
  await page.goto('/?quality=low');
  await expect(page.getByTestId('hud-speed')).toBeVisible(wait);

  await page.keyboard.press('m');
  const chart = page.getByRole('region', { name: 'Mediterranean atlas' });
  const sign = chart.locator('.hunt-link');
  await expect(sign).toContainText('Northern Adriatic', wait);
  await sign.click();
  await expect(chart).toContainText('to start the hunt.');
  await expect(chart.getByTestId('hunt-reach')).toContainText('A personal matter');
  await expect(chart.getByTestId('hunt-reach')).not.toContainText(/\d/);
  await expect(chart).not.toContainText('while online');
  await expect(chart.locator('.hunt-mark')).toHaveCount(1);
  await page.screenshot({ path: 'lab-captures/solo-kraken/chart-ground.png' });
  await sign.click();
  await expect(chart).toContainText('Kraken · Ionian Sea');
  await page.keyboard.press('m');
  expect(models).toEqual([]);

  // Sail in from the last few metres; the way there is ordinary sailing.
  await page.evaluate(
    ([key, pos]) =>
      addEventListener('pagehide', () => localStorage.setItem(key, JSON.stringify({ pos, headingRad: Math.PI / 2 }))),
    [placeKey, { x: ground.x - 728, z: ground.z }] as const,
  );
  await page.reload();
  await expect(page.getByTestId('hud-speed')).toBeVisible(wait);
  await expect(page.getByTestId('kraken-helm')).toHaveCount(0);
  await page.keyboard.press('o');
  // The captain's own eyes ride the hull under way, and leave the fight to its own camera before that has loaded.
  const eyes = page.getByRole('button', { name: 'Captain’s view' });
  await eyes.click();
  await expect.poll(async () => (await inspect(page)).felt.captainView, wait).toBe(true);
  let surface = () => {};
  const below = new Promise<void>((up) => (surface = up));
  await page.route(/kraken\.glb/, async (route) => {
    await below;
    await route.continue();
  });
  expect((await inspect(page)).felt.fromHelmM).toBeCloseTo(0.14, 1);
  const status = page.getByTestId('kraken-status');
  await expect(status).toContainText('Kraken 100%', wait);
  await expect(status).toContainText('Hull 100');
  await page.keyboard.press('x');
  await expect(eyes).toBeHidden();
  await expect.poll(async () => (await inspect(page)).felt.captainView, wait).toBe(false);
  surface();
  await shoot(page);
  const shot = await saved(page);
  expect(shot).toMatchObject({ purse: 5000, hold: { powder: 2, shot: 2 }, kraken: { hunt: { reserve: 7 } } });
  await expect.poll(async () => (await inspect(page)).kraken?.visible, wait).toBe(true);
  await page.screenshot({ path: 'lab-captures/solo-kraken/hunt.png' });
  await expect.poll(async () => (await saved(page)).kraken!.hunt!.battle.strength, wait).toBe(168);

  // The same fight goes on after a reload, and nothing is given back.
  const before = await saved(page);
  await page.reload();
  await expect(status).toContainText('Kraken 93%', wait);
  const after = await saved(page);
  expect(after.kraken!.hunt!.battle.hull).toBeLessThanOrEqual(before.kraken!.hunt!.battle.hull);
  expect(after.kraken!.hunt!.battle.tick).toBeGreaterThanOrEqual(before.kraken!.hunt!.battle.tick);
  expect(after).toMatchObject({ purse: 5000, hold: { powder: 2, shot: 2 }, kraken: { hunt: { reserve: 7 } } });

  // Stand in for the ten broadsides between: one more hit will do. The page being left saves first.
  await page.evaluate(
    (key) =>
      addEventListener('pagehide', () => {
        const voyage = JSON.parse(localStorage.getItem(key)!) as Voyage;
        Object.assign(voyage.kraken!.hunt!.battle, { strength: 4, hull: 100 });
        localStorage.setItem(key, JSON.stringify(voyage));
      }),
    tradeKey,
  );
  await page.reload();
  await expect(status).toContainText('Kraken 3%', wait);
  await shoot(page).catch(async (error: unknown) => {
    // The winning ball can land before the helm shows the shot.
    if (!(await page.getByTestId('log-moment').isVisible())) throw error;
  });
  const result = page.getByTestId('log-moment').filter({ hasText: 'The Kraken is beaten' });
  await expect(result).toContainText('+120 silver', wait);
  const paid = await saved(page);
  expect(paid.purse).toBe(17000);
  expect(paid.kraken!.hunt).toBeUndefined();
  await expect(page.getByTestId('hud-purse')).toHaveText('170.00');
  await page.screenshot({ path: 'lab-captures/solo-kraken/victory.png' });

  await result.getByRole('button', { name: 'Well done' }).click();

  // Inside the ring still, but he is resting: no fight, no second prize, one mark on the chart.
  await page.reload();
  await expect(page.getByTestId('hud-speed')).toBeVisible(wait);
  await page.keyboard.press('m');
  await expect(sign).toContainText('Ionian Sea', wait);
  await page.keyboard.press('m');
  await expect(page.getByTestId('kraken-helm')).toHaveCount(0);
  expect((await saved(page)).purse).toBe(17000);
  expect(calls).toEqual([]);
});
