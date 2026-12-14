import { walkToService, boardShip } from './support/port';
import { expect, lab, labState, openLab, test, type LabHook } from './support/lab';
import type { Page } from '@playwright/test';

const click = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp('^' + name) }).click({ timeout: 15000 });
const pursuit = (page: Page) => page.getByRole('region', { name: 'Pirate pursuit' });
// 6.22 kn observed sails like the 13 kn these timings were made in (the sailing wind floor, docs/wind-physics.md).
const replay = { paused: 1, quality: 'low', sea: 'breeze', windFrom: 244, windKn: 6.22, events: 'fixture' };
async function reload(page: Page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as unknown as { __aosLab?: LabHook }).__aosLab?.ready, null, {
    timeout: 120000,
  });
}
async function approach(page: Page) {
  // These scenarios time each action against one repeatable approach speed.
  await openLab(page, replay);
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  await click(page, 'Mark pirate patrol');
  await lab(page, 'setHelm', { sails: 'reefed' });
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

const cutLines = (page: Page) => pursuit(page).getByRole('button', { name: 'Cut lines' });
const board = (page: Page) => pursuit(page).getByRole('button', { name: /^Board/ });

async function rush(page: Page) {
  // Keep pose, sail and clock overrides out of the URL so reload restores the voyage.
  await openLab(page, replay);
  await lab(page, 'setHelm', { sails: 'furled' });
  await lab(page, 'setPose', { x: 380, z: -1130, headingDeg: 0 });
  await lab(page, 'step', 15);
  await expect(pursuit(page)).toContainText('Boarding rush');
  await expect(cutLines(page)).toHaveCount(0);
  const ordinary = (await labState(page)).trade!.patrol.battle!.odds.chance;
  await lab(page, 'step', 2);
  await expect(pursuit(page)).toContainText('Lines fast');
  await expect(cutLines(page)).toBeEnabled();
  await expect(board(page)).toBeEnabled();
  await expect(board(page)).toContainText(`${ordinary + 40}% chance`);
  return (await labState(page)).trade!.patrol;
}

test('Red Kestrel rush: 4 cuts the lines without costing hull or hands', async ({ page }) => {
  const before = await rush(page);
  await page.keyboard.press('4');
  await expect(pursuit(page)).toContainText('Lines cut');
  await expect(cutLines(page)).toHaveCount(0);
  await expect(board(page)).toBeDisabled();
  // Beyond the original overrun deadline, while the raider is still turning away.
  await lab(page, 'step', 4.8);
  expect((await labState(page)).trade!.patrol).toMatchObject({
    hull: before.hull,
    battle: { rush: null, odds: { yours: { hands: 8 } } },
  });
});

test('Red Kestrel rush: 5 counter-boards at the displayed odds and takes the prize', async ({ page }) => {
  await fixRoll(page, 40);
  const before = await rush(page);
  const chance = before.battle!.odds.chance;
  await page.keyboard.press('5');
  await expect(pursuit(page).getByRole('progressbar', { name: 'Boarding progress' })).toBeVisible();
  await expect(cutLines(page)).toHaveCount(0);
  await lab(page, 'step', 8.1);
  await expect(pursuit(page)).toContainText(`Prize taken · 40 ≤ ${chance}%`);
  expect((await lab(page, 'hold')).usedKg).toBe(1280);
  expect((await lab(page, 'wallet')).minor).toBe(32250);
});

test.describe('Red Kestrel rush on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('tap Cut lines to break free', async ({ page }) => {
    await rush(page);
    await lab(page, 'nextFrames', 2);
    const chase = await lab(page, 'camera');
    expect(chase.betaRad).toBeGreaterThan(1);
    await page.getByRole('button', { name: /^Track pirate/ }).tap();
    await lab(page, 'step', 0.8);
    await lab(page, 'nextFrames', 2);
    const rails = await lab(page, 'camera');
    expect(rails.betaRad).toBeLessThan(0.8);
    expect(rails.zoom).toBe(chase.zoom);
    await expect(cutLines(page)).toBeInViewport();

    const originalViewport = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 568 });
    const shortPhone = await page.addStyleTag({
      content: ':root { --lab-ui-scale: 1.3 !important; --safe-bottom: 56px !important; }',
    });
    const utilities = page.getByRole('button', { name: /^(Chart|Help|Release view|Parley)\b/ });
    const instruments = page.getByRole('region', { name: /^(Navigation|Minimap)$/ });
    const top = await utilities.evaluateAll((buttons) =>
      Math.max(...buttons.map((b) => b.getBoundingClientRect().bottom)),
    );
    const bottom = await instruments.evaluateAll((items) =>
      Math.min(...items.map((i) => i.getBoundingClientRect().top)),
    );
    expect(bottom - top, 'open sea between the utility buttons and instruments').toBeGreaterThanOrEqual(75);
    const seaHit = await page
      .locator('#renderCanvas')
      .evaluate((sea, y) => document.elementFromPoint(innerWidth / 2, y) === sea, (top + bottom) / 2);
    expect(seaHit, 'the middle of the gap accepts sea gestures').toBe(true);

    const panel = pursuit(page);
    const scrolled = await panel.evaluate((region) => {
      region.scrollTop = region.scrollHeight;
      return region.scrollTop;
    });
    expect(scrolled).toBeGreaterThan(0);
    // Check even disabled orders without letting Playwright scroll them back into view.
    for (const name of ['Fire', 'Deck', 'Brace', 'Patch', 'Board', 'Cut lines']) {
      const order = panel.getByRole('button', { name: new RegExp(`^${name}\\b`) });
      await expect(order).toBeInViewport({ ratio: 1 });
      const target = await order.evaluate((button) => {
        const { left, top, width, height } = button.getBoundingClientRect();
        return { height, hit: button.contains(document.elementFromPoint(left + width / 2, top + height / 2)) };
      });
      expect(target.height, name).toBeGreaterThanOrEqual(44);
      expect(target.hit, name).toBe(true);
    }
    await cutLines(page).tap();
    await expect(pursuit(page)).toContainText('Lines cut');
    await expect(cutLines(page)).toHaveCount(0);
    await shortPhone.evaluate((style) => {
      style.parentNode!.removeChild(style);
    });
    await page.setViewportSize(originalViewport);
    await lab(page, 'step', 2);
    await lab(page, 'nextFrames', 2);
    expect((await lab(page, 'camera')).betaRad).toBeCloseTo(chase.betaRad);
  });
});

test('Red Kestrel rush: reload preserves the deadline and ignoring it costs hull and a hand', async ({ page }) => {
  const before = await rush(page);
  await lab(page, 'step', 2);
  const latched = (await labState(page)).trade!.patrol.battle!.rush!;
  await reload(page);
  await expect(cutLines(page)).toBeEnabled();
  expect((await labState(page)).trade!.patrol.battle!.rush).toEqual(latched);
  await lab(page, 'step', latched.remaining - 0.1);
  await expect(cutLines(page)).toBeEnabled();
  expect((await labState(page)).trade!.patrol.hull).toBe(before.hull);
  await lab(page, 'step', 0.2);
  await expect(pursuit(page)).toContainText('Overrun · −16 hull · A hand is out of the fight');
  await expect(cutLines(page)).toHaveCount(0);
  await expect(board(page)).toBeDisabled();
  expect((await labState(page)).trade!.patrol).toMatchObject({
    hull: before.hull - 16,
    battle: { rush: null, odds: { yours: { hands: 7 } } },
  });
});

test('inaction costs hull and cargo while the helm stays live', async ({ page }) => {
  await openLab(page, replay);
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
  const loss = (await labState(page)).trade!.patrol.battle!.lastLoss!;
  const cause =
    loss.cause === 'overrun' ? 'boarding party overran the deck' : loss.cause === 'ram' ? 'collision' : 'cannon hit';
  await expect(pursuit(page)).toContainText(`Plundered by Red Kestrel · ${cause} −${loss.amount}`);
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
