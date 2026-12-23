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
    const state = game.inspect();
    return {
      pos: pose.pos,
      sails: pose.sails,
      speedKn: pose.speedKn,
      rollDeg: pose.attitude.rollDeg,
      camera: pose.camera,
      battle: state.battle!,
      creature: state.kraken!,
    };
  }, seconds);
}

test('phone captain turns, fires, braces the slam and escapes under sail', async ({ page }) => {
  test.setTimeout(300000);
  await page.routeWebSocket(/\?token=/, () => undefined);
  const api: string[] = [];
  page.on('request', (req) => {
    if (new URL(req.url()).pathname.startsWith('/api/')) api.push(req.url());
  });
  const save = 'maestrale.mediterranean.solo.v1';
  await page.addInitScript((key) => localStorage.setItem(key, 'reserved voyage'), save);
  const url = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/kraken.glb') && r.ok(), {
    timeout: 80000,
  });
  await page.goto('/?practice=kraken&quality=medium&shot=1&pos=0,0&heading=140');
  expect(new URL((await url).url()).searchParams.get('v')).toMatch(/^[a-f0-9]{16}$/);
  await page.waitForFunction(() => '__maestrale' in window, null, { timeout: 90000 });
  const first = await read(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  expect(first.battle).toMatchObject({ outcome: null, heading: 0, edge: 678, hull: 100, hits: 0 });
  await expect(page.getByRole('button', { name: /escape|retreat|flee|leave/i })).toHaveCount(0);
  await expect(button('Fire starboard')).toBeDisabled();
  await button('Instructions').tap();
  await expect(page.getByText('To escape, sail out of its hunting ground.')).toBeVisible();
  await button('Resume').tap();
  const turn = await button('Turn left').boundingBox();
  if (!turn) throw Error('Missing port helm');
  await page.mouse.move(turn.x + turn.width / 2, turn.y + turn.height / 2);
  await page.mouse.down();
  await read(page, 4.35);
  await page.mouse.up();
  const aimed = await read(page, 1.65);
  expect(aimed.battle).toMatchObject({ side: 'starboard', canFire: true });
  const signal = await page.getByRole('status').boundingBox();
  if (!signal) throw Error('Missing battle signal');
  const { betaRad, fovRad } = aimed.camera;
  const horizon = (690 * (1 - 1 / (Math.tan(betaRad) * Math.tan(fovRad / 2)))) / 2;
  expect(horizon).toBeGreaterThan(signal.y + signal.height + 8);
  await button('Fire starboard').tap();
  expect((await read(page, 0.3)).battle).toMatchObject({ hits: 0, firing: true });
  const warning = await read(page, 8.7);
  expect(warning.battle).toMatchObject({ hits: 3, warning: 'slam', threatened: true, shot: 57, hull: 100 });
  await button('Brace').tap();
  const hit = await read(page, 2.8);
  expect(hit.battle).toMatchObject({ hull: 93, warning: null, outcome: null });
  await read(page, 3);
  await button('Repair').tap();
  await read(page, 3.5);
  await button('Increase sail').tap();
  await read(page, 0.3);
  await button('Increase sail').tap();
  const sailing = await read(page, 10);
  expect(sailing.battle).toMatchObject({ hull: 100, repairs: 2, sails: 'full', outcome: null });
  expect(sailing.battle.edge).toBeLessThan(first.battle.edge);
  expect(sailing.creature.x).not.toBe(first.creature.x);
  const clear = await read(page, 65);
  expect(clear.battle).toMatchObject({ outcome: 'escaped', edge: 0, prize: 0 });
  expect(clear.creature.visible).toBe(false);
  // Check the rendered ship after the result, independently of the frozen score.
  expect(clear.sails).toBe('full');
  expect(clear.speedKn).toBeGreaterThan(7);
  const leaving = await read(page, 3);
  expect(leaving.pos).not.toEqual(clear.pos);
  expect(leaving.battle.elapsed).toBe(clear.battle.elapsed);
  await expect(page.getByRole('heading', { name: 'Clear of the Kraken' })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), save)).toBe('reserved voyage');
  expect(api).toEqual([]);
});

test('idle reduced-motion brig takes the same blows, sinks and can try again', async ({ page }) => {
  test.setTimeout(300000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.routeWebSocket(/\?token=/, () => undefined);
  await page.goto('/?practice=kraken&quality=low&shot=1');
  await page.waitForFunction(() => '__maestrale' in window, null, { timeout: 90000 });
  await read(page);
  const still = await read(page, 15);
  expect(still.battle.warning).toBe('slam');
  expect(still.creature.phase).toBe('idle');
  const end = await read(page, 175);
  expect(end.battle).toMatchObject({ outcome: 'sunk', hull: 0, edge: 678, prize: 0 });
  await expect(page.getByRole('heading', { name: 'Brig lost at sea' })).toBeVisible();
  await page.getByRole('button', { name: 'Fight again' }).tap();
  await page.waitForFunction(() => '__maestrale' in window, null, { timeout: 90000 });
  expect((await read(page)).battle).toMatchObject({ outcome: null, hull: 100, wave: 1, shot: 60 });
});

test('phone broadside frees a caught brig before the hook resurfaces', async ({ page }) => {
  test.setTimeout(240000);
  await page.routeWebSocket(/\?token=/, () => undefined);
  await page.goto('/?practice=kraken&quality=medium&shot=1');
  await page.waitForFunction(() => '__maestrale' in window, null, { timeout: 90000 });
  await read(page, 29);
  await page.keyboard.down('KeyA');
  await read(page, 2);
  await page.keyboard.up('KeyA');
  const approach = await read(page, 8);
  expect(approach.battle).toMatchObject({ warning: 'grab', side: 'starboard', canFire: true });
  // The outer arm sweeps past the old portrait edge before the hook lands.
  const windup = await read(page, 4.5);
  expect(windup.creature.phase).toBe('windup');
  expect(windup.camera.radiusM).toBeGreaterThan(approach.camera.radiusM * 1.15);
  // Let the hook take the strain. This is late enough that the unrestrained
  // animation would already have carried the arm away from the ship.
  const held = await read(page, windup.battle.impactSec + 4);
  expect(held.battle.grip).toBeGreaterThan(0);
  expect(held.creature.hullM).toBeLessThan(0.3);
  expect(held.camera.radiusM).toBeGreaterThan(approach.camera.radiusM * 1.15);
  await expect(page.getByRole('status')).toContainText('Caught');
  await page.getByRole('button', { name: 'Fire starboard', exact: true }).tap();
  const freed = await read(page, 0.8);
  expect(freed.battle).toMatchObject({ broken: true, grip: 0, hits: 3, hull: 57 });
  await expect(page.getByRole('status')).toContainText('Grip broken');
  const clear = await read(page, 1);
  expect(clear.creature.hullM).toBeGreaterThan(held.creature.hullM + 1);
  expect(clear.rollDeg).toBeLessThan(held.rollDeg);
});

test.describe('landscape phone', () => {
  test.use({ viewport: { width: 740, height: 360 }, deviceScaleFactor: 2 });
  test('settles the hit even when the small warm-up frame sees one more mesh', async ({ page }) => {
    test.setTimeout(240000);
    await page.routeWebSocket(/\?token=/, () => undefined);
    await page.goto('/?practice=kraken&quality=high&shot=1');
    await page.waitForFunction(() => '__maestrale' in window, null, { timeout: 90000 });
    await read(page);
    await page.keyboard.down('KeyA');
    await read(page, 4.35);
    await page.keyboard.up('KeyA');
    await read(page, 1.65);
    await page.keyboard.press('KeyF');
    const impact = await read(page, 0.9);
    expect(impact.battle).toMatchObject({ hits: 3, strength: 168, side: 'starboard' });
    expect(impact.creature.visible).toBe(true);
    await expect(page.getByRole('status')).toContainText('Broadside hit');
  });
});
