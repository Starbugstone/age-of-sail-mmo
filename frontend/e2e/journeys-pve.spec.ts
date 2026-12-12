import { walkToService, boardShip } from './support/port';
import { expect, lab, labState, openLab, test, type LabHook } from './support/lab';
import type { Page } from '@playwright/test';

const click = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp('^' + name) }).click({ timeout: 15000 });
const pursuit = (page: Page) => page.getByRole('region', { name: 'Pirate pursuit' });
async function reload(page: Page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as unknown as { __aosLab?: LabHook }).__aosLab?.ready, null, {
    timeout: 120000,
  });
}
async function approach(page: Page) {
  await openLab(page, { paused: 1, quality: 'low' });
  await click(page, 'Mark pirate patrol');
  await expect(page.getByRole('region', { name: 'Exploration and waypoint' })).toContainText(
    'Entering the circle starts combat.',
  );
  const before = await lab(page, 'step', 37);
  await expect(pursuit(page)).toHaveCount(0);
  const camera = await lab(page, 'camera');
  await lab(page, 'openChart', true);
  const inside = await lab(page, 'step', 4);
  expect(inside.z).toBeGreaterThan(before.z);
  await expect(pursuit(page)).toContainText('Intercepting');
  expect((await labState(page)).ui.chartOpen).toBe(false);
  await expect(pursuit(page)).toContainText('Close to 75 m to fire');
  await expect(pursuit(page)).toContainText('Escape beyond 215 m');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Steer port' })).toBeVisible();
  expect((await lab(page, 'camera')).radiusM).toBe(camera.radiusM);
}

test('the pursuit score follows live play and the deck cannon reloads independently', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await approach(page);
  const score = async () => (await lab(page, 'inspect')).audio.combatMusic;
  expect(await score()).toBe(false);
  await lab(page, 'resume');
  await expect.poll(score, { timeout: 15000 }).toBe(true);
  await lab(page, 'pause');
  await expect.poll(score).toBe(false);
  await lab(page, 'step', 2.4);
  await page.keyboard.press('6');
  await expect(pursuit(page)).toContainText('Deck cannon');
  await expect(pursuit(page).getByRole('button', { name: /^Deck/ })).toBeDisabled();
  await expect(pursuit(page).getByRole('button', { name: /^Fire/ })).toBeEnabled();
  await lab(page, 'resume');
  await expect.poll(score).toBe(true);
  await lab(page, 'pause');
  await lab(page, 'step', 100);
  await lab(page, 'resume');
  await lab(page, 'nextFrames', 2);
  expect(await score()).toBe(false);
});

test('intercept under sail, brace, ram, sink and reload without paying twice', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 720 });
  await approach(page);
  await click(page, 'Track pirate');
  await lab(page, 'step', 1.8);
  await expect(pursuit(page)).toContainText('Pirate shot in');
  await click(page, 'Deck');
  await lab(page, 'step', 1.1);
  await page.keyboard.press('2');
  await lab(page, 'step', 1.1);
  await click(page, 'Fire');
  await expect(page.getByRole('button', { name: /^Fire/ })).toBeDisabled();
  await expect(pursuit(page).getByRole('button', { name: /Ram/ })).toHaveCount(0);
  await page.keyboard.press('4');
  const approachSpeed = (await lab(page, 'pose')).speedKn;
  await lab(page, 'step', 1.45);
  await expect(pursuit(page)).toContainText('Collision');
  expect((await lab(page, 'step', 0.2)).speedKn).toBeLessThan(approachSpeed * 0.8);
  const damaged = (await labState(page)).trade!.patrol.hull;
  expect(damaged).toBeLessThan(77);
  await lab(page, 'step', 3.3);
  await click(page, 'Fire');
  await lab(page, 'step', 4.6);
  await click(page, 'Deck');
  await expect(pursuit(page)).toContainText('Raider sunk');
  await reload(page);
  await expect(pursuit(page)).toContainText('Raider sunk');
  expect((await lab(page, 'wallet')).minor).toBe(34500);
  await lab(page, 'step', 9);
  await expect(pursuit(page)).toHaveCount(0);
  expect((await labState(page)).trade!.patrol.hull).toBeLessThanOrEqual(damaged);
  expect((await lab(page, 'wallet')).minor).toBe(34500);
});

// Fix only the lab authority's one-word draw. Commands contain no client-supplied roll.
async function fixRoll(page: Page, roll: number) {
  await page.addInitScript((n) => {
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (b) =>
      b instanceof Uint32Array && b.length === 1 ? b.fill(Math.floor(((n - 0.5) * 4294967296) / 100)) : random(b);
  }, roll);
}
async function closeAlongside(page: Page) {
  await approach(page);
  await lab(page, 'step', 2.9);
  await click(page, 'Brace');
  await lab(page, 'step', 0.6);
  await click(page, 'Fire');
  await lab(page, 'step', 2.2);
  await expect(pursuit(page)).toContainText('Collision');
  await expect(pursuit(page).getByRole('button', { name: /^Board/ })).toContainText('%');
  await click(page, 'Board');
}
test('repelled boarders lose hull and hands, no prize and no immediate retry', async ({ page }) => {
  await fixRoll(page, 100);
  await closeAlongside(page);
  const before = (await labState(page)).trade!;
  await lab(page, 'step', 4);
  await lab(page, 'nextFrames', 2);
  expect((await lab(page, 'inspect')).ship.crew.activities).toContain('boarding');
  await expect(pursuit(page)).toContainText('Cross the rails');
  await lab(page, 'step', 4.2);
  await expect(pursuit(page)).toContainText('Repelled');
  const after = (await labState(page)).trade!;
  expect(after.wallet.minor).toBe(before.wallet.minor);
  expect(after.patrol.hull).toBe(before.patrol.hull - 12);
  expect(after.patrol.battle?.odds.yours.hands).toBe(6);
  await expect(pursuit(page).getByRole('button', { name: /^Board/ })).toBeDisabled();
});

test('board on a phone, recover mid-grapple, sail back and repair at the shipyard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fixRoll(page, 1);
  await closeAlongside(page);
  const hull = (await labState(page)).trade!.patrol.hull;
  await lab(page, 'step', 3.4);
  await reload(page);
  await expect(pursuit(page)).toContainText('Boarding');
  await lab(page, 'step', 8.1);
  await expect(pursuit(page)).toContainText('Prize taken');
  expect((await lab(page, 'hold')).usedKg).toBe(1280);
  await lab(page, 'step', 9);
  // A boarding victory can leave the patrol waypoint active. Clear it before plotting a new leg.
  if ((await labState(page)).ship.waypoint) await click(page, 'Clear waypoint');
  await click(page, 'Mark Velastra');
  const dock = await page.evaluate(() => {
    const l = (window as unknown as { __aosLab: LabHook }).__aosLab;
    for (let i = 0; i < 400; i++) {
      l.control.step(1);
      if (l.trade?.dock && !l.trade.dockRefusal) return l.trade.dock.name;
    }
    return l.ui.waypointNotice;
  });
  expect(dock).toBe('Velastra');
  await click(page, 'Dock at Velastra');
  await walkToService(page, 'shipyard');
  await expect(page.getByRole('dialog')).toContainText(((80 - hull) * 0.5).toFixed(2) + ' silver');
  await click(page, 'Repair hull');
  expect((await lab(page, 'wallet')).minor).toBe(32250 - (80 - hull) * 50);
  expect((await labState(page)).trade?.patrol.hull).toBe(80);
  await expect(page.getByRole('button', { name: 'Repair hull' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await boardShip(page);
  await lab(page, 'nextFrames', 2);
  expect((await lab(page, 'inspect')).ship.damageFraction).toBe(0);
});

test('inaction costs hull and cargo while the helm stays live', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low' });
  await lab(page, 'setPose', { x: 125, z: 43, headingDeg: 90 });
  await lab(page, 'dock');
  await lab(page, 'trade', { side: 'buy', commodityId: 'wine', quantity: 10 });
  await click(page, 'Mark pirate patrol');
  await click(page, 'Undock');
  const arrived = await page.evaluate(() => {
    const l = (window as unknown as { __aosLab: LabHook }).__aosLab;
    for (let i = 0; i < 400 && !l.trade?.patrol.battle; i++) l.control.step(1);
    return !!l.trade?.patrol.battle;
  });
  expect(arrived).toBe(true);
  await page.keyboard.down('a');
  const start = await lab(page, 'pose');
  const turned = await lab(page, 'step', 1);
  await page.keyboard.up('a');
  expect(turned.headingDeg).not.toBe(start.headingDeg);
  await lab(page, 'setHelm', { sails: 'furled' });
  await page.evaluate(() => {
    const l = (window as unknown as { __aosLab: LabHook }).__aosLab;
    for (let i = 0; i < 80 && !l.trade?.patrol.battle?.outcome; i++) l.control.step(1);
  });
  await expect(pursuit(page)).toContainText(/Plundered by Red Kestrel · (cannon hit|collision) −\d+/);
  await expect(pursuit(page)).toContainText('Your hull fell to 0. Rescued with 10 hull.');
  await expect(pursuit(page).getByRole('progressbar', { name: 'Your hull' })).toHaveJSProperty('value', 0);
  await expect(pursuit(page)).toContainText('Lost 2 casks of wine');
  await lab(page, 'step', 9);
  await expect(pursuit(page)).toHaveCount(0);
  await expect(page.getByText(/Lost 2 casks of wine/)).toBeVisible();
  expect((await lab(page, 'hold')).usedKg).toBe(640);
  expect((await labState(page)).trade?.patrol.hull).toBe(10);
  await lab(page, 'nextFrames', 2);
  expect((await lab(page, 'inspect')).ship).toMatchObject({ damageFraction: 0.875, smouldering: true });
  await lab(page, 'setReducedMotion', true);
  await lab(page, 'nextFrames', 2);
  expect((await lab(page, 'inspect')).ship).toMatchObject({ damageFraction: 0.875, smouldering: false });
  await click(page, 'Plot repairs at Velastra');
  expect((await labState(page)).ship.waypoint).not.toBeNull();
  await click(page, 'Dismiss battle report');
  await expect(page.getByText('Battle report')).toHaveCount(0);
});
