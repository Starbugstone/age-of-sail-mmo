import type { Page } from '@playwright/test';
import { expect, lab, labState, openLab, test, type LabHook } from './support/lab';
import { boardShip } from './support/port';

const options = { paused: 1, quality: 'low', hour: 12, season: 'summer', sea: 'breeze', windFrom: 244, windKn: 13 };
const book = (page: Page) => page.getByRole('dialog', { name: 'Ship’s contracts' });
const button = (page: Page, name: RegExp) => page.getByRole('button', { name });
const log = async (page: Page) => (await labState(page)).trade!.contracts;
const signal = async (page: Page) => (await lab(page, 'region')).places.find((p) => p.kind === 'distress');

async function sail(page: Page, goal: 'boat' | 'velastra' | 'torre-grigia' | 'patrol') {
  const ended = await page.evaluate((goal) => {
    const game = (window as unknown as { __aosLab: LabHook }).__aosLab;
    for (let i = 0; i < 580; i++) {
      const pose = game.control.step(1),
        trade = game.trade!;
      if (pose.grounded) return 'grounded';
      if (trade.patrol.battle) return 'patrol';
      if (goal === 'boat' && trade.contracts.distanceM <= 35 && !trade.contracts.lineRefusal) return goal;
      if (trade.dock?.settlementId === goal && !trade.dockRefusal) return goal;
    }
    return game.ui.waypointNotice || game.ship.route?.pauseReason || 'timeout';
  }, goal);
  expect(ended).toBe(goal);
}

test('rescue at sea, reload during recovery, pay exactly once and take a new notice in the tavern', async ({
  page,
}) => {
  const replay = { ...options, events: 'fixture' };
  await openLab(page, replay);
  expect(await signal(page)).toBeUndefined();
  await page.keyboard.press('j');
  await expect(book(page)).toContainText('La Perla');
  await button(page, /^Accept & plot course/).click();
  const target = await signal(page);
  expect(target).toMatchObject({ name: 'La Perla', radiusM: 35 });
  expect((await labState(page)).ship.waypoint).toEqual(target!.pos);
  await lab(page, 'openChart', true);
  const chart = page.getByRole('dialog', { name: 'Nautical chart' });
  await expect(chart).toContainText('Rescue · 35 m');
  await expect(chart.locator('canvas')).toHaveAccessibleDescription(/La Perla in distress/);
  await page.keyboard.press('Escape');
  await sail(page, 'boat');
  await button(page, /^Watch boat/).click();
  await button(page, /^Throw line/).click();
  await lab(page, 'step', 3);
  const started = await log(page);
  expect(started.transferSec).toBeCloseTo(3, 3);
  await openLab(page, replay);
  expect((await log(page)).transferSec).toBeCloseTo(started.transferSec, 3);
  await expect(page.getByRole('progressbar', { name: 'Rescue progress' })).toBeVisible();
  await lab(page, 'step', 5.2);
  expect(await signal(page)).toBeUndefined();
  await expect(page.getByRole('group', { name: 'Active contract' })).toContainText('Three aboard');
  await button(page, /^(Mark|Replot to) Velastra/).click();
  await sail(page, 'velastra');
  await button(page, /^Dock at Velastra/).click();
  await expect(page.getByText('Contract paid')).toBeVisible();
  expect((await lab(page, 'wallet')).minor).toBe(35200);
  expect((await log(page)).last).toMatchObject({ kind: 'rescue', bonus: true, port: 'velastra' });
  await page.getByTestId('port-tavern').click();
  await button(page, /^View contracts/).click({ timeout: 90000 });
  await expect(book(page)).toContainText('52.00 silver');
  await book(page)
    .getByRole('button', { name: /^Fishing/ })
    .click();
  await button(page, /^Accept contract/).click();
  await boardShip(page);
  await openLab(page, replay);
  expect((await log(page)).active?.kind).toBe('catch');
  expect((await log(page)).completed.rescue).toBe(1);
  expect((await lab(page, 'wallet')).minor).toBe(35200);
});

test('one UTC rotation changes the notices and leaves the accepted rescue, course and fee intact', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const day = async (text: string) => {
    await page.clock.setFixedTime(new Date(text));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await lab(page, 'nextFrames', 2);
  };
  await page.clock.setFixedTime(new Date('2026-12-09T23:59:55Z'));
  await openLab(page, options);
  await button(page, /^Menu$/).click();
  await button(page, /^Contracts/).click();
  await expect(book(page)).toContainText('Cicala');
  await expect(book(page)).toContainText('daily premium');
  await button(page, /^Accept & plot course/).click();
  const plan = (await labState(page)).ship.route!;
  expect(plan.stops).toHaveLength(2);
  const target = await signal(page);
  expect(target!.pos).toEqual(plan.stops.at(-1));
  await day('2026-12-10T00:00:04Z');
  expect((await log(page)).featured).toBe('catch');
  expect((await log(page)).active?.premium).toBe(true);
  expect(await signal(page)).toEqual(target);
  expect((await labState(page)).ship.route?.stops).toEqual(plan.stops);
  await openLab(page, options);
  expect(await signal(page)).toEqual(target);
  await button(page, /^Menu$/).click();
  await button(page, /^Contracts/).click();
  await button(page, /^Release contract/).click();
  await button(page, /^Confirm release/).click();
  expect(await signal(page)).toBeUndefined();
  expect((await log(page)).site.name).toBe('Vento Verde');
  expect((await labState(page)).ship.route?.stops).toEqual(plan.stops);
  await day('2026-12-09T23:59:59Z');
  expect((await log(page)).site.name).toBe('Vento Verde');
  expect((await lab(page, 'wallet')).minor).toBe(30000);
});

test('fishing notice counts the actual haul and takes five baskets at Torre Grigia', async ({ page }) => {
  await openLab(page, { ...options, events: 'fixture' });
  await lab(page, 'setHelm', { sails: 'furled' });
  await lab(page, 'setPose', { x: 1500, z: -2500, headingDeg: 0 });
  await page.keyboard.press('j');
  await book(page)
    .getByRole('button', { name: /^Fishing/ })
    .click();
  await button(page, /^Accept contract/).click();
  await button(page, /^Cast nets/).click();
  await lab(page, 'step', 120);
  await page.getByTestId('hud-haul').click();
  const baskets = async () => (await lab(page, 'hold')).items.find((c) => c.commodityId === 'fresh-fish')!.units;
  const before = await baskets();
  expect(before).toBeGreaterThanOrEqual(12);
  await button(page, /^Mark Torre Grigia/).click();
  await sail(page, 'torre-grigia');
  await button(page, /^Dock at Torre Grigia/).click();
  expect(await baskets()).toBe(before - 5);
  expect((await lab(page, 'wallet')).minor).toBe(34400);
  expect((await log(page)).last).toMatchObject({ kind: 'catch', bonus: true, port: 'torre-grigia' });
});

test('the Banco fishing course leaves room to tack past the patrol as the wind turns', async ({ page }) => {
  // The straight chart line clears the circle. An empty coaster sailing it in
  // the cycling forecast used to enter a fight 108 seconds after casting off.
  await openLab(page, {
    events: '20800-258205328',
    paused: 1,
    t: 900,
    quality: 'low',
    hull: 'lateen-coaster',
    load: 0,
    x: 125,
    z: -52,
  });
  expect((await lab(page, 'dock', 'velastra')).ok).toBe(true);
  await page.keyboard.press('j');
  await book(page)
    .getByRole('button', { name: /^Fishing/ })
    .click();
  await button(page, /^Accept contract/).click();
  await button(page, /^Mark Banco dei Tonni/).click();
  expect((await lab(page, 'undock')).ok).toBe(true);
  const result = await page.evaluate(() => {
    const game = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const plans: string[] = [];
    for (let i = 0; i < 420; i++) {
      const pose = game.control.step(1);
      if (plans.at(-1) !== pose.sails) plans.push(pose.sails);
      if (pose.grounded || game.lastContact || game.trade!.patrol.battle || game.ship.route?.paused) break;
    }
    return {
      reason: game.ship.route?.pauseReason,
      contact: game.lastContact,
      pursued: !!game.trade!.patrol.battle,
      ground: game.trade!.fishing.ground?.name,
      plans,
    };
  });
  expect(result.pursued).toBe(false);
  expect(result.contact).toBeNull();
  expect(result.reason).toBe('Arrived');
  expect(result.ground).toBe('Banco dei Tonni');
  expect(result.plans).toContain('full');
  expect(result.plans.at(-1)).toBe('furled');
});

test('marking a warrant from the western Banco after acceptance rounds the headland', async ({ page }) => {
  await openLab(page, { ...options, events: '20813-97695908', windFrom: 0, load: 0.5 });
  const bank = (await lab(page, 'region')).places.find((p) => p.name === 'Banco dei Tonni')!;
  expect(bank.pos).toEqual({ x: -3453, z: 3572 });
  await lab(page, 'setPose', { ...bank.pos, headingDeg: 0 });
  await page.keyboard.press('j');
  await book(page)
    .getByRole('button', { name: /^Privateer/ })
    .click();
  await button(page, /^Accept contract/).click();
  await button(page, /^Mark pirate patrol/).click();
  const course = (await labState(page)).ship.route;
  expect(course?.stops.length).toBeGreaterThan(1);
  expect(course?.stops.at(-1)).toEqual({ x: 380, z: -1130 });
  await sail(page, 'patrol');
});

test('the replay query preserves fixed fishing grounds alongside a regional draw', async ({ page }) => {
  await openLab(page, { ...options, events: '0-0', fishing: 'fixture', diag: 1 });
  const replay = page.getByTestId('diag-events');
  await expect(replay).toHaveText('?events=0-0&fishing=fixture');
  const grounds = async () => (await lab(page, 'region')).places.filter((p) => p.kind === 'fishing-ground');
  const before = await grounds();
  expect(before).toHaveLength(2);
  await openLab(page, { ...options, ...Object.fromEntries(new URLSearchParams(await replay.innerText())) });
  expect(await grounds()).toEqual(before);
  expect((await labState(page)).trade!.regionalDay).toEqual({ utcDay: 0, seed: 0 });
});

test('the Kestrel warrant adds a separate payment only when the captain reaches Velastra', async ({ page }) => {
  // The fight is timed like journeys-pve: 6.22 kn observed sails like the 13 kn it was timed in.
  await openLab(page, { ...options, windKn: 6.22, events: 'fixture' });
  await page.keyboard.press('j');
  await book(page)
    .getByRole('button', { name: /^Privateer/ })
    .click();
  await button(page, /^Accept & plot course/).click();
  await lab(page, 'setHelm', { sails: 'reefed' });
  await lab(page, 'step', 42.8);
  await page.keyboard.press('6');
  await lab(page, 'step', 1.1);
  await page.keyboard.press('2');
  await lab(page, 'step', 1.1);
  await page.keyboard.press('1');
  await lab(page, 'step', 4.95);
  await page.keyboard.press('1');
  await lab(page, 'step', 4.6);
  await page.keyboard.press('6');
  expect((await log(page)).active).toMatchObject({ kind: 'warrant', proof: 'sunk' });
  expect((await lab(page, 'wallet')).minor).toBe(34500);
  await lab(page, 'step', 9);
  await button(page, /^(Mark|Replot to) Velastra/).click();
  await sail(page, 'velastra');
  await button(page, /^Dock at Velastra/).click();
  expect((await lab(page, 'wallet')).minor).toBe(37500);
  expect((await log(page)).last).toMatchObject({ kind: 'warrant', bonus: false, port: 'velastra' });
});
