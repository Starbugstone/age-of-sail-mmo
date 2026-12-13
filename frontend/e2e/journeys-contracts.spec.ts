import type { ContractKind } from '@aos/trade-lab';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, lab, labState, openLab, test, type LabHook, type LabParams } from './support/lab';
import { boardShip } from './support/port';

const options = { paused: 1, quality: 'low', hour: 12, season: 'summer', sea: 'breeze', windFrom: 244, windKn: 13 };
const book = (page: Page) => page.getByRole('dialog', { name: 'Ship’s contracts' });
const claim = (page: Page) => book(page).getByRole('button', { name: /^Claim reward/ });
const button = (page: Page, name: RegExp) => page.getByRole('button', { name });
const log = async (page: Page) => (await labState(page)).trade!.contracts;
const signal = async (page: Page) => (await lab(page, 'region')).places.find((p) => p.kind === 'distress');
const velastra = { x: 125, z: -52, headingDeg: 90 };

async function viewNotices(page: Page) {
  await page.getByTestId('port-tavern').click();
  await button(page, /^View contracts$/).click({ timeout: 90000 });
  await expect(book(page)).toBeVisible();
  expect((await log(page)).canBrowse).toBe(true);
}

async function expectUnpaid(page: Page, kind: ContractKind, atTavern = false) {
  // Sinking the Kestrel already paid the battle bounty and restored reputation.
  const trade = (await labState(page)).trade!;
  expect(trade.wallet.minor).toBe(kind === 'warrant' ? 34500 : 30000);
  expect(trade.captain.reputation).toBe(kind === 'warrant' ? 15 : 0);
  expect(trade.contracts).toMatchObject({
    active: { kind },
    ready: true,
    canBrowse: atTavern,
    canClaim: atTavern,
    canAccept: false,
    completed: { rescue: 0, catch: 0, warrant: 0 },
    last: null,
  });
  await expect(page.getByText('Contract paid')).toHaveCount(0);
  return trade;
}

async function claimReward(page: Page, kind: ContractKind, silver: number, reputation: number) {
  const quay = await expectUnpaid(page, kind);
  await viewNotices(page);
  const tavern = await expectUnpaid(page, kind, true);
  expect(tavern.contracts.active).toEqual(quay.contracts.active);
  expect(tavern.hold.items).toEqual(quay.hold.items);
  const amount = silver.toFixed(2) + ' silver';
  await expect(claim(page)).toContainText(amount);
  await claim(page).click();
  await expect(book(page)).toHaveCount(0);
  await expect(page.getByText('Contract paid')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Contract paid' })).toContainText(amount);
  const paid = (await labState(page)).trade!;
  expect(paid.captain.reputation).toBe(quay.captain.reputation + reputation);
  expect(paid.wallet.minor).toBe(quay.wallet.minor + silver * 100);
  expect(paid.contracts).toMatchObject({
    active: null,
    canClaim: false,
    canAccept: true,
    completed: { ...quay.contracts.completed, [kind]: 1 },
    last: { kind, reputation, id: tavern.contracts.nextId },
  });
  await viewNotices(page);
  await expect(claim(page)).toHaveCount(0);
  const reopened = (await labState(page)).trade!;
  expect(reopened.contracts.last).toEqual(paid.contracts.last);
  expect(reopened.contracts.completed).toEqual(paid.contracts.completed);
  expect(reopened.captain.reputation).toBe(paid.captain.reputation);
  expect(reopened.wallet.minor).toBe(paid.wallet.minor);
  expect(reopened.hold.items).toEqual(paid.hold.items);
}

// Reuse only the unsigned checkpoint from a real walk. Each voyage opens its own day's notices.
let copperGull: Awaited<ReturnType<BrowserContext['storageState']>> | undefined;
async function startAtTavern(page: Page, params: LabParams) {
  if (copperGull) await page.context().setStorageState(copperGull);
  await openLab(page, params);
  if (!copperGull) {
    await lab(page, 'setPose', velastra);
    await button(page, /^Dock at Velastra/).click();
  }
  await viewNotices(page);
  copperGull ??= await page.context().storageState();
}

async function signAndBoard(page: Page, role: RegExp) {
  await book(page).getByRole('button', { name: role }).click();
  await button(page, /^Accept contract/).click();
  await boardShip(page);
}

async function expectNoContracts(page: Page) {
  await expect(button(page, /^Contracts/)).toHaveCount(0);
  await page.keyboard.press('j');
  await expect(book(page)).toHaveCount(0);
  expect((await labState(page)).ui.contractsOpen).toBe(false);
  expect(await log(page)).toMatchObject({
    active: null,
    canBrowse: false,
    canAccept: false,
    canClaim: false,
    featured: null,
    site: null,
  });
}

async function sail(page: Page, goal: 'boat' | 'velastra' | 'torre-grigia' | 'patrol') {
  const ended = await page.evaluate((goal) => {
    const game = (window as unknown as { __aosLab: LabHook }).__aosLab;
    for (let i = 0; i < 580; i++) {
      const pose = game.control.step(1),
        trade = game.trade!;
      if (pose.grounded) return 'grounded';
      if (trade.patrol.battle) return 'patrol';
      if (goal === 'boat' && (trade.contracts.distanceM ?? Infinity) <= 35 && !trade.contracts.lineRefusal) return goal;
      if (trade.dock?.settlementId === goal && !trade.dockRefusal) return goal;
    }
    return game.ui.waypointNotice || game.ship.route?.pauseReason || 'timeout';
  }, goal);
  expect(ended).toBe(goal);
}

test('only the tavern offers work, even after docking and walking around Torre Grigia', async ({ page }) => {
  await openLab(page, { ...options, events: '20813-97695908' });
  await expectNoContracts(page);
  await lab(page, 'setPose', { x: 2028, z: -1395, headingDeg: 180 });
  expect((await lab(page, 'dock', 'torre-grigia')).ok).toBe(true);
  await expectNoContracts(page);
  await button(page, /^Go ashore$/).click();
  await expect(page.getByTestId('port-board')).toHaveAttribute('aria-current', 'location');
  await expectNoContracts(page);
  await viewNotices(page);
  await expect(book(page)).toContainText('The Salt Bell');
  await expect(book(page).getByRole('navigation', { name: 'Available contracts' }).getByRole('button')).toHaveCount(3);
  await button(page, /^Close contracts$/).click();
  await page.getByTestId('port-chapel').click();
  await expect(page.getByTestId('port-chapel')).toHaveAttribute('aria-current', 'location', { timeout: 90000 });
  await expect.poll(async () => (await log(page)).canBrowse).toBe(false);
  await expectNoContracts(page);
  await viewNotices(page);
  await signAndBoard(page, /^Fishing/);
  expect(await log(page)).toMatchObject({ active: { kind: 'catch' }, canBrowse: false, featured: null, site: null });
  await page.keyboard.press('j');
  await expect(book(page)).toContainText('Supper at the Salt Bell');
  await expect(book(page).getByRole('navigation')).toHaveCount(0);
  await expect(button(page, /^Release contract/)).toBeVisible();
});

test('one active contract follows the captain to the other tavern until explicitly released', async ({ page }) => {
  const replay = { ...options, events: 'fixture' };
  await page.setViewportSize({ width: 390, height: 844 });
  await startAtTavern(page, replay);
  await expect(book(page)).toContainText('one contract at a time');
  await signAndBoard(page, /^Fishing/);
  const { active, nextId } = await log(page);
  expect(active?.kind).toBe('catch');
  expect((await lab(page, 'undock')).ok).toBe(true);
  await lab(page, 'setPose', { x: 2028, z: -1395, headingDeg: 180 });
  await button(page, /^Dock at Torre Grigia/).click();
  await viewNotices(page);
  await openLab(page, replay);
  await viewNotices(page);
  await expect(book(page)).toContainText('The Salt Bell');
  await expect(book(page).getByRole('button', { name: /^Fishing Active/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(claim(page)).toHaveCount(0);
  expect(await log(page)).toMatchObject({ ready: false, canClaim: false });
  for (const other of [/^Rescue/, /^Privateer/]) {
    await book(page).getByRole('button', { name: other }).click();
    await expect(book(page)).toContainText('Finish or release “Supper at the Salt Bell”');
    await expect(book(page).getByRole('button', { name: /^Accept/ })).toHaveCount(0);
    expect(await log(page)).toMatchObject({ active, nextId, canBrowse: true, canAccept: false });
  }
  await button(page, /^View active contract$/).click();
  await button(page, /^Release contract/).click();
  await button(page, /^Keep job$/).click();
  expect((await log(page)).active).toEqual(active);
  await button(page, /^Release contract/).click();
  await button(page, /^Confirm release/).click();
  await expect(book(page)).toHaveCount(0);
  await viewNotices(page);
  await book(page)
    .getByRole('button', { name: /^Rescue/ })
    .click();
  await button(page, /^Accept contract/).click();
  expect(await log(page)).toMatchObject({ active: { kind: 'rescue' }, nextId: nextId + 2, canAccept: false });
});

test('rescue at sea, reload during recovery, pay exactly once and take a new notice in the tavern', async ({
  page,
}) => {
  const replay = { ...options, events: 'fixture' };
  await startAtTavern(page, replay);
  expect(await signal(page)).toBeUndefined();
  await expect(book(page)).toContainText('The Copper Gull');
  await expect(book(page)).toContainText('La Perla');
  await signAndBoard(page, /^Rescue/);
  await lab(page, 'resetShip');
  await button(page, /^Mark La Perla/).click();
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
  await claimReward(page, 'rescue', 52, 6);
  expect((await lab(page, 'wallet')).minor).toBe(35200);
  expect((await log(page)).last).toMatchObject({ kind: 'rescue', bonus: true, port: 'velastra' });
  await expect(book(page)).toContainText('52.00 silver');
  await signAndBoard(page, /^Fishing/);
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
  await startAtTavern(page, options);
  expect((await log(page)).featured).toBe('rescue');
  await expect(book(page)).toContainText('Cicala');
  await expect(book(page)).toContainText('daily premium');
  await button(page, /^Accept & plot course/).click();
  await boardShip(page);
  const target = await signal(page);
  expect((await labState(page)).ship.route?.stops.at(-1)).toEqual(target!.pos);
  // Replot from the original offshore start to exercise the two-leg detour around the patrol.
  await lab(page, 'resetShip');
  await button(page, /^Mark Cicala/).click();
  const plan = (await labState(page)).ship.route!;
  expect(plan.stops).toHaveLength(2);
  expect(target!.pos).toEqual(plan.stops.at(-1));
  const signedDay = (await labState(page)).trade!.regionalDay!.utcDay;
  await day('2026-12-10T00:00:04Z');
  expect((await labState(page)).trade!.regionalDay?.utcDay).toBe(signedDay + 1);
  expect(await log(page)).toMatchObject({
    canBrowse: false,
    featured: null,
    active: { kind: 'rescue', premium: true },
    site: { name: 'Cicala', pos: target!.pos },
  });
  expect(await signal(page)).toEqual(target);
  expect((await labState(page)).ship.route?.stops).toEqual(plan.stops);
  await page.keyboard.press('j');
  await expect(book(page)).toContainText('Cicala');
  await expect(book(page)).toContainText('daily premium');
  await expect(book(page).getByRole('navigation')).toHaveCount(0);
  await expect(book(page).getByRole('button', { name: /^(Fishing|Privateer|Accept)/ })).toHaveCount(0);
  await button(page, /^Return to helm$/).click();
  await openLab(page, options);
  expect(await signal(page)).toEqual(target);
  await button(page, /^Menu$/).click();
  await button(page, /^Contracts/).click();
  await expect(book(page)).toContainText('Cicala');
  await expect(book(page).getByRole('navigation')).toHaveCount(0);
  await button(page, /^Release contract/).click();
  await button(page, /^Confirm release/).click();
  await expect(book(page)).toHaveCount(0);
  expect(await signal(page)).toBeUndefined();
  await expectNoContracts(page);
  await button(page, /^Menu$/).click();
  await expect(button(page, /^Contracts/)).toHaveCount(0);
  await button(page, /^Close$/).click();
  expect((await labState(page)).ship.route?.stops).toEqual(plan.stops);
  await lab(page, 'setPose', velastra);
  await button(page, /^Dock at Velastra/).click();
  await viewNotices(page);
  expect(await log(page)).toMatchObject({ featured: 'catch', site: { name: 'Vento Verde' } });
  await expect(book(page)).toContainText('Vento Verde');
  await day('2026-12-09T23:59:59Z');
  expect(await log(page)).toMatchObject({ featured: 'catch', site: { name: 'Vento Verde' } });
  expect((await lab(page, 'wallet')).minor).toBe(30000);
});

test('fishing notice counts the actual haul and takes five baskets at Torre Grigia', async ({ page }) => {
  const replay = { ...options, events: 'fixture' };
  await startAtTavern(page, replay);
  await signAndBoard(page, /^Fishing/);
  expect((await lab(page, 'undock')).ok).toBe(true);
  await lab(page, 'setHelm', { sails: 'furled' });
  await lab(page, 'setPose', { x: 1500, z: -2500, headingDeg: 0 });
  expect(await log(page)).toMatchObject({ active: { kind: 'catch' }, canBrowse: false, featured: null, site: null });
  await button(page, /^Cast nets/).click();
  await lab(page, 'step', 120);
  await page.getByTestId('hud-haul').click();
  const baskets = async () => (await lab(page, 'hold')).items.find((c) => c.commodityId === 'fresh-fish')!.units;
  const before = await baskets();
  expect(before).toBeGreaterThanOrEqual(12);
  await button(page, /^Mark Torre Grigia/).click();
  await sail(page, 'torre-grigia');
  await button(page, /^Dock at Torre Grigia/).click();
  const quay = await expectUnpaid(page, 'catch');
  expect(await baskets()).toBe(before);
  await page.setViewportSize({ width: 390, height: 844 });
  await openLab(page, replay);
  expect((await log(page)).active).toEqual(quay.contracts.active);
  expect(await baskets()).toBe(before);
  await claimReward(page, 'catch', 44, 3);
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
  await button(page, /^Go ashore$/).click();
  await viewNotices(page);
  await signAndBoard(page, /^Fishing/);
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
  await startAtTavern(page, { ...options, events: '20813-97695908', windFrom: 0, load: 0.5 });
  await signAndBoard(page, /^Privateer/);
  expect((await lab(page, 'undock')).ok).toBe(true);
  const bank = (await lab(page, 'region')).places.find((p) => p.name === 'Banco dei Tonni')!;
  expect(bank.pos).toEqual({ x: -3453, z: 3572 });
  await lab(page, 'setHelm', { sails: 'reefed' });
  await lab(page, 'setPose', { ...bank.pos, headingDeg: 0 });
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

test('the Kestrel warrant pays separately when claimed at the Copper Gull in Velastra', async ({ page }) => {
  await startAtTavern(page, { ...options, events: 'fixture' });
  await signAndBoard(page, /^Privateer/);
  // The timed intercept starts from the same spawn, heading and sail fill as the pursuit journey.
  await lab(page, 'resetShip');
  await button(page, /^Mark pirate patrol/).click();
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
  await claimReward(page, 'warrant', 30, 5);
  expect((await lab(page, 'wallet')).minor).toBe(37500);
  expect((await log(page)).last).toMatchObject({ kind: 'warrant', bonus: false, port: 'velastra' });
});
