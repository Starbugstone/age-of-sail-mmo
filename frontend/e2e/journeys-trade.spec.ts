// Lab trading and fishing journeys (`run.sh journeys journeys-trade`), recipe:
// .claude/skills/ocean-lab-verify/journeys/trade-fishing.md. The lab authority is in-browser and
// untrusted (docs/decisions.md 2026-12-09): these prove the loop and its rules, not server security.
// Real clicks drive the HUD; control hooks place the ship and step the clock. Every test fails on a console error.
import type { Page } from '@playwright/test';
import { expect, lab, labState, openLab, test } from './support/lab';

const VELASTRA_BERTH = { x: 125, z: 43, headingDeg: 90 };
const TORRE_BERTH = { x: 2123, z: -1395, headingDeg: 180 };
const SHOAL = { x: 1500, z: -2500 };
/** Summer daylight in a breeze: the shared schedule has tuna feeding on the Banco from 3524 to 3732 s. */
const TUNA_BOUT = { t: 3540, hour: 10, season: 'summer', sea: 'breeze', paused: 1 };

const economy = async (page: Page) => (await lab(page, 'inspect')).economy;

async function holdingAnchor(page: Page): Promise<void> {
  await lab(page, 'setAnchor', true);
  for (let i = 0; i < 30 && (await labState(page)).ship.anchor !== 'holding'; i++) await lab(page, 'step', 1);
  expect((await labState(page)).ship.anchor).toBe('holding');
}

test('trade: dock at Velastra, buy olive oil in the market, undock', async ({ page }) => {
  await openLab(page, { paused: 1, hour: 11 });
  await lab(page, 'setPose', { ...VELASTRA_BERTH, speedKn: 4 });
  const hud = page.getByTestId('hud-trade');
  await expect(hud.getByRole('button', { name: 'Dock at Velastra' })).toBeDisabled();
  await expect(hud).toContainText('Slow below 1 kn or anchor to dock at Velastra.');

  await lab(page, 'setPose', VELASTRA_BERTH);
  await hud.getByRole('button', { name: 'Dock at Velastra' }).click();
  await expect(page.getByTestId('hud-docked')).toHaveText('Docked at Velastra');
  await hud.getByRole('button', { name: 'Market' }).click();
  const market = page.getByRole('dialog', { name: 'Market at Velastra' });
  await expect(market).toBeVisible();
  await market.getByLabel('Quantity of olive oil in jars').fill('100');
  await market.getByRole('button', { name: /^Buy 100 olive oil for 180\.00 silver$/ }).click();
  await expect(market.getByTestId('market-receipt')).toHaveText(
    'Bought 100 jars of olive oil for 180.00 silver at Velastra.',
  );
  await expect(market.getByTestId('market-olive-oil')).toContainText('100');
  // Keyboard: Escape closes the dialog and the helm keys stay off while it is open.
  await page.keyboard.press('Escape');
  await expect(market).toBeHidden();

  expect(await lab(page, 'wallet')).toMatchObject({ minor: 30000 - 18000, text: '120.00 silver' });
  const hold = await lab(page, 'hold');
  expect(hold).toMatchObject({ usedKg: 6000, items: [{ commodityId: 'olive-oil', units: 100 }] });
  const state = await labState(page);
  expect(state.loadSource).toBe('cargo');
  expect(state.loadFraction).toBeCloseTo(6000 / 120000, 9);
  await expect(page.getByTestId('hud-wallet')).toHaveText('Purse 120.00 silver');

  await hud.getByRole('button', { name: 'Undock' }).click();
  await expect(page.getByTestId('hud-docked')).toHaveCount(0);
  expect(await lab(page, 'trade', { side: 'sell', commodityId: 'olive-oil', quantity: 1 })).toEqual({
    ok: false,
    reason: 'Dock at a settlement to trade.',
  });
  // Strict hook validation, like the other hooks.
  await expect(
    page.evaluate(() =>
      (window as never as { __aosLab: { control: { dock(id: string): unknown } } }).__aosLab.control.dock('atlantis'),
    ),
  ).rejects.toThrow(/settlementId/);
});

test('trade: sail into Torre Grigia, anchor, dock and sell for the expected integer gain', async ({ page }) => {
  await openLab(page, { paused: 1, hour: 11, sea: 'breeze' });
  await lab(page, 'setPose', VELASTRA_BERTH);
  await lab(page, 'dock');
  await lab(page, 'trade', { side: 'buy', commodityId: 'olive-oil', quantity: 100 });
  await lab(page, 'trade', { side: 'buy', commodityId: 'wine', quantity: 50 });
  const before = (await lab(page, 'wallet')).minor;
  expect(before).toBe(30000 - 18000 - 11000);

  // Sail in from the west on the authority's own simulation, then anchor inside the docking radius.
  await lab(page, 'setPose', { x: 1750, z: -1395, headingDeg: 90, speedKn: 6 });
  await lab(page, 'setHelm', { sails: 'reefed' });
  for (let i = 0; i < 60; i++) {
    const p = await lab(page, 'step', 1);
    if (Math.hypot(p.x - 2110, p.z + 1395) < 90) break;
  }
  expect((await economy(page)).docked).toBeNull(); // sailing out of Velastra's radius undocked the ship
  await lab(page, 'setHelm', { sails: 'furled' });
  await holdingAnchor(page);
  const pose = await lab(page, 'pose');
  expect(pose.grounded).toBe(false);
  await page.getByTestId('hud-trade').getByRole('button', { name: 'Dock at Torre Grigia' }).click();
  await expect(page.getByTestId('hud-docked')).toHaveText('Docked at Torre Grigia');

  const oil = await lab(page, 'trade', { side: 'sell', commodityId: 'olive-oil', quantity: 100 });
  const wine = await lab(page, 'trade', { side: 'sell', commodityId: 'wine', quantity: 50 });
  expect(oil).toMatchObject({ ok: true, receipt: { totalMinor: 26500 } });
  expect(wine).toMatchObject({ ok: true, receipt: { totalMinor: 16000 } });
  const after = (await lab(page, 'wallet')).minor;
  expect(after - before).toBe(100 * 265 + 50 * 320);
  expect(after - 30000).toBe(100 * (265 - 180) + 50 * (320 - 220)); // 135.00 silver profit on the round trip
  expect((await lab(page, 'hold')).items).toEqual([]);
  expect((await labState(page)).loadFraction).toBe(0);
});

test('fishing: heave to on the Banco during a tuna bout, cast, haul, and sell the catch', async ({ page }) => {
  // The Banco is 80 m deep, beyond the 40 m anchor cable: heave to with the sails furled (under 1 kn).
  await openLab(page, { ...TUNA_BOUT, sails: 'furled' });
  await lab(page, 'setPose', { ...SHOAL, headingDeg: 240 });
  await lab(page, 'step', 5);
  expect((await lab(page, 'pose')).speedKn).toBeLessThan(1);
  const fishing = page.getByTestId('hud-fishing');
  await expect(fishing).toContainText('Banco dei Tonni');
  await expect(fishing).toContainText('birds working, tuna breaking');
  expect((await economy(page)).fishing.bout).toBe(true);

  await page.getByTestId('hud-trade').getByRole('button', { name: 'Cast nets' }).click();
  expect((await economy(page)).fishing.cast).toMatchObject({ groundId: 'banco-dei-tonni', bout: true });
  await lab(page, 'step', 30);
  // The cast began a fraction of a second into a fixed step, so the rounded-up countdown reads 30 or 31.
  await expect(fishing).toContainText(/haul in 3[01] s/);
  const haul = page.getByTestId('hud-trade').getByRole('button', { name: 'Haul' });
  await expect(haul).toBeDisabled();
  await lab(page, 'step', 60);
  await expect(haul).toBeEnabled();
  await haul.click();
  const hold = await lab(page, 'hold');
  const fish = hold.items.find((i) => i.commodityId === 'fresh-fish')?.units ?? 0;
  // 600 an hour for 90 s = 15, ×1.5 in the bout, ×0.8–1.2 variation.
  expect(fish).toBeGreaterThanOrEqual(18);
  expect(fish).toBeLessThanOrEqual(27);
  await expect(page.getByTestId('hud-trade-message')).toContainText(`Hauled ${fish} baskets of fresh fish`);
  await expect(fishing).toContainText('fish scattered, cast again in 300 s');
  expect(await lab(page, 'haul')).toEqual({ ok: false, reason: 'No nets are out.' });

  // Go alongside at Torre Grigia and sell the catch.
  await lab(page, 'setPose', TORRE_BERTH);
  expect(await lab(page, 'dock')).toMatchObject({ ok: true });
  const before = (await lab(page, 'wallet')).minor;
  expect(await lab(page, 'trade', { side: 'sell', commodityId: 'fresh-fish', quantity: fish })).toMatchObject({
    ok: true,
  });
  expect((await lab(page, 'wallet')).minor - before).toBe(220 * fish);
});

test('fishing: nets foul when the ship gets under way', async ({ page }) => {
  await openLab(page, { ...TUNA_BOUT, t: 3000 });
  await lab(page, 'setPose', { ...SHOAL, headingDeg: 240 });
  expect(await lab(page, 'cast')).toMatchObject({ ok: true, receipt: { bout: false } });
  await lab(page, 'setPose', { ...SHOAL, headingDeg: 240, speedKn: 5 });
  await lab(page, 'step', 1);
  const e = await economy(page);
  expect(e.fishing.cast).toBeNull();
  expect(e.lastMessage).toBe('Nets fouled and lost their catch: the ship made way above 1 kn.');
  expect(e.hold.items).toEqual([]);
});

test('save: a reload keeps purse, hold and dock; Reset lab save starts afresh', async ({ page }) => {
  await openLab(page, { paused: 1, hour: 11, x: 125, z: 43, heading: 90 });
  await lab(page, 'dock');
  await lab(page, 'trade', { side: 'buy', commodityId: 'salted-fish', quantity: 40 });
  const saved = await economy(page);
  await page.reload();
  await page.waitForFunction(() => (window as never as { __aosLab?: { ready?: boolean } }).__aosLab?.ready === true);
  const restored = await economy(page);
  expect(restored.wallet).toEqual(saved.wallet);
  expect(restored.hold).toEqual(saved.hold);
  expect(restored.docked).toEqual({ settlementId: 'velastra', name: 'Velastra' });
  expect(restored.loadProblem).toBeNull();
  expect((await labState(page)).loadFraction).toBeCloseTo(2400 / 120000, 9);

  await page.getByRole('button', { name: /^Help/ }).click();
  await page.getByTestId('reset-lab-save').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('hud-wallet')).toHaveText('Purse 300.00 silver');
  expect(await lab(page, 'hold')).toMatchObject({ usedKg: 0, items: [] });
  await page.reload();
  await page.waitForFunction(() => (window as never as { __aosLab?: { ready?: boolean } }).__aosLab?.ready === true);
  expect((await economy(page)).wallet.minor).toBe(30000);
});
