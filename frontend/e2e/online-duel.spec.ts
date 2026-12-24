import { expect, test, type Browser, type Page } from '@playwright/test';
import type { DuelReceipt } from '../packages/net-sync/src/duel';
import { observeDuel, duelObservations } from './support/duelTrial';

const run = process.env.DUEL_RUN;
const mode = process.env.DUEL_CASE;
const formation = process.env.DUEL_FORMATION;
const delay = Number(process.env.DUEL_DELAY);
if (
  !run ||
  !/^[a-f0-9]{10}$/.test(run) ||
  ![0, 150, 400].includes(delay) ||
  process.env.LAB_URL !== 'http://ocean-lab:5174'
) {
  throw new Error('Use tools/duel/local.sh against the isolated fixture.');
}
test.use({ trace: 'off' });
const wait = { timeout: 90000 };

async function openHelm(browser: Browser, index: number) {
  const context = await browser.newContext(
    index
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
      : { viewport: { width: 1152, height: 720 } },
  );
  const page = await context.newPage();
  const errors: string[] = [];
  const orders: DuelReceipt[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', async (response) => {
    const path = new URL(response.url()).pathname;
    if (!path.includes('/api/v1/movement/')) return;
    // An unchanged tagged read answers 304.
    if (!response.ok() && response.status() !== 304) errors.push(path + ' ' + response.status());
    if (path.endsWith('/duel') && response.ok()) orders.push((await response.json()) as DuelReceipt);
  });
  const name = 'duel-' + run + '-' + index;
  const response = await page.request.post('/api/v1/auth/login', {
    data: { email: name + '@example.com', password: 'harbour-' + name + '-pass' },
  });
  expect(response.status()).toBe(200);
  await page.goto('/account/captains');
  const link = await page
    .getByRole('link', { name: /^Sail as / })
    .first()
    .getAttribute('href');
  expect(link).toBeTruthy();
  await page.addInitScript(observeDuel, delay);
  await page.goto(link + '&quality=low');
  await expect(page.getByTestId('hud-speed')).toBeVisible(wait);
  return { page, context, orders, errors };
}

async function fire(page: Page) {
  const button = page.getByTestId('duel-fire');
  await expect(button).toBeEnabled({ timeout: 18000 });
  const box = await button.boundingBox();
  if (!box) throw new Error('Guns are off screen.');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

// Each reload gets a fresh movement epoch. Both captains must retain the
// same spent ammunition, damage and duel before the other battery replies.
async function rejoin(a: Awaited<ReturnType<typeof openHelm>>, b: Awaited<ReturnType<typeof openHelm>>) {
  await fire(a.page);
  const participants = [
    { captain: a, marker: 'foe' },
    { captain: b, marker: 'own' },
  ];
  for (const { captain, marker } of participants) {
    await expect(captain.page.getByTestId('duel-' + marker)).toHaveText('86', wait);
  }
  const first = a.orders[1]!.duel;
  for (const { captain, marker } of participants) {
    const leaves: string[] = [];
    captain.page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/v1/movement/leave') leaves.push(request.url());
    });
    const join = captain.page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/v1/movement/join' && response.ok(),
    );
    await captain.page.reload({ waitUntil: 'domcontentloaded' });
    expect(await (await join).json()).toMatchObject({
      duel: {
        id: first.id,
        phase: 'fighting',
        fired: captain === a ? 3 : 0,
        reserve: captain === a ? 7 : 0,
        volleys: [{ seq: 1 }],
      },
    });
    await expect(captain.page.getByTestId('duel-' + marker)).toHaveText('86', wait);
    expect(leaves).toHaveLength(0);
  }
  await fire(b.page);
  for (const { captain } of participants) {
    await expect(captain.page.getByTestId('duel-own')).toHaveText('86', wait);
    await expect(captain.page.getByTestId('duel-foe')).toHaveText('86', wait);
    expect(captain.orders.map((o) => o.opened)).toEqual([0, 1]);
  }
  expect(b.orders[1]!.duel.id).toBe(first.id);
  expect(b.orders[1]!.duel.volleys.at(-1)?.seq).toBe(2);
}

// Seven 4/6/4 broadsides leave two hull points. The very first ball of
// the eighth wins. Its other two balls must not inflate the gunnery log.
async function decisiveVolley(a: Awaited<ReturnType<typeof openHelm>>, b: Awaited<ReturnType<typeof openHelm>>) {
  for (let turn = 1; turn <= 8; turn++) {
    await expect(a.page.getByTestId('duel-fire')).toContainText('×3', { timeout: 50000 });
    await fire(a.page);
    if (turn < 8) {
      const hull = String(100 - turn * 14);
      await expect(b.page.getByTestId('duel-own')).toHaveText(hull, wait);
      await expect(a.page.getByTestId('duel-foe')).toHaveText(hull, wait);
    }
  }
  for (const { page, orders } of [a, b]) {
    const won = page === a.page;
    await expect(page.getByTestId('duel-result')).toContainText(won ? 'Victory' : 'Defeat', wait);
    await expect(page.getByTestId('duel-fire')).toHaveCount(0);
    expect(orders.reduce((total, o) => total + o.opened, 0)).toBe(won ? 3 : 0);
    await page.getByRole('button', { name: 'Gunnery log' }).click();
    const log = page.getByRole('dialog', { name: 'Gunnery log' });
    await expect(log.getByRole('listitem')).toHaveCount(8);
    await expect(log.getByRole('listitem').last()).toContainText(won ? 'Hit · −4' : 'Hull hit · −4');
    await expect(log.getByRole('status')).toContainText('8 unrated');
    const last = log.getByRole('listitem').last();
    const fair = last.getByRole('button', { name: 'Fair', exact: true });
    await last.getByRole('button', { name: 'Unfair', exact: true }).click();
    await expect(log.getByRole('status')).toContainText('1 felt unfair');
    await fair.click();
    await expect(fair).toHaveAttribute('aria-pressed', 'true');
    await expect(log.getByRole('status')).toContainText('0 felt unfair');
    await fair.click();
    await expect(log.getByRole('status')).toContainText('8 unrated');
    await log.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Anchor', exact: true })).toBeVisible();
  }
}

test('a shipwright confirms one payment after a lost reply and offers an affordable partial repair', async ({
  browser,
}, testInfo) => {
  test.skip(mode !== 'repairs');
  for (const index of [0, 1]) {
    const { page, context, errors } = await openHelm(browser, index);
    try {
      const hull = page.getByTestId('hull-condition');
      await expect(hull).toHaveText('Hull 35', wait);
      await page.getByRole('button', { name: 'Dock at Venice' }).click();
      await page.getByTestId('port-shipyard').click(wait);
      const yard = page.getByRole('dialog', { name: 'shipyard' });
      const panel = yard.getByTestId('hull-repairs');
      await expect(panel).toBeVisible(wait);
      await expect(yard.getByTestId('shipyard-hull')).toHaveText('35 / 100');
      await expect(page.getByTestId('hud-purse')).toHaveText(index ? '42.40' : '76.00');
      await expect.poll(() => yard.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      const review = panel.getByRole('button', { name: /Review repair/ });
      if (index) {
        await expect(panel).toContainText('42 of 65');
        await expect(review).toContainText('42.00 silver');
      } else {
        await expect(review).toContainText('65.00 silver');
        await panel.getByRole('slider').press('Home');
        await panel.getByRole('button', { name: 'Repair one point more' }).click();
        await expect(review).toContainText('2.00 silver');
      }
      await page.screenshot({ path: testInfo.outputPath('survey-' + index + '.png') });
      // Holding Enter on the review step must never place a paid order.
      await review.focus();
      await page.keyboard.down('Enter');
      await expect(panel.getByRole('button', { name: /^Pay / })).toBeVisible();
      await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      await panel.getByRole('button', { name: 'Cancel' }).click();
      await review.click();
      const requests: string[] = [];
      await page.route('**/api/v1/markets/gn-3164603', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        requests.push(route.request().postData()!);
        const reply = await route.fetch();
        expect(reply.ok()).toBe(true);
        if (requests.length === 1) return route.fulfill({ status: 503, body: '' });
        await route.fulfill({ response: reply });
      });
      await panel.getByRole('button', { name: /^Pay / }).click();
      await yard.getByRole('button', { name: 'Retry order' }).click();
      await expect(yard.getByRole('status')).toContainText('Hull repaired');
      expect(requests).toHaveLength(2);
      expect(requests[1]).toBe(requests[0]);
      await expect(yard.getByTestId('shipyard-hull')).toHaveText(index ? '77 / 100' : '37 / 100');
      if (index) {
        await expect(page.getByTestId('hud-purse')).toHaveText('0.40');
        await expect(panel).toContainText('You need 0.60 silver more');
        await expect(review).toHaveCount(0);
      } else {
        await expect(page.getByTestId('hud-purse')).toHaveText('74.00');
        await review.click();
        await panel.getByRole('button', { name: 'Pay 63.00 silver' }).click();
        await expect(panel).toContainText('Hull sound');
        await expect(page.getByTestId('hud-purse')).toHaveText('11.00');
      }
      await yard.getByRole('button', { name: 'Back to town' }).click();
      await page.getByTestId('port-board').click();
      await expect(page.getByRole('button', { name: 'Undock' })).toBeVisible(wait);
      if (index) await expect(hull).toHaveText('Hull 77');
      else await expect(hull).toHaveCount(0);
      const joined = page.waitForResponse((r) => r.url().endsWith('/movement/join') && r.ok(), wait);
      await page.reload({ waitUntil: 'domcontentloaded' });
      expect(await (await joined).json()).toMatchObject({
        condition: { hull: index ? 77 : 100, revision: index ? 2 : 3 },
      });
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test('a refused toll starts a live patrol while the paying captain stays clear', async ({ browser }, testInfo) => {
  test.skip(mode !== 'patrol');
  const a = await openHelm(browser, 1);
  try {
    const { page } = a;
    const refuse = page.getByRole('button', { name: 'Refuse toll' });
    await expect(refuse).toBeVisible(wait);
    const response = page.waitForResponse((r) => r.url().endsWith('/movement/factions/toll') && r.ok());
    await refuse.click();
    const { duel } = (await (await response).json()) as DuelReceipt;
    expect(duel.opponentId).toBe(-136459);
    expect(duel.npc?.startHull).toBe(100);
    const helm = page.getByTestId('duel-helm');
    await expect(helm).toHaveAttribute('data-opponent', 'pirate');
    await expect(page.getByTestId('patrol-escape')).toContainText(/^(Sail|Row) clear · \d+ m · \d{3}°/);
    await expect(page.getByTestId('duel-fire')).toBeDisabled();
    await expect(helm).toHaveAttribute('data-phase', 'fighting', { timeout: 24000 });
    await expect(page.getByTestId('duel-own')).not.toHaveText('100', { timeout: 50000 });
    // Its label remains in the DOM while off camera. Check the visible
    // masthead as well as avoiding a duplicate of the scheduled patrol.
    const pirate = page.getByTestId('npc-ship-136459');
    await expect(pirate).toHaveCount(1);
    await expect(pirate).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: testInfo.outputPath('patrol-phone.png') });
    expect(a.errors).toEqual([]);
  } finally {
    await a.context.close();
  }
  const b = await openHelm(browser, 0);
  try {
    const { page } = b;
    const pay = page.getByRole('button', { name: 'Pay toll' });
    await expect(pay).toBeVisible(wait);
    await pay.click();
    await expect(page.getByRole('region', { name: 'Voyage log' })).toContainText('safe passage');
    await expect(page.getByTestId('duel-helm')).toHaveCount(0);
    expect(b.errors).toEqual([]);
  } finally {
    await b.context.close();
  }
});

test('two captains consent before ammunition or hull changes', async ({ browser }, testInfo) => {
  test.skip(mode === 'patrol' || mode === 'repairs');
  const [a, b] = await Promise.all([openHelm(browser, 0), openHelm(browser, 1)]);
  const crew = [a, b];
  try {
    await a.page.getByRole('button', { name: /^Nearby ships/ }).click();
    await a.page
      .getByRole('navigation', { name: 'Ships in sight' })
      .getByRole('button', { name: /Sandro Conti/ })
      .click(wait);
    await a.page.getByTestId('duel-invite').click();
    await expect(b.page.getByTestId('duel-offer')).toContainText('Lucia Bardi', wait);
    for (const c of crew) {
      await expect(c.page.getByTestId('duel-fire')).toHaveCount(0);
      await expect(c.page.getByRole('button', { name: 'Steer port' })).toBeEnabled();
      await expect(c.page.getByRole('button', { name: 'Anchor', exact: true })).toBeEnabled();
    }
    if (mode === 'decline') {
      await expect(b.page.getByRole('button', { name: 'Minimize command panel' })).toBeVisible();
      await b.page.getByRole('button', { name: 'Decline', exact: true }).tap();
      for (const c of crew) {
        await expect(c.page.getByTestId('duel-result')).toContainText('declined', wait);
        expect(c.orders.map((o) => o.opened)).toEqual([0]);
        await c.page.getByRole('button', { name: 'Dismiss', exact: true }).click();
        await expect(c.page.getByTestId('duel-helm')).toHaveCount(0);
      }
      expect(crew.flatMap((c) => c.errors)).toEqual([]);
      return;
    }

    await b.page.getByTestId('duel-accept').tap();
    await Promise.all(
      crew.map(async ({ page }) => {
        await expect(page.getByTestId('duel-orders')).toBeVisible(wait);
        await expect(page.getByRole('button', { name: 'Heave to', exact: true })).toBeVisible();
        if (mode === 'escape' || formation === 'underway')
          await page.getByRole('button', { name: 'Oars', exact: true }).click();
      }),
    );
    if (mode === 'victory' || mode === 'rejoin') {
      if (mode === 'victory') await decisiveVolley(a, b);
      else await rejoin(a, b);
      expect(crew.flatMap((c) => c.errors)).toEqual([]);
      return;
    }
    if (mode === 'escape') {
      for (const c of crew) {
        await expect(c.page.getByTestId('duel-result')).toContainText(/sailed clear/, { timeout: 150000 });
        expect(c.orders.map((o) => o.opened)).toEqual([0]);
        await expect(c.page.getByRole('button', { name: 'Oars', exact: true })).toHaveAttribute('aria-pressed', 'true');
      }
      expect(crew.flatMap((c) => c.errors)).toEqual([]);
      return;
    }
    await Promise.all(crew.map((c) => expect(c.page.getByTestId('duel-fire')).toBeEnabled({ timeout: 22000 })));
    if (formation === 'wide') await expect(a.page.getByTestId('duel-fire')).toContainText('Risk shot');
    if (mode === 'staggered') {
      await fire(a.page);
      // This captain must receive the incoming volley on sync before
      // a reply to their own shot can carry the other captain's result.
      await expect
        .poll(async () => (await b.page.evaluate(duelObservations)).frames.some((f) => f.incoming && f.landed), wait)
        .toBe(true);
      await fire(b.page);
    } else await Promise.all(crew.map((c) => fire(c.page)));
    await Promise.all(
      crew.map(async (c) => {
        await expect
          .poll(async () => (await c.page.evaluate(duelObservations)).frames.filter((f) => f.landed).length, {
            timeout: 16000,
          })
          .toBe(2);
        await expect(c.page.getByTestId('duel-fire')).toBeDisabled();
        expect(c.orders.map((o) => o.opened)).toEqual([0, 1]);
        expect(c.orders[1]?.duel).toMatchObject({ fired: 3, pairs: 3, reserve: 7 });
      }),
    );
    const observations = await Promise.all(crew.map((c) => c.page.evaluate(duelObservations)));
    const rows = observations.map((o, index) => {
      const click = o.clicks[0]!;
      const incoming = observations[1 - index]!.frames.filter((f) => f.incoming);
      const own = o.frames.filter((f) => !f.incoming);
      const volley = crew[index]!.orders[1]!.duel.volleys.at(-1)!;
      const damage = volley.rounds.reduce((sum, r) => sum + r.damage, 0);
      expect(own[0]?.seq).toBe(volley.seq);
      expect(incoming[0]?.seq).toBe(volley.seq);
      expect(o.clicks).toHaveLength(1);
      expect(o.hidden).toBe(0);
      expect(click.onTarget).toBe(damage > 0);
      expect(own.find((f) => f.landed)?.label).toBe(damage ? 'Hit · −' + damage : 'Your shots missed');
      expect(incoming.find((f) => f.landed)?.label).toBe(damage ? 'Hull hit · −' + damage : 'Enemy missed');
      return {
        delay,
        formation,
        index,
        onTarget: click.onTarget,
        damage,
        shooterMs: Math.round(own[0]!.t - click.t),
        defenderMs: Math.round(incoming[0]!.t - click.t),
        shooterResultMs: Math.round(own.find((f) => f.landed)!.t - click.t),
        defenderResultMs: Math.round(incoming.find((f) => f.landed)!.t - click.t),
      };
    });
    console.log('Duel trial', JSON.stringify(rows));
    await testInfo.attach('captains', { body: JSON.stringify(rows), contentType: 'application/json' });
    expect(rows.map((r) => r.damage)).toEqual(formation === 'wide' ? [0, 14] : [14, 14]);
    for (const [i, c] of crew.entries()) {
      await expect(c.page.getByTestId('duel-own')).toHaveText(String(100 - rows[1 - i]!.damage));
      await expect(c.page.getByTestId('duel-foe')).toHaveText(String(100 - rows[i]!.damage));
    }
  } catch (error) {
    for (const [i, c] of crew.entries())
      await c.page.screenshot({ path: testInfo.outputPath('captain-' + i + '.png') }).catch(() => undefined);
    throw error;
  } finally {
    await Promise.all(crew.map((c) => c.context.close()));
  }
  expect(crew.flatMap((c) => c.errors)).toEqual([]);
});
