import { setTimeout as delay } from 'node:timers/promises';
import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import type { KrakenBattle, KrakenReceipt, KrakenReport } from '../packages/net-sync/src/kraken';
import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';

// Only tools/kraken/local.sh prepares the local users and schedule for these tests.
const run = process.env.KRAKEN_RUN;
const size = Number(process.env.KRAKEN_SIZE);
const mode = process.env.KRAKEN_CASE;
const captures = 'lab-captures/kraken-online/';
// A trace with a DOM snapshot on every steering observation can dominate the
// event loop over a multi-minute fight. Retain the actual failing helms instead.
test.use({ trace: 'off' });
if (!run || !/^[a-f0-9]{10}$/.test(run) || process.env.LAB_URL !== 'http://ocean-lab:5174') {
  throw new Error('Use tools/kraken/local.sh journey, escape or phone.');
}

const wait = { timeout: 180_000 };
async function login(api: APIRequestContext, index: number) {
  const name = 'brig-' + run + '-' + index;
  const response = await api.post('/api/v1/auth/login', {
    data: { email: name + '@example.com', password: 'harbour-' + name + '-pass' },
  });
  expect(response.status()).toBe(200);
}

async function captain(browser: Browser, index: number, mobile = false) {
  const context = await browser.newContext(
    mobile
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
      : { viewport: { width: 1152, height: 720 } },
  );
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('409 (Conflict)')) errors.push(m.text());
  });
  const syncs: KrakenBattle[] = [];
  const orders: KrakenReceipt[] = [];
  page.on('response', async (response) => {
    const path = new URL(response.url()).pathname;
    if (!response.ok() || !path.startsWith('/api/v1/movement/')) return;
    if (path.endsWith('/sync')) {
      // A poll carries only the parts that changed (docs/movement-sync.md#small-answers).
      const result = (await response.json().catch(() => undefined)) as
        { parts?: Record<string, [string, unknown]> } | undefined;
      const part = Object.values(result?.parts ?? {}).find(([name]) => name === 'kraken');
      const battle = (part?.[1] as KrakenReport | undefined)?.battle;
      if (battle) syncs.push(battle);
    } else if (path.endsWith('/kraken')) {
      const receipt = (await response.json().catch(() => undefined)) as KrakenReceipt | undefined;
      if (receipt) orders.push(receipt);
    }
  });
  await login(page.request, index);
  await page.goto('/account/captains');
  const link = await page
    .getByRole('link', { name: /^Sail as / })
    .first()
    .getAttribute('href');
  expect(link).toBeTruthy();
  const open = async () => {
    await page.goto(link + '&quality=low');
    await expect(page.getByTestId('hud-speed')).toBeVisible(wait);
  };
  return { page, context, open, errors, syncs, orders };
}

type Captain = Awaited<ReturnType<typeof captain>>;
const latest = (crew: Captain) => crew.syncs.at(-1);
async function visibleModel(page: Page) {
  return page.evaluate(
    () =>
      (window as unknown as { __maestrale?: { inspect(): SailingInspection } }).__maestrale?.inspect().kraken
        ?.visible ?? false,
  );
}
async function shoot(crew: Captain) {
  const trigger = crew.page.getByTestId('kraken-fire');
  const previous = crew.orders.length;
  await expect(trigger).toBeEnabled({ timeout: 23_000 });
  await trigger.click();
  await expect.poll(() => crew.orders.length, { timeout: 10_000 }).toBe(previous + 1);
  expect(crew.orders.at(-1)?.salvo.length).toBeGreaterThan(0);
}

/** Use only the on-screen course, the steering keys and the visible order buttons. */
async function fight(crew: Captain) {
  const { page } = crew;
  let held = '';
  async function helm(next: string) {
    if (next === held) return;
    if (held) await page.keyboard.up(held);
    held = next;
    if (held) await page.keyboard.down(held);
  }
  try {
    const over = page
      .getByTestId('kraken-result')
      .or(page.getByTestId('log-moment').filter({ hasText: 'The Kraken is beaten' }));
    while (!(await over.isVisible())) {
      const helmState = await page.evaluate(() => {
        const node = (id: string) => document.querySelector<HTMLElement>('[data-testid="' + id + '"]');
        const ready = (action: string) => (node('kraken-' + action) as HTMLButtonElement | null)?.disabled === false;
        return {
          course: Number.parseFloat(node('kraken-aim')?.dataset.heading ?? ''),
          heading: Number.parseFloat(document.querySelector('#sailing-helm strong')?.textContent ?? ''),
          warning: node('kraken-warning')?.textContent ?? '',
          fire: ready('fire'),
          brace: ready('brace'),
          patch: ready('repair'),
        };
      });
      const diff = ((helmState.course - helmState.heading + 540) % 360) - 180;
      await helm(!helmState.fire && Math.abs(diff) > 5 ? (diff > 0 ? 'd' : 'a') : '');
      const action =
        helmState.brace && helmState.warning.includes('Brace now')
          ? 'brace'
          : helmState.fire
            ? 'fire'
            : helmState.patch && (latest(crew)?.hull ?? 100) <= 68 && !helmState.warning.includes(' in ')
              ? 'repair'
              : '';
      if (action) {
        // Two software GL scenes can spend seconds between frames. Aim at a
        // visible, unobstructed button without waiting two more animation frames.
        const point = await page.evaluate((name) => {
          const button = document.querySelector<HTMLButtonElement>('[data-testid="kraken-' + name + '"]');
          if (!button || button.disabled) return;
          const rect = button.getBoundingClientRect();
          const x = rect.x + rect.width / 2,
            y = rect.y + rect.height / 2;
          if (!button.contains(document.elementFromPoint(x, y))) throw new Error('Obscured order ' + name);
          return { x, y };
        }, action);
        if (point) await page.mouse.click(point.x, point.y);
      }
      await delay(250);
    }
  } finally {
    await helm('');
  }
}

test('two signed-in helms follow a chart warning, fire on one Kraken, reload and settle once', async ({ browser }) => {
  test.skip(mode !== 'journey');
  const [a, b] = await Promise.all([captain(browser, 0), captain(browser, 1, true)]);
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  let waiting = false;
  await b.page.route('**/kraken/kraken.glb*', async (route) => {
    waiting = true;
    await blocked;
    await route.continue().catch(() => undefined);
  });
  try {
    await Promise.all([a.open(), b.open()]);
    await b.page.getByRole('button', { name: 'Minimize command panel' }).click();
    await expect(b.page.getByTestId('hud-speed')).toBeHidden();
    await a.page.keyboard.press('m');
    const chart = a.page.getByRole('region', { name: 'Mediterranean atlas' });
    // Until he moves into the Ionian Sea he hunts off Crete, beyond the edge of the chart. The sign finds him.
    const mark = chart.locator('.hunt-mark').and(chart.getByRole('button', { name: /Cretan Sea/ }));
    await chart.locator('.hunt-link').click(wait);
    await expect(mark).toBeVisible(wait);
    await expect(a.page.locator('.mp-badge[data-tone="live"]')).toBeHidden();
    await mark.click();
    await expect(chart).toContainText('Hunting here until');
    await a.page.screenshot({ path: captures + 'announcement.png' });
    await expect(a.page.getByTestId('kraken-ships')).toHaveText('2 ships', wait);
    await expect(b.page.getByTestId('kraken-ships')).toHaveText('2 ships', wait);
    await expect(b.page.getByTestId('hud-speed')).toBeVisible();
    await expect.poll(() => latest(a)?.id).toBeDefined();
    await expect.poll(() => latest(b)?.id).toBeDefined();
    expect(latest(a)?.id).toBe(latest(b)?.id);
    expect(latest(a)?.pairs).toBe(4);
    expect(latest(b)?.pairs).toBe(4);
    await expect(a.page.getByTestId('kraken-cost')).toContainText('10 rounds');
    const spill = await a.page.locator('#sailing-helm').evaluate((helm) => {
      const edge = helm.getBoundingClientRect().right;
      return [...helm.querySelectorAll('.orders button')].filter((b) => b.getBoundingClientRect().right > edge).length;
    });
    expect(spill).toBe(0);
    await Promise.all([shoot(a), shoot(b)]);
    expect(waiting).toBe(true);
    await expect(b.page.getByTestId('kraken-warning')).toContainText('Arm strike in', { timeout: 15_000 });
    await expect(b.page.getByRole('button', { name: 'Steer port' })).toBeVisible();
    expect(await visibleModel(b.page)).toBe(false);
    await expect.poll(() => visibleModel(a.page), { timeout: 30_000 }).toBe(true);
    await a.page.screenshot({ path: captures + 'shared-hunt.png' });
    // Reload the captain whose network cache is enabled. Keep the second model
    // on a slow connection until the first renderer has restarted.
    const before = latest(a)!;
    await a.page.reload({ waitUntil: 'domcontentloaded' });
    const previous = a.syncs.length;
    await expect.poll(() => a.syncs.length, wait).toBeGreaterThan(previous);
    expect(latest(a)).toMatchObject({ id: before.id, status: 'fighting', pairs: 3 });
    await expect(a.page.getByTestId('kraken-ships')).toHaveText('2 ships', wait);
    release();
    await b.page.unroute('**/kraken/kraken.glb*');
    await Promise.all([fight(a), fight(b)]);
    for (const crew of [a, b]) {
      await expect(crew.page.getByTestId('log-moment')).toContainText('+75 silver', wait);
      await expect.poll(() => latest(crew)?.result, { timeout: 15_000 }).toBe('victory');
      const balance = async () =>
        ((await (await crew.page.request.get('/api/v1/captain/inventory')).json()) as { purse: number }).purse;
      expect(await balance()).toBe(11740);
      await crew.page.screenshot({ path: captures + 'victory-' + (crew === a ? 'first' : 'second') + '.png' });
      expect(await balance()).toBe(11740);
      await crew.page.getByTestId('log-moment').getByRole('button', { name: 'Well done' }).click();
      expect(crew.errors).toEqual([]);
    }
    expect(latest(a)?.resolvedMs).toBe(latest(b)?.resolvedMs);
    await a.page.keyboard.press('m');
    await expect(chart).toBeVisible();
    await expect(chart.locator('.hunt-mark')).toHaveCount(0);
  } catch (failure) {
    release();
    await Promise.all(
      [a, b].map(({ page }, i) =>
        page.screenshot({ path: captures + 'journey-failure-' + i + '.png' }).catch(() => undefined),
      ),
    );
    throw failure;
  } finally {
    release();
    await Promise.all([a.context.close(), b.context.close()]);
  }
});

/** One actual touch browser alongside independent real API sessions, never a mocked roster. */
test('touch helm keeps every order and the physical escape controls reachable', async ({ browser, playwright }) => {
  test.skip(mode !== 'phone' && mode !== 'escape');
  const owner = await captain(browser, 0, true);
  const { page } = owner;
  const peers: APIRequestContext[] = [];
  let running = true;
  let heartbeat: Promise<void> | undefined;
  const errors: string[] = [];
  try {
    await owner.open();
    await expect(page.getByTestId('kraken-status')).toBeVisible(wait);
    // The browser can paint the report before Playwright has decoded its body.
    await expect.poll(() => latest(owner)?.id, { timeout: 15_000 }).toBeDefined();
    const id = latest(owner)?.id;
    const fleet = await Promise.all(
      Array.from({ length: size - 1 }, async (_, i) => {
        const api = await playwright.request.newContext({ baseURL: 'http://ocean-lab:5174' });
        peers.push(api);
        await login(api, i + 1);
        const joined = await api.post('/api/v1/movement/join', {
          data: { sceneId: 'sea:mediterranean', hullId: 'hero-merchant' },
        });
        expect(joined.status()).toBe(200);
        const { epoch } = (await joined.json()) as { epoch: number };
        return { api, epoch };
      }),
    );
    heartbeat = Promise.all(
      fleet.map(async ({ api, epoch }) => {
        while (running) {
          const response = await api.post('/api/v1/movement/sync', { data: { epoch } });
          expect(response.status()).toBe(200);
          const snapshot = (await response.json()) as { kraken?: { battle?: KrakenBattle } };
          expect(snapshot.kraken?.battle?.id).toBe(id);
          await delay(1000);
        }
      }),
    )
      .then(() => undefined)
      .catch((error) => {
        errors.push(String(error));
      });
    await expect(page.getByTestId('kraken-ships')).toHaveText(size + ' ships', { timeout: 20_000 });
    if (mode === 'escape') {
      const rigAttached = () =>
        page.evaluate(
          () =>
            (window as unknown as { __maestrale: { inspect(): SailingInspection } }).__maestrale.inspect().kraken !==
            null,
        );
      await expect.poll(rigAttached, { timeout: 50_000 }).toBe(true);
      await page.getByRole('button', { name: 'Oars', exact: true }).click();
      await expect(page.getByTestId('kraken-result')).toContainText('Withdrawn', { timeout: 60_000 });
      await expect(page.getByRole('button', { name: 'Anchor', exact: true })).toBeVisible();
      // One more normal poll must not erase the withdrawal before dismissal.
      await page.waitForResponse((r) => r.url().endsWith('/movement/sync'));
      await expect(page.getByTestId('kraken-result')).toContainText('No share');
      await page.screenshot({ path: captures + 'rowing-clear.png' });
      expect(owner.orders).toHaveLength(0);
      await page.getByRole('button', { name: 'Dismiss' }).click();
      await expect(page.getByTestId('kraken-result')).toBeHidden();
      await expect.poll(rigAttached, { timeout: 12_000 }).toBe(false);
      await page.waitForResponse((r) => r.url().endsWith('/movement/sync'));
      expect(await rigAttached()).toBe(false);
    } else {
      await expect.poll(() => visibleModel(page), { timeout: 50_000 }).toBe(true);
      for (const [width, height] of [
        [390, 844],
        [844, 390],
        [320, 568],
        [568, 320],
      ] as const) {
        await page.setViewportSize({ width, height });
        await expect(page.getByTestId('kraken-ships')).toHaveText(size + ' ships');
        await expect(page.getByTestId('kraken-cost')).toContainText('Unused open rounds');
        await expect(page.getByTestId('kraken-status')).toContainText('Sail or row');
        await expect(page.getByRole('button', { name: 'Heave to' })).toBeVisible();
        await expect
          .poll(() =>
            page.evaluate(() => {
              const names: string[] = [];
              const nodes = document.querySelectorAll<HTMLElement>(
                '[data-testid="kraken-helm"] button, #sailing-helm .orders button',
              );
              for (const node of nodes) {
                const r = node.getBoundingClientRect();
                const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                if (
                  r.x < 0 ||
                  r.y < 0 ||
                  r.right > innerWidth ||
                  r.bottom > innerHeight ||
                  r.width < 44 ||
                  r.height < 44 ||
                  !node.contains(top)
                ) {
                  names.push((node.getAttribute('aria-label') ?? node.textContent) + ' unreachable');
                }
              }
              if (nodes.length !== 9) names.push(nodes.length + ' buttons');
              const orders = document
                .querySelector<HTMLElement>('[data-testid="kraken-orders"]')!
                .getBoundingClientRect();
              for (const reading of document.querySelectorAll<HTMLElement>('#sailing-helm .readings > *')) {
                const r = reading.getBoundingClientRect();
                if (r.x < orders.right && r.right > orders.x && r.y < orders.bottom && r.bottom > orders.y)
                  names.push('Orders obscure ' + reading.textContent);
              }
              for (const id of ['kraken-status', 'kraken-orders']) {
                const box = document.querySelector<HTMLElement>('[data-testid="' + id + '"]')!;
                const r = box.getBoundingClientRect();
                if (
                  r.x < 0 ||
                  r.y < 0 ||
                  r.right > innerWidth ||
                  r.bottom > innerHeight ||
                  box.scrollWidth > box.clientWidth
                )
                  names.push(id + ' clipped');
              }
              return names;
            }),
          )
          .toEqual([]);
        await page.screenshot({ path: captures + 'phone-' + size + '-' + width + '.png' });
        if (size === 4 && width === 390) {
          // The chart opens on this ship, 140 m off centre. Going back must
          // not issue an automatic course to its own position during combat.
          const button = (name: string) => page.getByRole('button', { name, exact: true });
          await button('Chart').tap();
          const chart = page.getByRole('region', { name: 'Mediterranean atlas' });
          await expect(
            chart.locator('header').getByRole('button', { name: /Show Kraken hunting ground/ }),
          ).toBeVisible();
          await button('Route').tap();
          await expect(chart.getByTestId('preview-eta')).toHaveCount(0);
          await button('Return to helm').tap();
          await expect(page.getByTestId('kraken-status')).toBeVisible();
          await button('Sailing menu').tap();
          await expect(page.locator('#sailing-tools .sea-label')).toBeVisible();
          await expect(page.locator('.mp-badge[data-tone="live"]')).toBeHidden();
          await button('Sailing menu').tap();
          await expect(page.getByTestId('kraken-helm')).toBeVisible();
        }
      }
      if (size === 4) {
        const oars = page.getByRole('button', { name: 'Oars', exact: true });
        await oars.tap();
        await expect(oars).toHaveAttribute('aria-pressed', 'true');
        await page.getByRole('button', { name: 'Heave to' }).tap();
        await expect(oars).toHaveAttribute('aria-pressed', 'false');
        await expect(page.getByTestId('sail-setting')).toHaveText('furled');
      }
    }
    expect(owner.errors).toEqual([]);
    expect(errors).toEqual([]);
  } catch (failure) {
    await page.screenshot({ path: captures + mode + '-' + size + '-failure.png' }).catch(() => undefined);
    throw failure;
  } finally {
    running = false;
    await heartbeat;
    await Promise.all([owner.context.close(), ...peers.map((p) => p.dispose())]);
  }
});
