import type { Page } from '@playwright/test';
import { expect, lab, labState, openLab, test, type LabHook } from './support/lab';

test('a deliberate merchant raid changes reputation, cargo and only the targeted ship’s wear', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLab(page, { paused: 1, quality: 'low' });
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Piracy · Neutral' }).click();
  const panel = page.getByRole('region', { name: 'Merchant raids' });
  const selected = await panel.getByLabel('NPC merchant').inputValue();
  const target = (await labState(page)).trade!.piracy.targets.find((m) => m.id === selected)!;
  const raid = panel.getByRole('button', { name: 'Attack', exact: true });
  await expect(raid).toBeDisabled();
  await panel.getByRole('button', { name: 'Follow at full sail' }).click();
  expect((await labState(page)).ship.followingMerchant).toBe(selected);
  await panel.getByRole('button', { name: 'Stop following' }).click();
  expect((await labState(page)).ship.followingMerchant).toBeNull();
  await panel.getByRole('button', { name: 'Follow at full sail' }).click();
  await page.evaluate((id) => {
    const l = (window as unknown as { __aosLab: LabHook }).__aosLab;
    for (let i = 0; i < 60 && l.trade?.piracy.targets.find((m) => m.id === id)?.reason; i++) l.control.step(1);
  }, selected);
  await expect(raid).toBeEnabled();
  await raid.click();
  await expect(panel).toContainText('Attack ' + target.name + ' now?');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  expect((await labState(page)).trade!.piracy.reputation).toBe(0);
  await raid.click();
  await panel.getByRole('button', { name: 'Confirm attack' }).click();
  await expect(panel).toContainText('Raided ' + target.name);
  await expect(panel).toContainText('Already raided');
  await lab(page, 'nextFrames', 2);
  const view = await lab(page, 'inspect');
  expect(view.economy.piracy).toMatchObject({ faction: 'Pirates', standing: 'Pirate', reputation: -25 });
  expect(view.economy.hold.usedKg).toBe(320);
  expect(view.ship.damageFraction).toBeCloseTo(0.1);
  expect(view.traffic.filter((m) => m.damageFraction > 0).map((m) => m.id)).toEqual([selected]);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as unknown as { __aosLab?: LabHook }).__aosLab?.ready, null, {
    timeout: 120000,
  });
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('button', { name: 'Piracy · Pirate' })).toBeVisible();
  expect((await labState(page)).trade!.piracy.targets.find((m) => m.id === selected)!.cooldownSec).toBeGreaterThan(0);
});

const alongside = {
  x: -1280,
  z: -2650,
  quality: 'medium',
  zoom: 0.32,
  heading: 0,
  orbit: 0,
  sea: 'breeze',
  sails: 'furled',
  hour: 12,
  t: 80,
  paused: 1,
};

// Project a point on the visible hull into the due-north sailing view. Use a real
// pointer event so a bad mesh filter, device-pixel conversion or HUD hit fails the journey.
async function hullPoint(page: Page, pos: { x: number; z: number }) {
  const view = page.viewportSize()!;
  const c = await lab(page, 'camera');
  const ship = await lab(page, 'pose');
  const dx = pos.x - ship.x;
  const dz = pos.z - ship.z;
  const h = 2.3 - c.targetY;
  const sin = Math.sin(c.betaRad);
  const cos = Math.cos(c.betaRad);
  const scale = view.height / 2 / Math.tan(0.4) / (c.radiusM + dz * sin - h * cos);
  return { x: view.width / 2 + dx * scale, y: view.height / 2 - (h * sin + dz * cos) * scale };
}
async function approachMerchant(page: Page, index: number, dx = 35, dz = 58) {
  const merchant = (await labState(page)).trade!.piracy.targets[index]!;
  await lab(page, 'setPose', { x: merchant.pos.x - dx, z: merchant.pos.z - dz, headingDeg: 0, speedKn: 0 });
  await lab(page, 'nextFrames', 4);
  return { merchant, position: await hullPoint(page, merchant.pos) };
}

test('ship orders: right-click selects the visible merchant, trades both ways and confirms only the chosen attack', async ({
  page,
}) => {
  await openLab(page, alongside);
  const { merchant, position } = await approachMerchant(page, 0);
  const canvas = page.locator('#renderCanvas');
  const menu = page.getByRole('dialog', { name: 'Ship orders' });
  await lab(page, 'setWaypoint', { x: 125, z: -52 });
  const course = (await labState(page)).ship.waypoint;
  await canvas.click({ position, button: 'right' });
  await expect(menu.getByRole('heading')).toHaveText(merchant.name);
  for (const name of ['Attack', 'Trade', 'Menace', 'Bribe'])
    await expect(menu.getByRole('button', { name, exact: true })).toBeEnabled();
  await menu.getByRole('button', { name: 'Attack', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  expect((await labState(page)).ship.waypoint).toEqual(course);
  expect((await lab(page, 'hold')).usedKg).toBe(0);
  await canvas.click({ position, button: 'right' });
  await menu.getByRole('button', { name: 'Trade', exact: true }).click();
  const sell = menu.getByRole('button', { name: /Sell wine/ });
  await expect(sell).toBeDisabled();
  await menu.getByRole('button', { name: /Buy wine/ }).click();
  expect((await lab(page, 'hold')).usedKg).toBe(80);
  expect((await lab(page, 'wallet')).minor).toBe(29720);
  await sell.click();
  expect((await lab(page, 'hold')).usedKg).toBe(0);
  expect((await lab(page, 'wallet')).minor).toBe(29940);
  await menu.getByRole('button', { name: 'Back' }).click();
  await menu.getByRole('button', { name: 'Attack', exact: true }).click();
  await menu.getByRole('button', { name: 'Confirm attack' }).click();
  await expect(menu).toContainText('Raided ' + merchant.name);
  await expect(menu.getByRole('button', { name: 'Menace' })).toBeDisabled();
  await lab(page, 'nextFrames', 2);
  expect((await lab(page, 'inspect')).traffic.filter((t) => t.damageFraction > 0).map((t) => t.id)).toEqual([
    merchant.id,
  ]);
  await canvas.click({ position: { x: 770, y: 95 } });
  await expect(menu).toBeHidden();
  expect((await labState(page)).ship.waypoint).toEqual(course);
});

test.describe('touch orders', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  test('ship orders: a tap on a merchant can demand tribute or pay a bribe without a waypoint', async ({ page }) => {
    await openLab(page, { ...alongside, quality: 'low' });
    const { merchant, position } = await approachMerchant(page, 0, 18, 56);
    await page.locator('#renderCanvas').tap({ position });
    const menu = page.getByRole('dialog', { name: 'Ship orders' });
    await expect(menu.getByRole('heading')).toHaveText(merchant.name);
    await expect(menu).toBeInViewport({ ratio: 1 });
    await menu.getByRole('button', { name: 'Menace' }).tap();
    await menu.getByRole('button', { name: 'Confirm menace' }).tap();
    expect((await lab(page, 'hold')).usedKg).toBe(160);
    expect((await labState(page)).trade!.piracy.reputation).toBe(-10);
    await expect(menu.getByRole('button', { name: 'Attack', exact: true })).toBeDisabled();
    await menu.getByRole('button', { name: 'Bribe', exact: true }).tap();
    await menu.getByRole('button', { name: 'Confirm bribe' }).tap();
    const s = await labState(page);
    expect(s.trade!.wallet.minor).toBe(28500);
    expect(s.trade!.piracy.reputation).toBe(0);
    expect(s.ship.waypoint).toBeNull();
    expect((await lab(page, 'inspect')).traffic.every((t) => t.damageFraction === 0)).toBe(true);
    await menu.getByRole('button', { name: 'Close merchant orders' }).tap();
    await expect(menu).toBeHidden();
  });
});

test('ship orders: Red Kestrel accepts payment for safe passage without paying a bounty', async ({ page }) => {
  await openLab(page, { ...alongside, quality: 'low' });
  const raider = (await labState(page)).trade!.patrol.raider!;
  await lab(page, 'setPose', { x: raider.pos.x - 35, z: raider.pos.z - 58, headingDeg: 0, speedKn: 0 });
  await lab(page, 'step', 0.15);
  await lab(page, 'nextFrames', 4);
  const fight = (await labState(page)).trade!.patrol.battle!;
  const position = await hullPoint(page, fight.pos);
  const canvas = page.locator('#renderCanvas');
  const menu = page.getByRole('dialog', { name: 'Ship orders' });
  await canvas.click({ position, button: 'right' });
  await expect(menu.getByRole('heading')).toHaveText('Red Kestrel');
  await menu.getByRole('button', { name: 'Attack', exact: true }).click();
  expect((await labState(page)).trade!.patrol.battle!.enemy).toBeLessThan(fight.enemy);
  await canvas.click({ position, button: 'right' });
  await menu.getByRole('button', { name: 'Trade', exact: true }).click();
  await expect(menu.getByRole('button', { name: 'Confirm trade' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.getByRole('button', { name: 'Parley', exact: true }).press('Enter');
  await expect(menu).toBeFocused();
  await menu.getByRole('button', { name: 'Bribe', exact: true }).click();
  await menu.getByRole('button', { name: 'Confirm bribe' }).click();
  await expect(menu).toBeHidden();
  expect((await labState(page)).trade!.patrol.battle!.outcome).toBe('escaped');
  await lab(page, 'step', 10);
  expect((await lab(page, 'wallet')).minor).toBe(29000);
  expect((await labState(page)).trade!.patrol.battle).toBeNull();
});
