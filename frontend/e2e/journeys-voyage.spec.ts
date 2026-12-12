import { walkToService, boardShip } from './support/port';
import type { Page } from '@playwright/test';
import { expect, lab, labState, openLab, test, type LabHook } from './support/lab';

const velastra = { x: 125, z: -52 };
const torre = { x: 2028, z: -1395 };
async function plot(page: Page, point: typeof torre) {
  await page.getByRole('button', { name: 'Chart M' }).click();
  const map = page.getByRole('dialog', { name: 'Nautical chart' }).locator('canvas');
  await map.waitFor();
  const box = (await map.boundingBox())!;
  await map.click({
    position: { x: box.width * (0.5 + point.x / 8400), y: box.height / 2 - (box.width * point.z) / 8400 },
  });
  await page.keyboard.press('m');
  expect((await labState(page)).ship.waypoint).toBeTruthy();
}
async function dock(page: Page, name: string) {
  const result = await page.evaluate((target) => {
    const l = (window as unknown as { __aosLab: LabHook }).__aosLab;
    for (let i = 0; i < 510; i++) {
      const p = l.control.step(1);
      if (
        p.grounded ||
        (l.trade?.dock?.name === target && !l.trade.dockRefusal) ||
        (!l.ship.waypoint && p.speedKn < 0.05)
      )
        break;
    }
    return { dock: l.trade?.dock?.name, notice: l.ui.waypointNotice };
  }, name);
  expect(result.dock, result.notice).toBe(name);
  await page.getByRole('button', { name: 'Dock at ' + name }).click();
}
const castOff = async (page: Page) => page.getByRole('button', { name: 'Undock', exact: true }).click();
test('departure: plotting while docked activates the same voyage as plotting after cast-off', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low' });
  for (const [x, z, headingDeg, target] of [
    [125, 43, 90, torre],
    [2123, -1395, 180, velastra],
  ] as const) {
    for (const before of [true, false]) {
      await lab(page, 'setPose', { x, z, headingDeg });
      await lab(page, 'dock');
      if (before) await plot(page, target);
      await castOff(page);
      if (!before) {
        expect((await lab(page, 'step', 1)).speedKn).toBe(0);
        await plot(page, target);
      }
      const p = await lab(page, 'step', 15);
      expect(p.sails).toBe('reefed');
      expect(p.speedKn).toBeGreaterThan(1);
      expect((await labState(page)).ship.waypoint).toBeTruthy();
      await lab(page, 'setPose', { x, z, headingDeg });
      await lab(page, 'dock');
      const stops = [target, target === torre ? velastra : torre];
      if (before) await lab(page, 'setRoute', stops);
      await lab(page, 'undock');
      if (!before) await lab(page, 'setRoute', stops);
      expect((await lab(page, 'step', 15)).speedKn).toBeGreaterThan(1);
      expect(await lab(page, 'route')).toMatchObject({ stops, currentIndex: 0, paused: false });
    }
  }
});

test('trading circuit: sail from spawn and bring the profit back to Velastra', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low' });
  async function order(side: 'Buy' | 'Sell', good: string) {
    await walkToService(page, 'market');
    const row = page.getByTestId('market-' + good);
    await row.getByRole('spinbutton').fill('100');
    await row.getByRole('button', { name: new RegExp('^' + side + ' 100 ') }).click();
    await expect(page.getByTestId('market-receipt')).toContainText('100');
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button', { name: 'Mark Velastra' }).click();
  await dock(page, 'Velastra');
  await order('Buy', 'olive-oil');
  expect((await lab(page, 'hold')).usedKg).toBe(6000);
  await boardShip(page);
  await page.getByRole('button', { name: 'Mark Torre Grigia' }).click();
  await castOff(page);
  await dock(page, 'Torre Grigia');
  await order('Sell', 'olive-oil');

  expect((await lab(page, 'wallet')).minor).toBe(38500);
  await order('Buy', 'grain');
  await boardShip(page);
  await expect(page.getByTestId('delivery')).toContainText('85.00 silver profit');
  expect((await lab(page, 'hold')).usedKg).toBe(5000);
  await plot(page, velastra);
  await castOff(page);
  await dock(page, 'Velastra');
  await order('Sell', 'grain');
  expect((await lab(page, 'hold')).usedKg).toBe(0);
  expect((await lab(page, 'wallet')).minor).toBe(47500);
});

async function reload(page: Page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as unknown as { __aosLab?: LabHook }).__aosLab?.ready);
}

test('resume the current leg, then a paused route at anchor', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low' });
  await lab(page, 'setRoute', [velastra, torre]);
  const start = await lab(page, 'step', 12);
  await reload(page);
  expect(await lab(page, 'pose')).toEqual(start);
  expect((await labState(page)).ship.route).toMatchObject({ paused: false, stops: [velastra, torre] });
  await lab(page, 'setPose', { x: 0, z: -180, headingDeg: 90 });
  await lab(page, 'setAnchor', true);
  const holding = await lab(page, 'step', 30);
  await reload(page);
  expect(await lab(page, 'pose')).toEqual(holding);
  expect((await labState(page)).ship).toMatchObject({
    anchor: 'holding',
    route: { paused: true, pauseReason: 'Anchor dropped' },
  });
  expect((await lab(page, 'inspect')).ship.anchorVisual).toBe('underwater');
});

test('reload mid-cast freezes elapsed time and permits exactly one haul', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', hour: 10, season: 'summer' });
  await lab(page, 'setHelm', { sails: 'furled' });
  await lab(page, 'setPose', { x: 1500, z: -2500, headingDeg: 240 });
  expect((await lab(page, 'cast')).ok).toBe(true);
  const before = await lab(page, 'step', 32);
  await reload(page);
  expect(await lab(page, 'pose')).toEqual(before);
  expect((await lab(page, 'haul')).ok).toBe(false);
  await lab(page, 'step', 60);
  expect((await lab(page, 'haul')).ok).toBe(true);
  const cargo = await lab(page, 'hold');
  expect(cargo.usedKg).toBeGreaterThan(0);
  await reload(page);
  expect((await lab(page, 'haul')).ok).toBe(false);
  expect(await lab(page, 'hold')).toEqual(cargo);
});

test('the guide can be skipped and decorative fittings survive boarding and reload', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', zoom: 0.08, orbit: 90 });
  await page.getByRole('button', { name: 'Free sail' }).click();
  await lab(page, 'setPose', { x: 125, z: 43, headingDeg: 90 });
  await lab(page, 'dock');
  await lab(page, 'trade', { side: 'buy', commodityId: 'olive-oil', quantity: 150 });
  await lab(page, 'undock');
  await lab(page, 'setPose', { x: 2123, z: -1395, headingDeg: 180 });
  await lab(page, 'dock');
  await lab(page, 'trade', { side: 'sell', commodityId: 'olive-oil', quantity: 150 });
  await page.getByRole('button', { name: 'Go ashore' }).click();
  await walkToService(page, 'shipyard');
  const buy = async (id: string) =>
    page
      .getByTestId('yard-' + id)
      .getByRole('button')
      .click();
  await buy('cannons');
  await expect(page.getByTestId('yard-cannons').getByRole('button')).toBeDisabled();
  await page.keyboard.press('Escape');
  await lab(page, 'nextFrames', 2);
  expect((await lab(page, 'inspect')).ship.decorativeCannons).toBe(true);
  await walkToService(page, 'shipyard');
  await Promise.all([page.waitForEvent('domcontentloaded'), buy('lateen-coaster')]);
  await page.waitForFunction(() => (window as unknown as { __aosLab?: LabHook }).__aosLab?.ready);
  expect((await lab(page, 'hold')).capacityKg).toBe(17000);
  expect((await lab(page, 'wallet')).minor).toBe(3750);
  await expect(page.getByTestId('delivery')).toHaveCount(0);
  expect((await lab(page, 'inspect')).ship.decorativeCannons).toBe(true);
  await boardShip(page);
  await expect(page.getByTestId('hud-docked')).toContainText('Torre Grigia');
  await page.getByRole('button', { name: /^Help/ }).click();
  await Promise.all([page.waitForEvent('domcontentloaded'), page.getByTestId('reset-lab-save').click()]);
  await page.waitForFunction(() => (window as unknown as { __aosLab?: LabHook }).__aosLab?.ready);
  expect((await lab(page, 'hold')).capacityKg).toBe(120000);
  expect((await lab(page, 'wallet')).minor).toBe(30000);
  expect((await lab(page, 'inspect')).ship.decorativeCannons).toBe(false);
  expect((await labState(page)).saveNotice).toBe('');
});
