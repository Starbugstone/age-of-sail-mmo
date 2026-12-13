import { walkToService, boardShip } from './support/port';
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
const TUNA_BOUT = { fishing: 'fixture', t: 3540, hour: 10, season: 'summer', sea: 'breeze', paused: 1 };

const net = async (page: Page) => (await lab(page, 'inspect')).ship.net;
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
  await expect(hud.getByRole('button', { name: 'Dock at Velastra' })).toHaveCount(0);
  await page.keyboard.press('b');
  await expect(page.getByTestId('market')).toBeHidden();
  await expect(hud).toContainText('Slow below 1 kn or anchor to dock at Velastra.');

  await lab(page, 'setPose', VELASTRA_BERTH);
  await expect(hud).toContainText('Held by Merchants');
  await hud.getByRole('button', { name: 'Dock at Velastra' }).click();
  await expect(page.getByTestId('walkable-port')).toBeVisible();
  await expect(page.getByTestId('walkable-port')).toContainText('Held by Merchants');
  await page.keyboard.press('b');
  await expect(page.getByTestId('market')).toBeHidden();
  await walkToService(page, 'market');
  const market = page.getByRole('dialog', { name: 'Market at Velastra' });
  await expect(market).toBeVisible();
  await expect(market.getByRole('button', { name: 'Close Esc' })).toBeFocused();
  const oil = market.getByTestId('market-olive-oil');
  await expect(oil).toContainText('Cheap here');
  await expect(oil).toContainText('Torre Grigia resale · +0.85 silver');
  await expect(market.getByTestId('market-grain')).toContainText('Dear here');
  await expect(market.getByTestId('market-timber')).toContainText('Neutral');
  await oil.getByLabel('Quantity of olive oil in jars').fill('100');
  await expect(oil).toContainText('Hold after 6 of 120 t');
  await market.getByRole('button', { name: /^Buy 100 olive oil for 180\.00 silver$/ }).click();
  await expect(market.getByTestId('market-receipt')).toHaveText(
    'Bought 100 jars of olive oil for 180.00 silver at Velastra.',
  );
  await expect(market.getByTestId('market-olive-oil')).toContainText('100');
  await oil.getByLabel('Quantity of olive oil in jars').focus();
  await page.keyboard.press('Escape');
  await expect(market).toBeHidden();
  await expect(page.getByTestId('walkable-port').locator('canvas')).toBeFocused();
  await page.keyboard.press('e');
  await expect(market).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(market).toBeHidden();
  await boardShip(page);
  await expect(hud.getByRole('button', { name: /Market|Shipyard/ })).toHaveCount(0);
  await page.keyboard.press('b');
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

test('trade: phone market stacks cards, caps both sides and keeps the receipt visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openLab(page, { paused: 1, hour: 11 });
  await lab(page, 'setPose', VELASTRA_BERTH);
  await page.getByRole('button', { name: 'Dock at Velastra' }).click();
  await walkToService(page, 'market');
  const market = page.getByTestId('market');
  const oil = market.getByTestId('market-olive-oil');
  const quantity = oil.getByRole('spinbutton');
  await expect(quantity).toHaveValue('1');
  await oil.getByRole('button', { name: 'Increase quantity of olive oil' }).click();
  await expect(quantity).toHaveValue('2');
  await oil.getByRole('button', { name: 'Decrease quantity of olive oil' }).click();
  await expect(quantity).toHaveValue('1');
  await quantity.fill('167');
  await expect(oil.getByRole('button', { name: /^Buy 167/ })).toBeDisabled();
  await oil.getByRole('button', { name: 'Max buy' }).click();
  await expect(quantity).toHaveValue('166');
  await expect(oil).toContainText('Hold after 9.96 of 120 t');
  await oil.getByRole('button', { name: 'Buy 166 olive oil for 298.80 silver' }).click();
  await expect(market.getByTestId('market-receipt')).toContainText('Bought 166 jars of olive oil');
  await expect(oil.getByRole('button', { name: 'Max buy' })).toBeDisabled();

  await oil.getByRole('button', { name: 'Max sell' }).click();
  await expect(quantity).toHaveValue('166');
  const sell = oil.getByRole('button', { name: 'Sell 166 olive oil for 265.60 silver' });
  const control = await quantity.boundingBox();
  const action = await sell.boundingBox();
  expect(action!.y).toBeGreaterThan(control!.y + control!.height);
  await sell.click();
  await expect(market.getByTestId('market-receipt')).toContainText('Sold 166 jars of olive oil');
  await market.getByTestId('market-salted-fish').scrollIntoViewIfNeeded();
  await expect(market.getByTestId('market-receipt')).toBeInViewport({ ratio: 1 });
  await expect(market.getByRole('button', { name: 'Close Esc' })).toBeInViewport();
  const overflow = await market.evaluate((dialog) =>
    [dialog, ...dialog.querySelectorAll('.good, .goods')].some((el) => el.scrollWidth > el.clientWidth),
  );
  expect(overflow).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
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
  const mark = (await lab(page, 'region')).places.find((p) => p.id === 'torre-grigia')!.pos;
  for (let i = 0; i < 60; i++) {
    const p = await lab(page, 'step', 1);
    if (Math.hypot(p.x - mark.x, p.z - mark.z) < 10) break;
  }
  expect((await economy(page)).docked).toBeNull(); // sailing out of Velastra's radius undocked the ship
  await lab(page, 'setHelm', { sails: 'furled' });
  await holdingAnchor(page);
  const pose = await lab(page, 'pose');
  expect(pose.grounded).toBe(false);
  await page.getByTestId('hud-trade').getByRole('button', { name: 'Dock at Torre Grigia' }).click();
  await walkToService(page, 'market');
  await expect(page.getByTestId('market')).toContainText('Torre Grigia');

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
  await openLab(page, { ...TUNA_BOUT, sails: 'furled', zoom: 0.1, quality: 'medium' });
  await expect(page.getByRole('button', { name: 'Cast nets' })).toHaveCount(0);
  await lab(page, 'setPose', { ...SHOAL, headingDeg: 240 });
  await lab(page, 'step', 5);
  expect((await lab(page, 'pose')).speedKn).toBeLessThan(1);
  const fishing = page.getByTestId('hud-fishing');
  await expect(fishing).toContainText('Banco dei Tonni');
  await expect(fishing).toContainText('Birds working · tuna breaking');
  expect((await economy(page)).fishing.bout).toBe(true);

  await page.getByTestId('hud-trade').getByRole('button', { name: 'Cast nets' }).click();
  expect((await economy(page)).fishing.cast).toMatchObject({ groundId: 'banco-dei-tonni', bout: true });
  await lab(page, 'nextFrames', 2);
  expect((await net(page)).phase).toBe('cast');
  await expect.poll(async () => (await net(page)).drawCalls, { timeout: 60_000 }).toBeGreaterThan(0);
  const haul = page.getByTestId('hud-haul');
  await expect(haul).toBeDisabled();
  await lab(page, 'step', 30);
  await lab(page, 'nextFrames', 2);
  const soaking = await net(page);
  expect(soaking.phase).toBe('soak');
  expect(soaking.floatCount).toBeGreaterThan(8);
  expect(soaking.floats.every((p) => Math.abs(p.y - p.waterY - 0.075) < 0.001)).toBe(true);
  expect(Math.max(...soaking.floats.map((p) => p.x)) - Math.min(...soaking.floats.map((p) => p.x))).toBeGreaterThan(8);
  // The cast began a fraction of a second into a fixed step, so the rounded-up countdown reads 30 or 31.
  await expect(haul).toHaveText(/Haul in 0:3[01]/);
  await expect(haul).toBeDisabled();
  await lab(page, 'step', 29);
  await expect(haul).toHaveText(/Haul in 0:0[12]/);
  await expect(haul).toBeDisabled();
  await lab(page, 'step', 2);
  await expect(haul).toHaveText('Haul');
  await expect(haul).toBeEnabled();
  await lab(page, 'step', 29);
  await haul.click();
  const hold = await lab(page, 'hold');
  const fish = hold.items.find((i) => i.commodityId === 'fresh-fish')?.units ?? 0;
  // 600 an hour for 90 s = 15, ×1.5 in the bout, ×0.8–1.2 variation.
  expect(fish).toBeGreaterThanOrEqual(18);
  expect(fish).toBeLessThanOrEqual(27);
  await expect(page.getByTestId('hud-trade-message')).toContainText(`Hauled ${fish} baskets of fresh fish`);
  await expect(fishing).toContainText('Banco dei Tonni rests · 5:00');
  expect(await lab(page, 'haul')).toEqual({ ok: false, reason: 'No nets are out.' });

  await lab(page, 'step', 6.5);
  await lab(page, 'nextFrames', 1);
  await expect.poll(async () => (await net(page)).drawCalls, { timeout: 60_000 }).toBe(3);
  const hauled = await net(page);
  expect(hauled).toMatchObject({ phase: 'haul', catchUnits: fish });
  expect(hauled.lift).toBeGreaterThan(0.8);
  expect(hauled.fishCount).toBeGreaterThan(0);
  expect((await lab(page, 'inspect')).ship.crew.activities).toContain('haul net');
  await lab(page, 'step', 2);
  await lab(page, 'nextFrames', 1);
  expect((await net(page)).drawCalls).toBe(0);
  expect((await net(page)).phase).toBe('cooldown');

  // Go alongside at Torre Grigia and sell the catch.
  await lab(page, 'setPose', TORRE_BERTH);
  expect(await lab(page, 'dock')).toMatchObject({ ok: true });
  const before = (await lab(page, 'wallet')).minor;
  expect(await lab(page, 'trade', { side: 'sell', commodityId: 'fresh-fish', quantity: fish })).toMatchObject({
    ok: true,
  });
  expect((await lab(page, 'wallet')).minor - before).toBe(220 * fish);
});

test('fishing: chart labels and hatches both grounds at their charted radii', async ({ page }) => {
  type GroundCircle = { x: number; y: number; radius: number };
  type GroundCanvas = HTMLCanvasElement & { groundCircles?: GroundCircle[] };
  await page.addInitScript(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const { arc, clip, fillRect } = proto;
    let lastArc: GroundCircle;
    proto.fillRect = function (this: CanvasRenderingContext2D, ...args) {
      if (this.canvas.matches('[data-testid="chart"] canvas')) (this.canvas as GroundCanvas).groundCircles = [];
      fillRect.apply(this, args);
    };
    proto.arc = function (this: CanvasRenderingContext2D, ...args) {
      if ((this.canvas as GroundCanvas).groundCircles) {
        const [x, y, radius] = args;
        lastArc = { x, y, radius };
      }
      arc.apply(this, args);
    };
    proto.clip = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      (this.canvas as GroundCanvas).groundCircles?.push(lastArc);
      Reflect.apply(clip, this, args);
    };
  });

  await openLab(page, { paused: 1 });
  const { bounds, places } = await lab(page, 'region');
  await page.getByRole('button', { name: 'Chart M' }).click();
  const chart = page.getByRole('dialog', { name: 'Nautical chart' });
  await expect(chart.getByRole('group', { name: 'Chart legend' })).toContainText('Fishing ground');
  const canvas = chart.getByRole('application');
  await expect(canvas).toHaveAccessibleDescription(
    /Fish symbols mark Banco dei Tonni and Secca dei Franti\. Hatched circles show where to cast\./,
  );
  const grounds = places.filter((place) => place.kind === 'fishing-ground');
  expect(grounds.map(({ name }) => name)).toEqual(['Banco dei Tonni', 'Secca dei Franti']);
  const fitSpan = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) * 1.05;
  for (const span of [fitSpan, fitSpan * 0.8]) {
    await lab(page, 'nextFrames', 2);
    const { circles, width, height } = await canvas.evaluate((el: GroundCanvas) => ({
      circles: el.groundCircles ?? [],
      width: el.getBoundingClientRect().width,
      height: el.getBoundingClientRect().height,
    }));
    expect(circles).toHaveLength(2);
    for (const [i, { radiusM, pos }] of grounds.entries()) {
      expect(circles[i]!.radius).toBeCloseTo((radiusM * width) / span);
      expect(circles[i]!.x).toBeCloseTo(width / 2 + ((pos.x - (bounds.minX + bounds.maxX) / 2) * width) / span);
      expect(circles[i]!.y).toBeCloseTo(height / 2 - ((pos.z - (bounds.minZ + bounds.maxZ) / 2) * width) / span);
    }
    if (span === fitSpan) await chart.getByRole('button', { name: 'Zoom chart in' }).click();
  }
});

test('fishing: at UTC midnight both schools move and a saved cast still hauls exactly once', async ({ page }) => {
  const options = { paused: 1, sea: 'breeze', hour: 11, quality: 'medium' };
  await page.clock.setFixedTime(new Date('2026-12-12T23:59:55Z'));
  await openLab(page, options);
  const marks = async () => (await lab(page, 'region')).places.filter((p) => p.kind === 'fishing-ground');
  const yesterday = await marks();
  const banco = yesterday.find((p) => p.id === 'banco-dei-tonni')!;
  await lab(page, 'setHelm', { sails: 'furled' });
  await lab(page, 'setPose', { ...banco.pos, headingDeg: 240 });
  await lab(page, 'step', 5);
  await lab(page, 'nextFrames', 2);
  const schools = async () => (await lab(page, 'inspect')).wildlife.groundFish.map((g) => g.groundId);
  expect(await schools()).toContain(banco.id);
  await page.getByRole('button', { name: 'Cast nets' }).click();
  await lab(page, 'step', 30);
  expect((await economy(page)).fishing.cast?.centre).toEqual(banco.pos);

  // A sleeping tab may not receive its timer until the player comes back.
  await page.clock.setFixedTime(new Date('2026-12-13T00:00:05Z'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await lab(page, 'nextFrames', 2);
  const today = await marks();
  expect(today).toHaveLength(2);
  for (const mark of today) expect(mark.pos).not.toEqual(yesterday.find((p) => p.id === mark.id)!.pos);
  expect(await schools()).not.toContain(banco.id);
  await expect(page.getByTestId('hud-haul')).toBeDisabled();
  await openLab(page, options);
  expect(await marks()).toEqual(today);
  expect((await economy(page)).fishing.cast).toMatchObject({ groundId: banco.id, centre: banco.pos });
  await lab(page, 'step', 60);
  await page.getByTestId('hud-haul').click();
  const catchHeld = await lab(page, 'hold');
  expect(catchHeld.items.find((i) => i.commodityId === 'fresh-fish')?.units).toBeGreaterThan(0);
  expect(await lab(page, 'haul')).toEqual({ ok: false, reason: 'No nets are out.' });
  expect(await lab(page, 'hold')).toEqual(catchHeld);
  for (const mark of today) {
    await lab(page, 'setPose', { ...mark.pos, headingDeg: 0 });
    await lab(page, 'step', 1);
    await lab(page, 'nextFrames', 2);
    expect(await schools()).toContain(mark.id);
    await expect(page.getByTestId('hud-fishing')).toContainText(mark.name);
  }
});

test('fishing: nets foul when the ship gets under way', async ({ page }) => {
  await openLab(page, { ...TUNA_BOUT, t: 3000 });
  await lab(page, 'setPose', { ...SHOAL, headingDeg: 240 });
  expect(await lab(page, 'cast')).toMatchObject({ ok: true, receipt: { bout: false } });
  await lab(page, 'setPose', { ...SHOAL, headingDeg: 240, speedKn: 5 });
  await lab(page, 'step', 1);
  const e = await economy(page);
  expect(e.fishing.cast).toBeNull();
  await lab(page, 'nextFrames', 2);
  expect(await net(page)).toMatchObject({ phase: 'fouled', catchUnits: 0, fishCount: 0 });
  expect((await net(page)).trail).toBeGreaterThan(0);
  await lab(page, 'step', 5);
  await lab(page, 'nextFrames', 1);
  expect((await net(page)).phase).toBe('idle');
  expect(e.lastMessage).toBe('Nets fouled and lost their catch: the ship made way above 1 kn.');
  expect(e.hold.items).toEqual([]);
});

test('save: a reload keeps purse, hold and dock; Reset lab save starts afresh', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', hour: 11, x: 125, z: 43, heading: 90 });
  await lab(page, 'dock');
  await lab(page, 'trade', { side: 'buy', commodityId: 'salted-fish', quantity: 40 });
  const saved = await economy(page);
  // A saved mooring supplies the pose even when reloading at the default ocean spawn.
  await page.evaluate(() => history.replaceState(null, '', '?paused=1&quality=low'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as never as { __aosLab?: { ready?: boolean } }).__aosLab?.ready === true);
  const restored = await economy(page);
  expect(await lab(page, 'pose')).toMatchObject({ ...VELASTRA_BERTH, speedKn: 0, grounded: false });
  expect(restored.wallet).toEqual(saved.wallet);
  expect(restored.hold).toEqual(saved.hold);
  expect(restored.docked).toEqual({ settlementId: 'velastra', name: 'Velastra', owner: 'Merchants' });
  expect(restored.loadProblem).toBeNull();
  expect((await labState(page)).loadFraction).toBeCloseTo(2400 / 120000, 9);

  await page.getByRole('button', { name: /^Help/ }).click();
  await page.getByTestId('reset-lab-save').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('hud-wallet')).toHaveText('Purse 300.00 silver');
  expect(await lab(page, 'hold')).toMatchObject({ usedKg: 0, items: [] });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as never as { __aosLab?: { ready?: boolean } }).__aosLab?.ready === true);
  expect((await economy(page)).wallet.minor).toBe(30000);
});
