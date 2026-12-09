import type { Locator, Page } from '@playwright/test';
import { expect, lab, labState, openLab, test, type LabHook } from './support/lab';

const stops = [
  { x: 550, z: -1470 },
  { x: 1050, z: -1050 },
  { x: 1580, z: -1300 },
];
const routeParams = { paused: 1, quality: 'low', heading: 90, windFrom: 210, windKn: 18, sails: 'full' };

const chart = (page: Page) => page.getByRole('dialog', { name: 'Nautical chart' });
const map = (page: Page) => chart(page).locator('canvas');
const resumeRoute = (page: Page) => page.getByRole('button', { name: 'Resume route' });
const tracker = (page: Page) => page.getByRole('region', { name: 'Exploration and waypoint' });

async function pointOnFitChart(page: Page, pos: { x: number; z: number }) {
  const box = (await map(page).boundingBox())!;
  const { bounds } = await lab(page, 'region');
  const span = 1.05 * Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
  return {
    x: box.width * (0.5 + (pos.x - (bounds.minX + bounds.maxX) / 2) / span),
    y: box.height / 2 - (box.width * (pos.z - (bounds.minZ + bounds.maxZ) / 2)) / span,
  };
}

async function expectInViewport(page: Page, element: Locator): Promise<void> {
  const box = (await element.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
}

test('waypoints: reef on setting out, furl and coast on arrival, keep sail after taking the helm', async ({ page }) => {
  await openLab(page, { ...routeParams, x: 0, z: -2200, sails: 'furled' });
  const reef = page.getByRole('button', { name: 'Reef sails' });
  const lower = page.getByRole('button', { name: 'Lower sails' });
  await expect(lower).toBeDisabled();
  await lab(page, 'setWaypoint', { x: 340, z: -2200 });
  await expect(reef).toHaveAttribute('aria-pressed', 'true');
  await expect(lower).toBeEnabled();
  await expect(page.getByText('Sails reefed', { exact: true })).toBeVisible();

  const arrival = await page.evaluate(() => {
    const { control, ship } = (window as unknown as { __aosLab: LabHook }).__aosLab;
    for (let elapsed = 0; elapsed < 70 && ship.waypoint; elapsed += 0.5) control.step(0.5);
    return control.pose();
  });
  expect(arrival).toMatchObject({ sails: 'furled', grounded: false });
  expect(arrival.speedKn).toBeGreaterThan(1);
  expect(Math.hypot(arrival.x - 340, arrival.z + 2200)).toBeLessThan(75);
  await expect(tracker(page).getByText('Arrived. Sails furled.', { exact: true })).toBeVisible();
  await expect(page.getByText('Sails furled', { exact: true })).toBeVisible();
  await expect(reef).toHaveAttribute('aria-pressed', 'false');
  await expect(lower).toBeDisabled();
  expect((await lab(page, 'step', 45)).speedKn).toBeLessThan(0.1);

  const pose = await lab(page, 'pose');
  const nearby = { x: pose.x + 10, z: pose.z };
  await lab(page, 'setHelm', { sails: 'full' });
  for (const key of ['KeyD', 'Escape']) {
    await lab(page, 'setWaypoint', nearby);
    await expect(page.getByText('Full sail', { exact: true })).toBeVisible();
    await page.locator('#renderCanvas').press(key);
    expect((await lab(page, 'step', 0.05)).sails).toBe('full');
    expect((await labState(page)).ship.waypoint).toBeNull();
    await expect(tracker(page).getByText('Arrived. Sails furled.', { exact: true })).toHaveCount(0);
  }

  await lab(page, 'setHelm', { sails: 'furled' });
  await lab(page, 'row', true);
  await lab(page, 'setWaypoint', nearby);
  expect((await labState(page)).ship).toMatchObject({ sails: 'furled', rowingPhase: 'running-out' });
  await lab(page, 'step', 6);
  expect((await labState(page)).ship).toMatchObject({ sails: 'furled', waypoint: null, rowingPhase: 'rowing' });
});

test('routes: three chart Shift-clicks, manual pause, and ordered arrival', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openLab(page, { ...routeParams, chart: 1 });
  for (const stop of stops) {
    await map(page).click({ position: await pointOnFitChart(page, stop), modifiers: ['Shift'] });
  }
  const route = (await lab(page, 'route'))!;
  expect(route).toMatchObject({ currentIndex: 0, paused: false });
  expect(route.stops).toHaveLength(3);
  route.stops.forEach((point, i) => {
    expect(Math.hypot(point.x - stops[i]!.x, point.z - stops[i]!.z)).toBeLessThan(35);
  });
  expect((await lab(page, 'inspect')).ship.route).toEqual(route);
  await page.keyboard.press('KeyM');
  const start = await lab(page, 'pose');
  const firstStop = route.stops[0]!;
  const firstDistance = Math.hypot(firstStop.x - start.x, firstStop.z - start.z) / 1852;
  await expect(page.getByTestId('hud-route-stop')).toHaveText(`Stop 1 of 3 · ${firstDistance.toFixed(2)} nm`);
  const remaining = page.getByTestId('hud-route-remaining');
  await expect(remaining).toHaveText(/^0\.9[5-9] nm remaining · 0[89]\d°/);
  await expectInViewport(page, remaining);
  const bearing = page.getByTestId('compass-waypoint');
  const firstBearing = await bearing.getAttribute('transform');

  const sailToNext = () =>
    page.evaluate(() => {
      const { control: c } = (window as unknown as { __aosLab: LabHook }).__aosLab;
      const target = c.route()!;
      const point = target.stops[target.currentIndex]!;
      for (let step = 0; step < 120; step++) {
        const pose = c.step(0.5);
        const next = c.route();
        if (next?.paused || next?.currentIndex !== target.currentIndex) {
          return {
            next,
            distanceM: Math.hypot(pose.x - point.x, pose.z - point.z),
            grounded: pose.grounded,
            sails: pose.sails,
          };
        }
      }
      throw new Error('No arrival within 60 stepped seconds');
    });
  const first = await sailToNext();
  expect(first.next).toMatchObject({ currentIndex: 1, paused: false });
  expect(first.grounded).toBe(false);
  expect(first.distanceM).toBeLessThan(75);
  expect(first.sails).toBe('full');
  await expect(page.getByTestId('hud-route-stop')).toContainText('Stop 2 of 3');
  await expect(bearing).not.toHaveAttribute('transform', firstBearing!);

  await page.locator('#renderCanvas').press('KeyD');
  await expect(page.getByText('Route paused · Manual helm')).toBeVisible();
  expect(await lab(page, 'route')).toMatchObject({ currentIndex: 1, paused: true });
  expect((await lab(page, 'step', 1)).sails).toBe('full');
  expect(await lab(page, 'route')).toMatchObject({ currentIndex: 1, paused: true });
  await resumeRoute(page).click();
  await expect(resumeRoute(page)).toBeHidden();

  const second = await sailToNext();
  expect(second.next).toMatchObject({ currentIndex: 2, paused: false });
  expect(second.distanceM).toBeLessThan(75);
  expect(second.grounded).toBe(false);
  expect(second.sails).toBe('full');
  const last = await sailToNext();
  expect(last.next).toBeNull();
  expect(last.distanceM).toBeLessThan(75);
  expect(last.grounded).toBe(false);
  expect(last.sails).toBe('furled');
  expect((await lab(page, 'inspect')).ship.route).toBeNull();
  await expect(bearing).toHaveCount(0);
  await expect(page.getByText('Mark a waypoint on the water or chart.')).toBeVisible();
  await expect(tracker(page).getByText('Arrived. Sails furled.', { exact: true })).toBeVisible();
});

test.describe('phone routes', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('routes: touch planning and editing, keyboard append, and HUD layout', async ({ page }) => {
    await openLab(page, { ...routeParams, chart: 1, sails: 'furled' });
    const add = chart(page).getByRole('button', { name: 'Add stop' });
    await add.tap();
    await expect(add).toHaveAttribute('aria-pressed', 'true');
    const wideStops = [
      { x: -1350, z: -2050 },
      { x: 300, z: -1500 },
      { x: 1540, z: -2100 },
    ];
    for (const stop of wideStops) {
      await map(page).tap({ position: await pointOnFitChart(page, stop) });
      expect((await labState(page)).ship.sails).toBe('reefed');
    }
    expect((await lab(page, 'route'))?.stops).toHaveLength(3);
    await add.tap();

    await map(page).tap({ position: await pointOnFitChart(page, wideStops[1]!) });
    const select = chart(page).getByRole('combobox', { name: 'Select route stop' });
    await expect(select).toHaveValue(/^1$/);
    const beforeDrag = (await lab(page, 'route'))!;
    const from = await pointOnFitChart(page, beforeDrag.stops[1]!);
    const moved = { x: 530, z: -2450 };
    const to = await pointOnFitChart(page, moved);
    const box = (await map(page).boundingBox())!;
    await page.mouse.move(box.x + from.x, box.y + from.y);
    await page.mouse.down();
    await page.mouse.move(box.x + to.x, box.y + to.y, { steps: 4 });
    await page.mouse.up();
    const afterDrag = (await lab(page, 'route'))!;
    expect(afterDrag.stops).toHaveLength(3);
    expect(afterDrag.stops[0]).toEqual(beforeDrag.stops[0]);
    expect(Math.hypot(afterDrag.stops[1]!.x - moved.x, afterDrag.stops[1]!.z - moved.z)).toBeLessThan(40);

    await chart(page).getByRole('button', { name: 'Remove stop' }).tap();
    expect((await lab(page, 'route'))?.stops).toEqual([afterDrag.stops[0], afterDrag.stops[2]]);
    await chart(page).getByRole('button', { name: 'Undo last stop' }).tap();
    expect((await lab(page, 'route'))?.stops).toHaveLength(1);
    await chart(page).getByRole('button', { name: 'Find ship' }).tap();
    await map(page).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Shift+Enter');
    expect((await lab(page, 'route'))?.stops).toHaveLength(2);
    await chart(page).getByRole('button', { name: 'Close M' }).tap();
    const hud = page.getByTestId('hud-route-stop');
    await expect(hud).toHaveText(/Stop 1 of 2 · 0\.\d{2} nm/);
    await expectInViewport(page, hud);
    await expectInViewport(page, page.getByTestId('hud-route-remaining'));
    await page.getByRole('button', { name: 'Steer port' }).tap();
    await expect(resumeRoute(page)).toBeVisible();
    await expectInViewport(page, resumeRoute(page));

    await page.keyboard.press('KeyM');
    await chart(page).getByRole('button', { name: 'Fit region' }).tap();
    await map(page).tap({ position: await pointOnFitChart(page, stops[2]!) });
    expect(await lab(page, 'route')).toBeNull();
    await chart(page).getByRole('button', { name: 'Clear route' }).tap();
    await chart(page).getByRole('button', { name: 'Close M' }).tap();
    await expect(page.getByTestId('hud-waypoint')).toHaveCount(0);
    expect((await labState(page)).ship.sails).toBe('reefed');

    await lab(page, 'setHelm', { sails: 'furled' });
    await lab(page, 'row', true);
    await lab(page, 'setRoute', [wideStops[0]!]);
    await lab(page, 'row', false);
    await page.keyboard.press('KeyM');
    await chart(page).getByRole('button', { name: 'Fit region' }).tap();
    await add.tap();
    await map(page).tap({ position: await pointOnFitChart(page, wideStops[1]!) });
    const appended = await lab(page, 'route');
    expect(appended).toMatchObject({ currentIndex: 0, paused: false });
    expect(appended?.stops).toHaveLength(2);
    expect((await labState(page)).ship.sails).toBe('furled');
  });
});

test('routes: anchoring preserves the active stop and resuming sets reefed sail', async ({ page }) => {
  await openLab(page, { ...routeParams, x: 0, z: -180, sails: 'furled' });
  const coastalRoute = [
    { x: 400, z: -340 },
    { x: 800, z: -510 },
  ];
  await lab(page, 'setRoute', coastalRoute);
  await expect(page.getByText('Sails reefed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  await expect(page.getByText('Route paused · Anchor dropped')).toBeVisible();
  await expect(resumeRoute(page)).toBeDisabled();
  await lab(page, 'setWaypoint', coastalRoute[0]!);
  await expect(tracker(page).getByText('Weigh anchor before setting a waypoint.')).toBeVisible();
  expect((await labState(page)).ship.sails).toBe('furled');
  expect(await lab(page, 'route')).toMatchObject({ stops: coastalRoute, currentIndex: 0, paused: true });
  await lab(page, 'setRoute', coastalRoute);
  expect((await labState(page)).ship.sails).toBe('furled');
  await lab(page, 'step', 10);
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  await lab(page, 'step', 5);
  expect(await lab(page, 'route')).toMatchObject({ stops: coastalRoute, currentIndex: 0, paused: true });
  await expect(resumeRoute(page)).toBeEnabled();
  await expect(page.getByText('Sails furled', { exact: true })).toBeVisible();
  await resumeRoute(page).click();
  expect(await lab(page, 'route')).toMatchObject({ stops: coastalRoute, currentIndex: 0, paused: false });
  await expect(page.getByText('Sails reefed', { exact: true })).toBeVisible();
});

test('routes: land and invalid control orders leave the route intact', async ({ page }) => {
  await openLab(page, { ...routeParams, chart: 1 });
  const land = { x: 2380, z: -1390 };
  await lab(page, 'setRoute', stops);
  const original = await lab(page, 'route');
  expect(await lab(page, 'elevationAt', land.x, land.z)).toBeGreaterThan(0);
  await map(page).click({ position: await pointOnFitChart(page, land), modifiers: ['Shift'] });
  await expect(chart(page).getByRole('status')).toHaveText(/Choose water deep enough/);
  expect(await lab(page, 'route')).toEqual(original);

  const error = await page.evaluate((p) => {
    const { control } = (window as unknown as { __aosLab: LabHook }).__aosLab;
    try {
      control.setRoute([p]);
    } catch (error) {
      return error instanceof RangeError;
    }
    return false;
  }, land);
  expect(error).toBe(true);
  expect(await lab(page, 'route')).toEqual(original);
});

test('routes: a submerged shoal flags its leg and the chart caps the plan at twelve stops', async ({ page }) => {
  await openLab(page, { ...routeParams, chart: 1 });
  const result = await page.evaluate(() => {
    const { control } = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const z = -1536;
    let peak = -Infinity;
    for (let x = 1800; x <= 3100; x += 2) peak = Math.max(peak, control.elevationAt(x, z));
    control.setRoute([
      { x: 1800, z },
      { x: 3100, z },
    ]);
    return { peak, draft: control.region().draftM };
  });
  expect(result.peak).toBeLessThan(0);
  expect(result.peak).toBeGreaterThan(-result.draft);
  expect((await lab(page, 'route'))?.stops).toHaveLength(2);
  await expect(chart(page).getByRole('list', { name: 'Route warnings' })).toHaveText('Leg 2 crosses shoal water');

  const dozen = Array.from({ length: 12 }, (_, i) => ({ x: -1800 + i * 290, z: -2200 }));
  await lab(page, 'setRoute', dozen);
  await expect(chart(page).getByRole('button', { name: 'Add stop' })).toBeDisabled();
  await map(page).click({ position: await pointOnFitChart(page, stops[2]!), modifiers: ['Shift'] });
  await expect(chart(page).getByRole('status')).toHaveText('A route can have up to 12 stops.');
  expect((await lab(page, 'route'))?.stops).toEqual(dozen);
});

test('routes: an unreachable leg pauses at the current stop and furls sail', async ({ page }) => {
  await openLab(page, routeParams);
  // Inside the chart and deep enough to mark, but inside the planner's edge clearance.
  const nearChartEdge = [
    { x: 3994, z: -2150 },
    { x: 2800, z: -2450 },
  ];
  await lab(page, 'setRoute', nearChartEdge);
  await lab(page, 'step', 1);
  expect((await lab(page, 'inspect')).ship.route).toMatchObject({
    stops: nearChartEdge,
    currentIndex: 0,
    paused: true,
    pauseReason: 'Waypoint unreachable',
  });
  await expect(page.getByText('Route paused · Waypoint unreachable')).toBeVisible();
  await expect(resumeRoute(page)).toBeVisible();
  expect((await lab(page, 'pose')).sails).toBe('furled');
});
