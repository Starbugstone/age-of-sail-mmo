import type { Page } from '@playwright/test';
import grounds from '../../shared/data/world/mediterranean/fishing-grounds.json' with { type: 'json' };
import banks from '../../shared/data/world/mediterranean/banks.json' with { type: 'json' };
import type { SailingInspection as Inspection } from '../apps/ocean-lab/src/atlas/sailing';
import { test, expect } from './support/lab';

test.use({ viewport: { width: 980, height: 600 } });
test('the sailing sky follows UTC in Venice without reloading the scene', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-13T11:00:00Z'));
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Dock at Venice' }).waitFor({ timeout: 80000 });
  const menu = page.getByRole('button', { name: 'Sailing menu' });
  await menu.click();
  await expect(page.getByRole('dialog')).toContainText('Daylight');
  await page.keyboard.press('Escape');
  await page.screenshot({ path: 'lab-captures/atlas/venice-day.png' });
  const night = Date.parse('2026-12-13T20:00:00Z');
  await page.clock.setFixedTime(night);
  expect(await page.evaluate(() => Date.now())).toBe(night);
  // The sky and HUD update on rendered frames. Software WebGL can take tens
  // of seconds to present a frame under load, especially after a screenshot.
  await expect.poll(async () => (await inspect(page)).utcMs, { timeout: 90000 }).toBe(night);
  await menu.click();
  await expect(page.getByRole('dialog')).toContainText('Night');
  await page.keyboard.press('Escape');
  await page.screenshot({ path: 'lab-captures/atlas/venice-night.png' });
});

test('Mediterranean routing from the minimap and atlas reaches the helm', async ({ page }) => {
  const relief = page.waitForResponse((r) => r.url().endsWith('/relief/N45E012.bin') && r.ok(), { timeout: 110000 });
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Dock at Venice' }).waitFor({ timeout: 80000 });
  await relief;
  const mini = page.getByTestId('minimap').locator('canvas');
  const box = (await mini.boundingBox())!;
  // Open water between Venice and the Lido, on the north-up 3.4 km inset.
  await mini.click({ position: { x: box.width * (0.5 + 942 / 3400), y: box.height / 2 + (box.width * 825) / 3400 } });
  const pilot = page.getByTestId('course');
  await expect(pilot).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('waypoint-eta')).toHaveText(/Est\. \d+ (s|min)/);
  await page.keyboard.press('m');
  await expect(page.getByTestId('active-eta')).toContainText(/\d+ (s|min) remaining/);
  await page.keyboard.press('m');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(pilot).toBeHidden();
  await page.keyboard.press('m');
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  await atlas.getByRole('button', { name: 'Find ship', exact: true }).click();
  const map = atlas.locator('.chart canvas');
  const rect = (await map.boundingBox())!;
  await map.click({
    position: { x: rect.width * (0.5 + 942 / 12000), y: rect.height / 2 + (825 * rect.width) / 12000 },
  });
  await atlas.getByRole('button', { name: 'Set course', exact: true }).click();
  await expect(atlas.getByTestId('active-eta')).toBeVisible({ timeout: 30000 });
  const first = (await inspect(page)).target;
  await map.click({
    modifiers: ['Shift'],
    position: { x: rect.width * (0.5 + 1150 / 12000), y: rect.height / 2 + (960 * rect.width) / 12000 },
  });
  await expect(atlas.locator('.itinerary')).toBeVisible();
  expect((await inspect(page)).legs[0]).toEqual(first);
  await atlas.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(pilot).toBeVisible({ timeout: 15000 });
});

const inspect = (page: Page) =>
  page.evaluate(() => (window as unknown as { __maestrale: { inspect(): Inspection } }).__maestrale.inspect());
const bearing = (from: { x: number; z: number }, to: { x: number; z: number }) =>
  (Math.atan2(to.x - from.x, to.z - from.z) * 180) / Math.PI;
const offCourse = (a: number, b: number) => Math.abs(((((b - a) % 360) + 540) % 360) - 180);
/**
 * Course ink on a north-up map canvas centred on the ship: pixels close to the course red #962d19
 * or the stop fill #fff4ce around the active stop, and red pixels around the leg midpoint. One page
 * task, because each evaluate waits for a software-rendered frame.
 */
function courseInk(page: Page, selector: string, spanM: number) {
  return page.evaluate(
    ([sel, span]) => {
      const el = document.querySelector<HTMLCanvasElement>(sel)!;
      const s = (window as unknown as { __maestrale: { inspect(): Inspection } }).__maestrale.inspect();
      const t = s.target!;
      const w = el.clientWidth,
        h = el.clientHeight,
        d = el.width / w;
      const at = (x: number, z: number) => ({
        x: w / 2 + ((x - s.pos.x) * w) / span,
        y: h / 2 - ((z - s.pos.z) * w) / span,
      });
      const ink = (p: { x: number; y: number }, size: number) => {
        const data = el
          .getContext('2d')!
          .getImageData(
            Math.round((p.x - size) * d),
            Math.round((p.y - size) * d),
            Math.round(2 * size * d),
            Math.round(2 * size * d),
          ).data;
        let red = 0,
          fill = 0;
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
          if (Math.abs(r - 150) + Math.abs(g - 45) + Math.abs(b - 25) < 60) red++;
          if (Math.abs(r - 255) + Math.abs(g - 244) + Math.abs(b - 206) < 30) fill++;
        }
        return { red, fill };
      };
      const stop = ink(at(t.x, t.z), 10);
      const line = ink(at((t.x + s.pos.x) / 2, (t.z + s.pos.z) / 2), 6);
      return stop.red > 8 && stop.fill > 8 && line.red > 2;
    },
    [selector, spanM] as const,
  );
}

test('a waypoint plotted on the chart shows on chart, inset and sea, and the pilot turns to it', async ({ page }) => {
  test.setTimeout(9 * 60_000);
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Dock at Venice' }).waitFor({ timeout: 150_000 });
  const pilot = page.getByTestId('course');
  const start = await inspect(page);
  expect(start.target).toBeNull();
  expect(start.arrow.visible).toBe(false);

  // Plot from the large chart: open water between Venice and the Lido.
  await page.keyboard.press('m');
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  await atlas.getByRole('button', { name: 'Find ship', exact: true }).click();
  const map = atlas.locator('.chart canvas');
  const rect = (await map.boundingBox())!;
  await map.click({
    position: { x: rect.width * (0.5 + 942 / 12000), y: rect.height / 2 + (825 * rect.width) / 12000 },
  });
  await atlas.getByRole('button', { name: 'Set course', exact: true }).click();
  await expect(atlas.getByTestId('active-eta')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('m');
  await expect(pilot).toBeVisible({ timeout: 60_000 });
  const plotted = await inspect(page);
  const target = plotted.target!;
  const metresPerPixel = 12000 / rect.width;
  expect(Math.abs(target.x - (start.pos.x + 942))).toBeLessThan(3 * metresPerPixel);
  expect(Math.abs(target.z - (start.pos.z - 825))).toBeLessThan(3 * metresPerPixel);
  expect(plotted.legs).toEqual([target]);

  // The sea: chevrons from the ship toward the active waypoint, a buoy on it and its label text.
  await expect.poll(async () => (await inspect(page)).arrow.visible, { timeout: 30_000 }).toBe(true);
  const sea = await inspect(page);
  expect(sea.arrow.marks).toBeGreaterThan(5);
  expect(sea.arrow.label.text).toMatch(/^Waypoint · 0\.\d\d nm$/);
  expect(offCourse((sea.arrow.bearingRad! * 180) / Math.PI, bearing(sea.pos, target))).toBeLessThan(2);
  expect(Math.hypot(sea.arrow.ring!.x - target.x, sea.arrow.ring!.z - target.z)).toBeLessThan(1);
  await page.screenshot({ path: 'lab-captures/waypoints/sea-arrows.png' });

  // The inset: north up, 3.4 km across, centred on the ship.
  await expect
    .poll(() => courseInk(page, '[data-testid=minimap] canvas', 3400), {
      message: 'numbered stop and course line on the inset',
      timeout: 120_000,
    })
    .toBe(true);

  // The chart again: the stop, its number and the course line from the ship.
  await page.keyboard.press('m');
  await expect(atlas).toBeVisible();
  await atlas.getByRole('button', { name: 'Find ship', exact: true }).click();
  // The solo voyage pauses under the chart, so Find ship keeps the ship at the centre.
  await expect
    .poll(() => courseInk(page, '.atlas .chart canvas', 12000), {
      message: 'numbered stop and course line on the chart',
      timeout: 120_000,
    })
    .toBe(true);
  await page.screenshot({ path: 'lab-captures/waypoints/chart-course.png' });
  await page.keyboard.press('m');
  await expect(atlas).toBeHidden();

  // The pilot turns the ship toward the waypoint.
  const before = offCourse((sea.headingRad * 180) / Math.PI, bearing(sea.pos, target));
  await expect
    .poll(
      async () => {
        const now = await inspect(page);
        return before - offCourse((now.headingRad * 180) / Math.PI, bearing(now.pos, target));
      },
      { message: 'heading error to the waypoint shrinks', timeout: 4 * 60_000, intervals: [5000] },
    )
    .toBeGreaterThan(20);
  await page.screenshot({ path: 'lab-captures/waypoints/sea-turned.png' });

  // Plot on the sea in 3D: the arrows follow the new waypoint, and its label shows over the ring.
  // Right of the ship: the instruments panel covers the left side.
  await page.mouse.click(980 * 0.78, 600 * 0.55);
  await expect.poll(async () => (await inspect(page)).target, { timeout: 60_000 }).not.toEqual(target);
  await expect
    .poll(
      async () => {
        const now = await inspect(page);
        return now.arrow.visible
          ? offCourse((now.arrow.bearingRad! * 180) / Math.PI, bearing(now.pos, now.target!))
          : 360;
      },
      { timeout: 60_000 },
    )
    .toBeLessThan(2);
  const label = page.getByTestId('world-waypoint');
  await expect(label).toBeVisible({ timeout: 60_000 });
  // So close to the quay the mark carries the port's name.
  await expect(label).toHaveText(/^(Waypoint|Venice)\s*0\.\d\d nm$/);
  await page.screenshot({ path: 'lab-captures/waypoints/sea-plotted.png' });

  // H hides the arrows and label with the HUD.
  await page.keyboard.press('h');
  await expect.poll(async () => (await inspect(page)).arrow.visible, { timeout: 60_000 }).toBe(false);
  await expect(page.getByTestId('world-waypoint')).toBeHidden();
  await page.keyboard.press('h');
  await expect.poll(async () => (await inspect(page)).arrow.visible, { timeout: 60_000 }).toBe(true);
});

test('the atlas plots out of the Venice lagoon, lists real times and protects bends during edits', async ({ page }) => {
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Dock at Venice' }).waitFor({ timeout: 150000 });
  await page.keyboard.press('m');
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  const search = atlas.getByRole('searchbox');
  await search.fill('Trieste');
  await search.press('Enter');
  await atlas.getByRole('button', { name: 'Set course', exact: true }).click();
  await expect(atlas.getByTestId('active-eta')).toBeVisible({ timeout: 60000 });
  const route = await inspect(page);
  expect(route.legs.length).toBeGreaterThan(2);
  await atlas.getByRole('button', { name: /^Show the pilot’s \d+ marks/ }).click();
  const rows = atlas.locator('.itinerary li');
  await expect(rows).toHaveCount(route.legs.length);
  await expect(rows.last()).toContainText(/Trieste.*\d+ (min|h|d)/);
  const mark = atlas.getByRole('button', { name: 'Find Pilot’s mark on the chart' }).first();
  await mark.focus();
  await page.keyboard.press('Enter');
  const rect = (await atlas.locator('.chart canvas').boundingBox())!;
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 18, y + 12, { steps: 4 });
  await expect(atlas.locator('.drag-mark')).toHaveText('1');
  await page.mouse.up();
  await expect(atlas.locator('.drag-mark')).toBeHidden();
  const afterDrag = await inspect(page);
  expect(afterDrag.legs.at(-1)).toEqual(route.legs.at(-1));
  if (JSON.stringify(afterDrag.legs) === JSON.stringify(route.legs))
    await expect(atlas.getByRole('status')).toBeVisible();
  const remove = atlas.getByRole('button', { name: 'Remove Pilot’s mark' }).first();
  await remove.focus();
  await page.keyboard.press('Enter');
  const after = await inspect(page);
  if (after.legs.length === route.legs.length)
    await expect(atlas.getByRole('status')).toContainText('Existing course kept');
  else expect(after.legs).toEqual(afterDrag.legs.slice(1));
});

test('row clear turns a stalled brig into open water without needing sail', async ({ page }) => {
  // A safe saved position 44 m off the Venice shore, bow into the initial wind.
  await page.addInitScript(() =>
    localStorage.setItem(
      'maestrale.mediterranean.solo.v1',
      JSON.stringify({
        pos: { x: -233260, z: 825788 },
        headingRad: (52 * Math.PI) / 180,
      }),
    ),
  );
  await page.goto('/?quality=low');
  const recover = page.getByRole('button', { name: 'Row clear of shore' });
  await recover.click({ timeout: 90000 });
  await expect(page.locator('.course')).toContainText('Clear of shore.', { timeout: 150000 });
  const end = await inspect(page);
  expect(Math.hypot(end.pos.x + 233260, end.pos.z - 825788)).toBeGreaterThan(50);
  await expect(page.getByTestId('sail-setting')).toHaveText('furled');
  await expect(recover).toBeHidden();
});

test('drop anchor on a daily fishing ground, haul once and weigh anchor', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 536 });
  const noon = Date.parse('2026-12-13T12:00:00Z');
  await page.clock.setFixedTime(noon);
  const reef = banks['gn-2974733'];
  const { x, z } = reef[Math.floor(noon / 86400000) % reef.length]!;
  await page.addInitScript(
    (pos) => {
      localStorage.setItem('maestrale.mediterranean.solo.v1', JSON.stringify({ pos, headingRad: 0 }));
    },
    { x, z },
  );
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Anchor', exact: true }).click({ timeout: 150000 });
  await page.getByRole('button', { name: 'Cast nets' }).click({ timeout: 90000 });
  await expect(page.getByRole('button', { name: /Nets soaking/ })).toBeDisabled({ timeout: 20000 });
  await page.clock.setFixedTime(noon + 121000);
  await page.getByRole('button', { name: /Haul 4 crates/ }).click({ timeout: 90000 });
  await expect(page.getByTestId('active-ground')).toContainText('Nets drying', { timeout: 20000 });
  await expect(page.getByTestId('quick-fish')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('maestrale.solo.trade.v1'))).toContain('"fresh-fish":4');
  await page.keyboard.press('i');
  const hold = page.getByRole('dialog', { name: 'Cargo' });
  await hold.getByRole('button', { name: /Fresh fish, 4 of 64/ }).click();
  await expect(hold).toContainText('4 crates · 100 kg');
  await page.keyboard.press('Escape');
  await expect(hold).toBeHidden();
  // Let the eight-second haul finish before weighing. The windlass runs on fixed sailing ticks.
  await page.clock.setFixedTime(noon + 131000);
  await page.getByRole('button', { name: 'Weigh', exact: true }).click({ timeout: 60000 });
  await expect(page.getByRole('button', { name: 'Anchor', exact: true })).toBeVisible({ timeout: 150000 });
});

test('night lamp catch survives reload and sells at the normal Venice fish market', async ({ page }) => {
  const night = Date.parse('2026-12-13T20:00:00Z');
  await page.clock.setFixedTime(night);
  const lamp = grounds.grounds.find((g) => g.kind === 'lamp')!;
  const spots = lamp.spots!;
  await page.addInitScript(
    (pos) => {
      // Return to the starter quay after the haul, keeping the trade save.
      const key = 'maestrale.mediterranean.solo.v1';
      if (localStorage.getItem('maestrale.solo.trade.v1')) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify({ pos, headingRad: 0 }));
    },
    spots[Math.floor(night / 86400000) % spots.length],
  );
  await page.goto('/?quality=low');
  await expect(page.getByTestId('active-ground')).toContainText('Shrieking Eels · +1.50 silver per crate', {
    timeout: 90000,
  });
  const fish = page.getByTestId('quick-fish');
  await fish.click();
  await expect(fish).toContainText('Nets soaking', { timeout: 20000 });
  await page.clock.setFixedTime(night + 121000);
  await expect(fish).toContainText('Haul 7 crates of shrieking eels', { timeout: 30000 });
  await fish.click();
  await expect(page.getByTestId('active-ground')).toContainText('Nets drying', { timeout: 20000 });
  await page.reload();
  await page.getByRole('button', { name: 'Dock at Venice' }).click({ timeout: 90000 });
  await page.getByTestId('port-market').click({ timeout: 90000 });
  const market = page.getByRole('region', { name: 'Local market' });
  await market.getByTestId('cargo-shrieking-eels').click({ timeout: 60000 });
  const slip = market.getByRole('complementary', { name: 'Order slip' });
  await expect(slip).toContainText('Fresh fish price + 1.50 silver per crate');
  await expect(slip.getByRole('button', { name: 'Buy · load' })).toBeDisabled();
  await page.screenshot({ path: 'lab-captures/atlas/eel-sale.png' });
  await slip.getByRole('button', { name: 'Sell Shrieking Eels' }).click();
  await expect(market.locator('.receipt [role="status"]')).toContainText('Sold 7 crates of shrieking eels');
  await expect(market.getByTestId('cargo-shrieking-eels')).toHaveCount(0);
});

test('Venice fishing boat leaves and returns without joining commercial calls', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-13T09:04:24Z'));
  await page.addInitScript(() =>
    localStorage.setItem(
      'maestrale.mediterranean.solo.v1',
      JSON.stringify({ pos: { x: -232997, z: 827240 }, headingRad: 2.05 }),
    ),
  );
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Dock at Venice' }).waitFor({ timeout: 80000 });
  const boat = async () => (await inspect(page)).fishingBoats.find((b) => b.name.includes('Venice') && b.visible);
  await expect.poll(boat, { timeout: 60000 }).toBeTruthy();
  const outward = (await boat())!;
  expect(outward.speedMs).toBeGreaterThan(0);
  await page.screenshot({ path: 'lab-captures/atlas/fishing-out.png' });
  await page.clock.setFixedTime(new Date('2026-12-13T11:29:36Z'));
  await expect.poll(async () => (await boat())?.headingDeg, { timeout: 60000 }).toBeGreaterThan(180);
  const inward = (await boat())!;
  expect(inward.actorId).toBe(outward.actorId);
  expect(inward.x).toBeCloseTo(outward.x);
  expect(inward.z).toBeCloseTo(outward.z);
  expect((await inspect(page)).merchants.some((m) => m.name === outward.name)).toBe(false);
  await page.screenshot({ path: 'lab-captures/atlas/fishing-home.png' });
});
