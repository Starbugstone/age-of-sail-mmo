import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from './support/lab';
import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';
import type { Locator } from '@playwright/test';
test.use({ viewport: { width: 980, height: 600 } });
test('port names follow the waterfront, night sky, HUD and chart', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-13T22:00:00Z'));
  await page.goto('/?quality=low&port=gn-2974733');
  const ports = page.getByRole('list', { name: 'Ports and landmarks in view' });
  const name = ports.getByRole('listitem').filter({ hasText: 'Sète' });
  await expect(name).toBeVisible({ timeout: 90000 });
  await expect(ports).toHaveClass(/night/);
  await expect(name).toBeInViewport({ ratio: 1 });
  await expect(name).toHaveCSS('pointer-events', 'none');
  await expect(page.getByTestId('active-ground')).toHaveCount(0);
  const quay = page.getByTestId('quick-actions');
  await expect(quay.getByRole('button', { name: 'Dock at Sète' })).toBeVisible();
  await expect(quay.getByRole('button', { name: 'Row clear of shore' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Row clear of shore' })).toHaveCount(1);
  await page.keyboard.press('h');
  await expect(name).toBeHidden({ timeout: 30000 });
  await page.keyboard.press('h');
  await expect(name).toBeVisible({ timeout: 30000 });
  await page.keyboard.press('m');
  await expect(page.getByRole('region', { name: 'Mediterranean atlas' })).toBeVisible({ timeout: 30000 });
  await expect(name).toBeHidden({ timeout: 30000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press('m');
  await expect(name).toBeVisible({ timeout: 90000 });
  // Check all four edges when the helm returns from the chart in portrait.
  await expect
    .poll(
      () =>
        name.evaluate((node) => {
          const box = node.getBoundingClientRect();
          return Math.min(box.left, box.top, innerWidth - box.right, innerHeight - box.bottom);
        }),
      { timeout: 90000 },
    )
    .toBeGreaterThanOrEqual(0);
});

test('visit the visible town, plot an approach and start another solo voyage', async ({ page }) => {
  // Keep merchant calls and regional events in the same market tick from quote through resale.
  await page.clock.setFixedTime(new Date('2026-12-16T13:10:00Z'));
  await page.goto('/?quality=low');
  const visit = page.getByRole('button', { name: 'Dock at Venice' });
  await expect(visit).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('hud-heading')).toHaveText('Heading 315° NW');
  await expect(page.getByTestId('hud-wind')).toContainText('Wind from 052° NE');
  await expect(page.getByTestId('compass-wind-arrow')).toHaveAttribute('transform', /^rotate\(-127\./);
  await expect(page.getByRole('combobox', { name: 'Graphics quality' })).toHaveCount(0);
  const settings = page.getByRole('button', { name: 'Sailing menu' });
  await settings.click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  const quality = menu.getByLabel('Graphics quality');
  await expect(quality).toHaveValue('low');
  await expect(menu.locator('#recommendation')).toContainText(/low|medium|high/i);
  await quality.selectOption('auto');
  await menu.getByLabel('Mute sound').check();
  await page.keyboard.press('Escape');
  await expect(settings).toBeFocused();
  await settings.press('Enter');
  await expect(quality).toHaveValue('auto');
  await expect(menu.getByLabel('Mute sound')).toBeChecked();
  await quality.selectOption('low');
  await menu.getByRole('button', { name: 'Close' }).click();
  await visit.click({ timeout: 60000 });
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  await expect(page.getByLabel('Venice on foot')).toBeVisible({ timeout: 60000 });
  await page.getByRole('button', { name: 'Customise' }).click();
  await page.getByRole('button', { name: 'Coat · Juniper' }).click();
  await page.getByRole('button', { name: 'Save appearance' }).click();
  await expect(page.locator('canvas[data-captain-ready="true"]')).toBeVisible({ timeout: 60000 });
  await page.keyboard.down('w');
  await page.screenshot({ path: 'lab-captures/atlas/walk.png' });
  await page.keyboard.up('w');
  await page.getByTestId('port-tavern').click();
  await expect(page.getByRole('dialog')).toContainText('Tavern', { timeout: 90000 });
  await expect(page.getByTestId('tavern-sea-rumour')).toContainText('nm');
  await page.screenshot({ path: 'lab-captures/atlas/tavern-sea-rumour.png' });
  await page.getByRole('button', { name: 'Back to town' }).click();
  await page.getByTestId('port-board').click();
  await page.getByRole('button', { name: 'Undock' }).click({ timeout: 90000 });
  await page.keyboard.press('m');
  await atlas.getByRole('button', { name: 'Fit' }).click();
  const chart = atlas.locator('.chart canvas');
  await expect
    .poll(
      () =>
        chart.evaluate(
          (el: HTMLCanvasElement) => el.width > 300 && el.getContext('2d')!.getImageData(80, 80, 1, 1).data[3],
        ),
      { timeout: 60000 },
    )
    .toBe(255);
  await page.screenshot({ path: 'lab-captures/atlas/map.png' });
  const search = atlas.getByRole('searchbox');
  await search.fill('Piraeus');
  await search.press('Enter');
  await expect(atlas.locator('.details strong')).toHaveText('Athens (Piraeus)');
  await atlas.getByRole('button', { name: 'Market prices' }).click();
  // Nobody has brought news of Athens yet: the desk says how to get it and names what the town makes.
  const market = atlas.getByRole('region', { name: 'Local market' });
  await expect(market).toContainText('Prices only · trade at the quay');
  await expect(market.getByRole('heading', { name: 'You have no prices for Athens (Piraeus) yet' })).toBeVisible();
  await expect(market).toContainText('hail a merchant that has just left it');
  await expect(market).toContainText('Makes Olive oil');
  await expect(market.getByRole('button', { name: 'Buy Grain' })).toHaveCount(0);
  await expect(market.getByRole('button', { name: 'Show Athens (Piraeus) on the chart' }).first()).toBeVisible();
  await atlas.getByRole('button', { name: '‹ Map' }).click();
  await search.fill('Venice');
  await search.press('Enter');
  await atlas.getByRole('button', { name: 'Market prices' }).click();
  await expect(market).toContainText('Moored · trading open');
  // The ledger ranks what to buy here by its best buyer. Its row opens the slip on that buyer at the
  // Best quantity, so the slip's profit per trip is the row's.
  const top = market.getByRole('listbox', { name: 'Buy here' }).getByRole('option').first();
  // A captain who has never sold at a profit starts on the short hops, with a sale well within the hour.
  await expect(top).toContainText(/[+−]\d+\.\d\d\s*[\d,]+ → Chioggia · \d+ min · [\d,.]+ nm/, { timeout: 30000 });
  const lead = (await top.locator('.lead b').textContent())!.trim();
  await top.click();
  const slip = market.getByRole('complementary', { name: 'Order slip' });
  await expect(slip.locator('dd.big')).toHaveText(lead);
  await expect(market.getByRole('button', { name: 'Short hops' })).toHaveAttribute('aria-pressed', 'true');
  await market.getByRole('button', { name: 'Best trip' }).click();
  await expect(top).toContainText(/[+−]\d+\.\d\d\s*[\d,]+ → .+ · [\d½]+ h · [\d,.]+ nm/);
  await market.getByTestId('market-grain').click();
  await market.getByRole('spinbutton', { name: 'Quantity of Grain' }).fill('5');
  // Each sack moves the stock curve, so use the quoted order total to check the receipt and average.
  const total = async (button: Locator) => Math.round(Number((await button.textContent())!.split('·').pop()) * 100);
  const buyGrain = market.getByRole('button', { name: 'Buy Grain' });
  await expect(buyGrain).toHaveText(/^Buy 5 sacks · \d+\.\d\d$/);
  const paid = await total(buyGrain);
  await buyGrain.click();
  await expect(atlas.getByRole('status')).toContainText(
    `Bought 5 × Grain for ${(paid / 100).toFixed(2)} silver (avg ${(paid / 500).toFixed(2)})`,
  );
  // The slip stays on buying, so a double click cannot sell the sacks straight back.
  await expect(buyGrain).toBeVisible();
  await market.getByTestId('cargo-grain').click();
  await expect(market.getByTestId('cargo-grain').getByTestId('paid-hold')).toHaveText(
    `Paid ${(Math.round(paid / 5) / 100).toFixed(2)} each`,
  );
  const sellGrain = market.getByRole('button', { name: 'Sell Grain' });
  await expect(sellGrain).toHaveText(/^Sell 5 sacks · \d+\.\d\d$/);
  const received = await total(sellGrain);
  // Selling the same sacks back crosses the same stock: only the spread is lost.
  expect(received).toBeLessThan(paid);
  expect(received).toBeGreaterThan(paid * 0.85);
  await sellGrain.click();
  await expect(atlas.getByRole('status')).toContainText(`Sold 5 × Grain for ${(received / 100).toFixed(2)} silver`);
  await atlas.getByRole('button', { name: '‹ Map' }).click();
  await search.fill('Constantinople');
  await search.press('Enter');
  await atlas.getByRole('button', { name: 'Set course', exact: true }).click();
  await expect(atlas.getByTestId('active-eta')).toBeVisible({ timeout: 30000 });
  await atlas.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByTestId('course')).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('compass-waypoint')).toBeVisible();
  await page.keyboard.press('m');
  await search.fill('Constantinople');
  await search.press('Enter');
  await atlas.getByText('More about this place').click();
  await expect(atlas.getByText('Landmark · Hagia Sophia')).toBeVisible();
  await atlas.getByRole('button', { name: 'Start solo here' }).click({ timeout: 60000 });
  await expect(page.getByRole('button', { name: 'Dock at Istanbul' })).toBeVisible({ timeout: 60000 });
});

test('a lighthouse is named at sea, tells its story on the chart and gives a course its end', async ({ page }) => {
  // In a small window the goal card may stand where the name would, and names give way to it.
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.clock.setFixedTime(new Date('2026-06-21T14:00:00Z'));
  await page.addInitScript(() => {
    localStorage.setItem(
      'maestrale.mediterranean.solo.v1',
      JSON.stringify({ pos: { x: -413300, z: 616700 }, headingRad: 0.7 }),
    );
  });
  await page.goto('/?quality=low');
  const name = page.locator('.port-name.sight', { hasText: 'Fanale of Livorno' });
  await expect(name).toBeVisible({ timeout: 60000 });
  await expect(name).toContainText('Lighthouse');
  await page.keyboard.press('m');
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  const mark = atlas.getByRole('button', { name: 'Fanale of Livorno · Lighthouse' });
  await mark.click();
  const card = atlas.locator('.details');
  await expect(card.locator('strong').first()).toHaveText('Fanale of Livorno');
  await expect(card).toContainText('Lighthouse · Near Livorno');
  await expect(card).toContainText('raised by the Republic of Pisa');
  await card.getByRole('button', { name: 'Pin this place' }).click();
  await expect(card.getByLabel('Note')).toHaveValue('Fanale of Livorno');
  await card.getByRole('button', { name: 'Set course', exact: true }).click();
  await expect(atlas.getByText('Course to Fanale of Livorno')).toBeVisible({ timeout: 30000 });
  await expect(card).toContainText('Your course ends here.');
  await atlas.getByRole('button', { name: 'Layers' }).click();
  await atlas.getByRole('checkbox', { name: /Lights and landmarks/ }).uncheck();
  await expect(atlas.locator('.sight-mark')).toHaveCount(0);
});

test('fishing zones stay visible across zoom levels and plot the marked water', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-13T11:00:00Z'));
  await page.goto('/?quality=low');
  await expect(page.getByRole('button', { name: 'Dock at Venice' })).toBeVisible({ timeout: 60000 });
  await page.keyboard.press('m');
  const chart = page.getByRole('region', { name: 'Mediterranean atlas' });
  const layers = chart.getByRole('button', { name: 'Layers' });
  const layer = chart.getByRole('checkbox', { name: 'Fishing grounds' });
  const ground = chart.getByRole('button', { name: /^Fishing ground near Venice/ });
  await expect(chart).toBeVisible();
  await expect(ground).toHaveCount(0);
  await layers.click();
  await chart.getByRole('button', { name: 'Nearest ground' }).click();
  await expect(ground).toBeVisible({ timeout: 30000 });
  await expect(ground).toHaveAccessibleName(/Reef \(220 m\) · Anchor in \d+ m water/);
  await page.screenshot({ path: 'lab-captures/port-marks/fishing-local.png' });
  await chart.getByRole('button', { name: 'Fit' }).click();
  const group = chart.getByRole('button', { name: /Zoom to \d+ fishing grounds/ }).first();
  await expect(group).toBeVisible();
  await page.screenshot({ path: 'lab-captures/port-marks/fishing-overview.png' });
  await group.click();
  await expect(chart.getByTestId('active-eta')).toHaveCount(0);
  await layers.click();
  await layer.uncheck();
  await expect(chart.locator('.fish-mark')).toHaveCount(0);
  await layer.check();
  await expect(chart.locator('.fish-legend')).toBeVisible();
  await chart.getByRole('button', { name: 'Nearest offshore' }).click();
  await expect(chart.getByRole('button', { name: /Venice–Istria/ }).first()).toBeVisible({ timeout: 30000 });
  await page.screenshot({ path: 'lab-captures/port-marks/fishing-offshore-chart.png' });
  await layers.click();
  await expect(layer).toBeChecked();
  await chart.getByRole('button', { name: 'Nearest ground' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(ground).toBeVisible();
  await page.screenshot({ path: 'lab-captures/port-marks/fishing-phone.png' });
  await ground.click();
  await expect(chart).toHaveAttribute('data-page', 'route');
  await expect(chart.getByTestId('active-eta')).toHaveCount(0);
  await chart.getByRole('button', { name: 'Set course', exact: true }).click();
  await expect(chart.getByTestId('active-eta')).toBeVisible({ timeout: 30000 });
});

const offshoreCatalog = JSON.parse(
  readFileSync(path.resolve('../shared/data/world/mediterranean/fishing-grounds.json'), 'utf8'),
) as {
  boutWindowSec: number;
  boutThreshold: number;
  grounds: {
    id: string;
    name: string;
    kind: string;
    radiusM: number;
    spots?: { x: number; z: number }[];
    from?: { x: number; z: number };
    to?: { x: number; z: number };
  }[];
};

function findBoutDaytimeMs(groundId: string) {
  const fnv1a32 = (text: string) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    return h;
  };
  for (let i = 0; i < 40; i++) {
    const candidate = Date.UTC(2026, 5, 15, 9, 0, 0) + i * offshoreCatalog.boutWindowSec * 1000 + 60_000;
    const win = Math.floor(candidate / (offshoreCatalog.boutWindowSec * 1000));
    if (fnv1a32(`aos/med-bout/v1/${groundId}/${win}`) % 100 < offshoreCatalog.boutThreshold) return candidate;
  }
  return Date.UTC(2026, 5, 15, 10, 0, 0);
}

test('offshore shoal hove-to fishing with live tuna boil wildlife', async ({ page }) => {
  const shoal = offshoreCatalog.grounds.find((g) => g.id === 'shoal-adriatic-mid')!;
  const boutMs = findBoutDaytimeMs(shoal.id);
  const day = Math.floor(boutMs / 86400000);
  const shoalSpot = shoal.spots![day % shoal.spots!.length]!;

  await page.addInitScript(
    ({ pos, targetMs }) => {
      const offset = targetMs - Date.now();
      const origNow = Date.now.bind(Date);
      Date.now = () => origNow() + offset;
      window.localStorage.setItem('maestrale.mediterranean.solo.v1', JSON.stringify({ pos, headingRad: 0.4 }));
    },
    { pos: shoalSpot, targetMs: boutMs },
  );
  await page.goto('/?quality=medium');
  await expect(page.getByTestId('active-ground')).toContainText(shoal.name, { timeout: 60000 });
  await expect(page.getByTestId('active-ground')).toContainText('Birds working');
  const fishBtn = page.getByTestId('quick-fish');
  await expect(fishBtn).toBeEnabled({ timeout: 30000 });
  await expect(fishBtn).toContainText('Cast nets');
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const w = window as unknown as {
            __maestrale?: { inspect(): { wildlife: { boils: unknown[]; animals: number } } };
          };
          return w.__maestrale?.inspect().wildlife.boils.length ?? 0;
        }),
      { timeout: 30000 },
    )
    .toBeGreaterThan(0);
  await fishBtn.click();
  await expect(fishBtn).toContainText('Nets soaking');
  await page.screenshot({ path: 'lab-captures/atlas/offshore-shoal-boil.png' });
});

test('offshore shallow bank allows anchoring far from shore with reef schools', async ({ page }) => {
  const bank = offshoreCatalog.grounds.find((g) => g.id === 'bank-venice-shelf')!;
  const targetMs = Date.UTC(2026, 5, 15, 11, 0, 0);
  const day = Math.floor(targetMs / 86400000);
  const bankSpot = bank.spots![day % bank.spots!.length]!;

  await page.addInitScript(
    ({ pos, ms }) => {
      const offset = ms - Date.now();
      const origNow = Date.now.bind(Date);
      Date.now = () => origNow() + offset;
      window.localStorage.setItem('maestrale.mediterranean.solo.v1', JSON.stringify({ pos, headingRad: 1.1 }));
    },
    { pos: bankSpot, ms: targetMs },
  );
  await page.goto('/?quality=medium');
  await expect(page.getByTestId('active-ground')).toContainText(bank.name, { timeout: 60000 });
  const fishBtn = page.getByTestId('quick-fish');
  await page.keyboard.press('x');
  await expect(fishBtn).toBeEnabled({ timeout: 30000 });
  await expect(fishBtn).toContainText('Cast nets');
  await page.screenshot({ path: 'lab-captures/port-marks/offshore-bank-anchor.png' });
});

test('offshore trolling lane trails lines under way without stopping', async ({ page }) => {
  const lane = offshoreCatalog.grounds.find((g) => g.id === 'lane-venice-istria')!;
  const targetMs = Date.UTC(2026, 5, 15, 11, 0, 0);
  const laneMid = {
    x: Math.round((lane.from!.x + lane.to!.x) / 2),
    z: Math.round((lane.from!.z + lane.to!.z) / 2),
  };
  const laneHeading = Math.atan2(lane.to!.x - lane.from!.x, lane.to!.z - lane.from!.z);

  await page.addInitScript(
    ({ saved, ms }) => {
      const offset = ms - Date.now();
      const origNow = Date.now.bind(Date);
      Date.now = () => origNow() + offset;
      window.localStorage.setItem('maestrale.mediterranean.solo.v1', JSON.stringify(saved));
    },
    { saved: { pos: laneMid, headingRad: laneHeading }, ms: targetMs },
  );
  await page.goto('/?quality=medium');
  await expect(page.getByTestId('active-ground')).toContainText(lane.name, { timeout: 60000 });
  const fishBtn = page.getByTestId('quick-fish');
  await page.keyboard.press('w');
  await page.keyboard.press('w');
  await expect(fishBtn).toBeEnabled({ timeout: 45000 });
  await expect(fishBtn).toContainText('Trail lines');
  await fishBtn.click();
  await expect(fishBtn).toContainText('Lines trailing');
  const net = () =>
    page.evaluate(
      () => (window as unknown as { __maestrale: { inspect(): SailingInspection } }).__maestrale.inspect().net,
    );
  await expect.poll(net, { timeout: 60000 }).toMatchObject({ towed: true, spread: 1, floatCount: 41 });
  await expect.poll(async () => (await net()).drawCalls, { timeout: 60000 }).toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: 'lab-captures/atlas/trolling-lane-underway.png' });
});

test('fishing spots draw swimming tuna schools in the water', async ({ page }) => {
  const banks = JSON.parse(
    readFileSync(path.resolve('../shared/data/world/mediterranean/banks.json'), 'utf8'),
  ) as Record<string, { x: number; z: number }[]>;
  const noon = Date.parse('2026-12-13T12:00:00Z');
  await page.clock.setFixedTime(noon);
  const today = Math.floor(noon / 86400000);
  const points = banks['gn-3164603']!;
  const { x, z } = points[today % points.length]!;
  await page.addInitScript(
    (pos) => {
      window.localStorage.setItem('maestrale.mediterranean.solo.v1', JSON.stringify({ pos, headingRad: 0 }));
    },
    { x, z },
  );
  await page.goto('/?quality=medium');
  await expect(page.getByText('Slow below 1 kn, then anchor to fish.')).toBeVisible({ timeout: 60000 });
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const w = window as unknown as {
            __maestrale?: {
              inspect(): {
                groundFish: {
                  groundId: string;
                  speciesId: string;
                  form: string;
                  schools: number;
                  fish: number;
                  visibility: number;
                  nearestM: number;
                }[];
              };
            };
          };
          return w.__maestrale?.inspect().groundFish ?? [];
        }),
      { timeout: 30000 },
    )
    .toEqual([
      expect.objectContaining({
        groundId: `gn-3164603:${today}`,
        speciesId: 'bluefin-tuna',
        form: 'pelagic',
        schools: 6,
      }),
    ]);
  const drawn = await page.evaluate(() => {
    const w = window as unknown as {
      __maestrale?: { inspect(): { groundFish: { fish: number; visibility: number; nearestM: number }[] } };
    };
    return w.__maestrale!.inspect().groundFish[0]!;
  });
  expect(drawn.fish).toBeGreaterThan(40);
  expect(drawn.visibility).toBeGreaterThan(0);
  expect(drawn.nearestM).toBeLessThan(120);
  await page.screenshot({ path: 'lab-captures/port-marks/fishing-tuna.png' });
});
