// Ocean-lab journey recipes (`make journeys`). Each test is one journey in
// .claude/skills/ocean-lab-verify/journeys/ and fails on any console error.
// Software WebGL: correctness only, never frame-time evidence.
import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import type { LabProfile } from '../apps/ocean-lab/src/profile';
import { SAILING_SOUNDS } from '../packages/audio/src/sounds';
import {
  type LabHook,
  approachPose,
  canvasHasColourNear,
  expect,
  imageDifference,
  lab,
  labState,
  meanLuminance,
  openLab,
  test,
} from './support/lab';

test.use({ viewport: { width: 1280, height: 720 } });

const MINIMAP = '[data-testid="minimap"] canvas';
const CHART = '[data-testid="chart"] canvas';
const angleDiff = (a: number, b: number): number => ((((b - a) % 360) + 540) % 360) - 180;

/**
 * A waypoint `distanceM` away, well off the current heading (so the autopilot must turn), outside
 * the no-go zone, with navigable water all the way. Independent of the world layout.
 */
async function openWaterTarget(page: Page, distanceM: number): Promise<{ x: number; z: number }> {
  return page.evaluate((distance) => {
    const { control, environment } = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const pose = control.pose();
    const region = control.region();
    const windFromDeg = (environment.wind.fromRad * 180) / Math.PI;
    for (const offset of [70, -70, 100, -100, 50, -50, 130, -130]) {
      const bearing = pose.headingDeg + offset;
      if (Math.abs(((bearing - windFromDeg + 540) % 360) - 180) < 60) continue;
      const r = (bearing * Math.PI) / 180;
      let clear = true;
      for (let d = 50; d <= distance + 100 && clear; d += 50) {
        clear = control.elevationAt(pose.x + Math.sin(r) * d, pose.z + Math.cos(r) * d) < -(region.draftM + 2);
      }
      if (clear) return { x: pose.x + Math.sin(r) * distance, z: pose.z + Math.cos(r) * distance };
    }
    throw new Error('no open-water waypoint found around the ship');
  }, distanceM);
}

test('boot: URL parameters set a deterministic start and bad values only warn', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'warning') warnings.push(m.text());
  });
  await openLab(page, {
    quality: 'low',
    zoom: 0.6,
    orbit: 20,
    hour: 6.5,
    sea: 'rough',
    windFrom: 270,
    windKn: 18,
    x: -300,
    z: -1800,
    heading: 90,
    sails: 'full',
    load: 0.8,
    reducedMotion: 1,
    t: 123,
    paused: 1,
    diag: 1,
    hud: 1,
    zoomz: 3, // unknown key
    windKnots: 'x',
  });
  const s = await labState(page);
  expect(s.quality).toBe('low');
  expect(s.environment.seaState).toBe('rough');
  expect(s.environment.timeOfDayHours).toBe(6.5);
  expect((s.environment.wind.fromRad * 180) / Math.PI).toBeCloseTo(270, 6);
  expect(s.loadFraction).toBe(0.8);
  expect(s.reducedMotion).toBe(true);
  expect(s.ui.diagnosticsOpen).toBe(true);
  expect(s.sim).toEqual({ timeSec: 123, paused: true });
  // Ambient NPC traffic spawned on routes through open water.
  expect(s.traffic.length).toBeGreaterThan(0);
  const pose = await lab(page, 'pose');
  expect(pose).toMatchObject({ x: -300, z: -1800, sails: 'full', speedKn: 0, grounded: false, simTimeSec: 123 });
  expect(pose.headingDeg).toBeCloseTo(90, 6);
  const cam = await lab(page, 'camera');
  expect(cam.zoom).toBe(0.6);
  expect(cam.orbitDeg).toBeCloseTo(20, 6);
  expect(cam.reducedMotion).toBe(true);
  expect(s.paramWarnings.join('\n')).toMatch(/unknown parameter "zoomz"/);
  expect(warnings.some((w) => w.includes('zoomz'))).toBe(true);
  await expect(page.getByRole('status').filter({ hasText: 'URL: unknown parameter "zoomz"' })).toBeVisible();

  // Paused: rendered frames do not advance the simulation.
  await lab(page, 'nextFrames', 10);
  expect((await lab(page, 'pose')).simTimeSec).toBe(123);
  // The control surface rejects bad input instead of clamping it silently.
  const err = await page.evaluate(() => {
    try {
      (window as unknown as { __aosLab: { control: { setZoom(z: unknown): void } } }).__aosLab.control.setZoom(2);
      return 'accepted';
    } catch (e) {
      return (e as Error).name;
    }
  });
  expect(err).toBe('RangeError');
});

test('helm: raise sail with the keyboard, gather way and turn to starboard', async ({ page }) => {
  await openLab(page, { sails: 'reefed', quality: 'low' });
  await page.locator('canvas#renderCanvas').focus();
  await page.keyboard.press('KeyW');
  await expect(page.getByText('Full sail')).toBeVisible();

  await expect
    .poll(async () => (await lab(page, 'pose')).speedKn, { timeout: 120_000, message: 'ship gathers way' })
    .toBeGreaterThan(1);
  await expect
    .poll(async () => Number(await page.getByTestId('hud-speed').locator('.num').textContent()), { timeout: 10_000 })
    .toBeGreaterThan(0.5);

  const before = (await lab(page, 'pose')).headingDeg;
  await page.keyboard.down('KeyD');
  await expect
    .poll(async () => angleDiff(before, (await lab(page, 'pose')).headingDeg), {
      timeout: 120_000,
      message: 'heading turns clockwise (starboard) while D is held',
    })
    .toBeGreaterThan(3);
  await page.keyboard.up('KeyD');

  await page.keyboard.press('KeyS');
  await page.keyboard.press('KeyS');
  await expect(page.getByText('Sails furled')).toBeVisible();
  const fast = (await lab(page, 'pose')).speedKn;
  await expect
    .poll(async () => (await lab(page, 'pose')).speedKn, { timeout: 120_000, message: 'ship slows with sails furled' })
    .toBeLessThan(fast * 0.9);
});

test('helm: drop anchor at Cala, ride for two minutes, weigh and sail off', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', windFrom: 0, windKn: 25, sails: 'full' });
  const button = page.getByRole('button', { name: 'Anchor', exact: true });
  await button.click();
  await expect(
    page
      .getByRole('region', { name: 'Exploration and waypoint' })
      .getByText('Too deep to anchor (80 m)', { exact: true }),
  ).toBeVisible();
  expect((await lab(page, 'inspect')).ship).toMatchObject({ anchor: null, anchorVisual: 'stowed' });
  expect((await lab(page, 'pose')).sails).toBe('full');

  const start = await lab(page, 'setPose', { x: 0, z: -180, headingDeg: 90, speedKn: 8 });
  await lab(page, 'setWaypoint', { x: 400, z: -340 });
  await page.locator('#renderCanvas').press('KeyX');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('hud-anchor')).toHaveText('Dropping anchor');
  expect((await labState(page)).ship).toMatchObject({
    waypoint: { x: 400, z: -340 },
    autopilot: null,
    sails: 'furled',
  });

  expect((await lab(page, 'inspect')).ship.anchorVisual).toBe('falling');
  const ride = await page.evaluate(() => {
    const { control } = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const point = { x: 15, z: -180 };
    let maxRadius = 0;
    let grounded = false;
    for (let second = 0; second < 120; second++) {
      const pose = control.step(1);
      maxRadius = Math.max(maxRadius, Math.hypot(pose.x - point.x, pose.z - point.z));
      grounded ||= pose.grounded;
    }
    return { maxRadius, grounded, pose: control.pose(), phase: control.inspect().ship.anchor };
  });
  expect(ride.phase).toBe('holding');
  expect((await lab(page, 'inspect')).ship.anchorVisual).toBe('underwater');
  expect(ride.pose.simTimeSec - start.simTimeSec).toBeCloseTo(120, 6);
  expect(ride.maxRadius).toBeLessThanOrEqual(60);
  expect(ride.pose.speedKn).toBe(0);
  expect(Math.abs(angleDiff(ride.pose.headingDeg, 0))).toBeLessThan(0.1);
  expect(ride.grounded).toBe(false);
  await expect(page.getByTestId('hud-anchor')).toHaveText('Anchored');
  // Head to wind at anchor is not "In irons": the point-of-sail line says where the ship is.
  await expect(page.getByTestId('hud-point-of-sail')).toHaveText('At anchor');
  await button.click();
  await expect(page.getByTestId('hud-anchor')).toHaveText('Weighing anchor');
  await lab(page, 'setAnchor', false);
  await lab(page, 'setHelm', { sails: 'full' });
  await expect(page.getByRole('button', { name: 'Raise sails' })).toBeDisabled();
  await lab(page, 'step', 3);
  expect((await lab(page, 'inspect')).ship).toMatchObject({ anchor: 'weighing', anchorVisual: 'rising' });
  expect((await lab(page, 'step', 1)).sails).toBe('furled');
  expect((await lab(page, 'inspect')).ship.anchorVisual).toBe('stowed');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await lab(page, 'setEnvironment', { windFromDeg: 270 });
  await page.locator('#renderCanvas').press('KeyW');
  const leaving = await lab(page, 'step', 10);
  expect(leaving.speedKn).toBeGreaterThan(2);
  expect(Math.hypot(leaving.x - ride.pose.x, leaving.z - ride.pose.z)).toBeGreaterThan(40);
  expect(leaving.grounded).toBe(false);
  console.info('Cala anchorage', { maxRadius: ride.maxRadius, leavingKn: leaving.speedKn });
});

test('approach land: an opening full-sail passage reaches Cala Velastra in 60–90 seconds', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low' });
  await lab(page, 'setHelm', { sails: 'full', rudder: 0 });
  const result = await page.evaluate(() => {
    const { control, ship } = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const harbour = control.region().places.find((p) => p.id === 'velastra')!;
    let pose = control.pose();
    const start = pose;
    let peak = 0;
    let warningAt = Infinity;
    // The jetty stops the hull without grounding it (a pier is not seabed), so stop on either.
    const stopped = () => pose.grounded || (pose.simTimeSec - start.simTimeSec > 5 && pose.speedKn < 0.5);
    for (let second = 0; second < 100 && !stopped(); second++) {
      const previous = pose;
      pose = control.step(1);
      peak = Math.max(peak, Math.hypot(pose.x - previous.x, pose.z - previous.z));
      if (ship.elevationAhead > -4) warningAt = Math.min(warningAt, pose.simTimeSec);
    }
    return {
      grounded: pose.grounded,
      stopped: stopped(),
      elapsed: pose.simTimeSec - start.simTimeSec,
      peak,
      fromHarbour: Math.hypot(pose.x - harbour.pos.x, pose.z - harbour.pos.z),
      // Velastra's berth (shared/data/economy/settlements.json): the jetty now ends here.
      fromBerth: Math.hypot(pose.x - 125, pose.z - 43),
      warningLead: pose.simTimeSec - warningAt,
    };
  });
  console.info('Default passage to Cala Velastra', result);
  expect(result.stopped).toBe(true);
  expect(result.grounded).toBe(false);
  // The solid jetty intercepts the opening course at its head, beside the berth, before the beach.
  expect(result.fromBerth).toBeLessThan(30);
  expect(result.elapsed).toBeGreaterThanOrEqual(60);
  expect(result.elapsed).toBeLessThanOrEqual(90);
  // With the sailing wind floor the brig reaches its hull speed: 6.4 m/s × the voyage scale 4.3.
  expect(result.peak).toBeGreaterThan(24);
  expect(result.peak).toBeLessThan(27.6);
  expect(result.warningLead).toBeGreaterThanOrEqual(10);
});

test('approach land: shoal warning, never on land, aground, then sail clear', async ({ page }) => {
  await openLab(page, { paused: 1, zoom: 0.35, hour: 15, quality: 'low' });
  const approach = await approachPose(page, 'wild-shore', 700);
  await lab(page, 'setEnvironment', { windFromDeg: (approach.headingDeg + 120) % 360, windKn: 18 });
  await lab(page, 'setHelm', { sails: 'full' });
  await lab(page, 'setPose', {
    x: approach.start.x,
    z: approach.start.z,
    headingDeg: approach.headingDeg,
    speedKn: 11.6,
  });
  const draft = (await lab(page, 'region')).draftM;

  const arrival = await page.evaluate(async (draft) => {
    const hook = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const api = hook.control;
    let firstScrape: number | undefined;
    let firstWarning: number | undefined;
    let maxBow = -Infinity,
      maxCentre = -Infinity,
      pose = api.pose();
    for (let i = 0; i < 720 && !pose.grounded; i++) {
      pose = api.step(1);
      if (hook.ship.scraping) firstScrape ??= pose.simTimeSec;
      const h = (pose.headingDeg * Math.PI) / 180;
      maxBow = Math.max(maxBow, api.elevationAt(pose.x + 15 * Math.sin(h), pose.z + 15 * Math.cos(h)));
      maxCentre = Math.max(maxCentre, pose.elevationM);
      if (!pose.grounded && firstWarning === undefined && hook.ship.elevationAhead > -4) {
        await Promise.resolve();
        if (document.querySelector('.warning')?.textContent?.includes('Shoal water ahead'))
          firstWarning = pose.simTimeSec;
      }
      if (maxBow > -draft + 1e-6) break;
    }
    return {
      pose,
      warningLeadSec: pose.simTimeSec - (firstWarning ?? Infinity),
      maxBow,
      maxCentre,
      scrapeSec: pose.simTimeSec - (firstScrape ?? -Infinity),
      contact: hook.lastContact,
    };
  }, draft);
  expect(arrival.maxBow, 'bow clears the bed along the approach').toBeLessThanOrEqual(-draft + 1e-6);
  expect(arrival.maxCentre).toBeLessThanOrEqual(-draft);
  expect(arrival.warningLeadSec, 'at least a cruising quarter-turn of warning').toBeGreaterThanOrEqual(10);
  console.info('Approach to Wild Shore', { warningLeadSec: arrival.warningLeadSec, scrapeSec: arrival.scrapeSec });
  expect(arrival.pose.grounded).toBe(true);
  expect(arrival.pose.speedKn).toBe(0);
  expect(arrival.scrapeSec).toBeLessThan(10);
  expect(arrival.contact?.kind).toBe('grounding');
  await expect(page.getByText('Aground — turn away from the shore')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('aground.png') });

  const departure = await page.evaluate(async (inbound) => {
    const api = (window as unknown as { __aosLab: LabHook }).__aosLab.control;
    api.setHelm({ rudder: 1 });
    let centredAt: number | undefined;
    let warning = true;
    let changes = 0;
    let pose = api.pose();
    for (let second = 1; second <= 540; second++) {
      pose = api.step(1);
      await Promise.resolve();
      const aground = !!document.querySelector('.warning')?.textContent?.includes('Aground');
      if (aground !== pose.grounded) throw new Error('HUD grounding state disagrees with the sailing model');
      if (warning !== aground) changes++;
      warning = aground;
      const turned = (pose.headingDeg - inbound + 360) % 360;
      if (centredAt === undefined && turned > 160 && turned < 220) {
        api.setHelm({ rudder: 0 });
        centredAt = second;
      }
      if (centredAt !== undefined && second - centredAt === 60) break;
    }
    return { pose, centredAt, changes };
  }, approach.headingDeg);
  expect(departure.centredAt).toBeDefined();
  expect(departure.changes, 'the aground warning clears once during the turn and departure').toBe(1);
  expect(departure.pose.grounded, 'ship can turn away and sail off a lee shore').toBe(false);
  expect(departure.pose.speedKn).toBeGreaterThan(0.5);
});

test.describe('HiDPI chart', () => {
  test.use({ deviceScaleFactor: 2 });

  test('waypoints: click the minimap and the chart; the ship marker shows on both', async ({ page }) => {
    await openLab(page, { paused: 1, quality: 'low' });
    await lab(page, 'setHelm', { sails: 'full' });
    const start = await lab(page, 'pose');

    // Minimap: north up, ship at the centre, 3200 m across (LabHud.vue minimapView).
    const mini = page.locator(MINIMAP);
    const mb = (await mini.boundingBox())!;
    expect(
      await canvasHasColourNear(page, MINIMAP, mb.width / 2, mb.height / 2),
      'player marker at minimap centre',
    ).toBe(true);
    const miniOffset = { x: -Math.round(mb.width * 0.26), y: -Math.round(mb.height * 0.15) };
    await mini.click({ position: { x: mb.width / 2 + miniOffset.x, y: mb.height / 2 + miniOffset.y } });
    const metresPerPx = 3200 / mb.width;
    let s = await labState(page);
    expect(Math.abs(s.ship.waypoint!.x - (start.x + miniOffset.x * metresPerPx))).toBeLessThan(2 * metresPerPx);
    expect(Math.abs(s.ship.waypoint!.z - (start.z - miniOffset.y * metresPerPx))).toBeLessThan(2 * metresPerPx);

    // Chart: opened with the real key, whole region north up (LabHud.vue chartView).
    await page.locator('canvas#renderCanvas').focus();
    await page.keyboard.press('KeyM');
    await expect(page.getByRole('dialog', { name: 'Nautical chart' })).toBeVisible();
    await lab(page, 'nextFrames', 2);
    const region = await lab(page, 'region');
    const chart = page.locator(CHART);
    const cb = (await chart.boundingBox())!;
    const span = Math.max(region.bounds.maxX - region.bounds.minX, region.bounds.maxZ - region.bounds.minZ) * 1.05;
    const centre = {
      x: (region.bounds.minX + region.bounds.maxX) / 2,
      z: (region.bounds.minZ + region.bounds.maxZ) / 2,
    };
    const toCanvas = (p: { x: number; z: number }) => ({
      x: cb.width / 2 + ((p.x - centre.x) * cb.width) / span,
      y: cb.height / 2 - ((p.z - centre.z) * cb.width) / span,
    });
    const shipOnChart = toCanvas(start);
    expect(await canvasHasColourNear(page, CHART, shipOnChart.x, shipOnChart.y), 'player marker on the chart').toBe(
      true,
    );

    const nearIsland = toCanvas({ x: 2220, z: -1390 });
    expect(
      await canvasHasColourNear(page, CHART, nearIsland.x, nearIsland.y, [225, 199, 152], 2),
      'Sorella Grigia land fill at its CSS-pixel projection on a 2× backing canvas',
    ).toBe(true);
    expect(await chart.evaluate((el: HTMLCanvasElement) => el.width / el.getBoundingClientRect().width)).toBeCloseTo(2);

    const target = await openWaterTarget(page, 1000);
    const tc = toCanvas(target);
    await chart.click({ position: { x: tc.x, y: tc.y } });
    s = await labState(page);
    const tolerance = (2 * span) / cb.width;
    expect(Math.abs(s.ship.waypoint!.x - target.x)).toBeLessThan(tolerance);
    expect(Math.abs(s.ship.waypoint!.z - target.z)).toBeLessThan(tolerance);
    await page.screenshot({ path: test.info().outputPath('chart-waypoint.png') });
    await page.keyboard.press('KeyM');
    await expect(page.getByRole('dialog', { name: 'Nautical chart' })).toBeHidden();

    // Sample during the approach, while the pilot still holds the waypoint.
    const d0 = Math.hypot(start.x - target.x, start.z - target.z);
    await lab(page, 'step', 45);
    s = await labState(page);
    expect(s.ship.autopilot, 'autopilot active').not.toBeNull();
    expect(s.ship.autopilot!.distanceM).toBeLessThan(d0 - 150);
    await page.getByRole('button', { name: 'Clear waypoint' }).click();
    expect((await labState(page)).ship).toMatchObject({ waypoint: null, autopilot: null });
  });
});

test('compass: true wind FROM, points of sail, and a fixed rose when the view orbits', async ({ page }) => {
  await openLab(page, { paused: 1, windFrom: 315, windKn: 13, heading: 359.8, quality: 'low' });
  await expect(page.getByTestId('hud-heading')).toHaveText('Heading 000° N');
  await expect(page.getByRole('group', { name: 'Wind from NW · Force 4' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Speed 0.0 knots' })).toBeVisible();
  const geometry = (marker: Locator) =>
    marker.locator('path').evaluate((element) => {
      if (!(element instanceof SVGPathElement)) throw new Error('Expected rendered SVG path');
      const matrix = element.getCTM()!;
      const transform = (x: number, y: number) => new DOMPoint(x, y).matrixTransform(matrix);
      const origin = transform(0, 0);
      const first = element.getPointAtLength(0);
      const shaft = element.getPointAtLength(17);
      const wing = element.getPointAtLength(17.01);
      const head = element.getPointAtLength((17 + element.getTotalLength()) / 2);
      const firstPoint = transform(first.x, first.y);
      const shaftEnd = transform(shaft.x, shaft.y);
      const wingPoint = transform(wing.x, wing.y);
      const tip = transform(head.x, head.y);
      return {
        fromCentre: { x: firstPoint.x - origin.x, y: firstPoint.y - origin.y },
        downShaft: { x: shaftEnd.x - firstPoint.x, y: shaftEnd.y - firstPoint.y },
        downHead: { x: tip.x - wingPoint.x, y: tip.y - wingPoint.y },
      };
    });
  const wind = await geometry(page.getByTestId('compass-wind-arrow'));
  expect(wind.fromCentre.x).toBeLessThan(0);
  expect(wind.fromCentre.y).toBeLessThan(0);
  expect(wind.downShaft.x).toBeGreaterThan(0);
  expect(wind.downShaft.y).toBeGreaterThan(0);
  expect(wind.downShaft.x).toBeCloseTo(wind.downShaft.y);
  expect(wind.downHead.x + wind.downHead.y).toBeGreaterThan(0);
  await expect(page.getByTestId('compass-no-go')).toHaveAttribute('d', /^M 0 0 L/);
  const start = await lab(page, 'pose');
  const tack = page.getByTestId('hud-tack');
  await expect(tack).toHaveText('Port tack');
  for (const [headingDeg, point, side] of [
    [325, 'In irons', 'Port tack'],
    [305, 'In irons', 'Port tack'],
    [270, 'Close-hauled', 'Starboard tack'],
    [0, 'Close-hauled', 'Port tack'],
    [45, 'Beam reach', 'Port tack'],
    [90, 'Broad reach', 'Port tack'],
    [137, 'Running', 'Port tack'],
    [135, 'Running', 'Port tack'],
  ] as const) {
    await lab(page, 'setPose', { x: start.x, z: start.z, headingDeg, speedKn: 4.5 });
    await expect(page.getByTestId('hud-point-of-sail')).toHaveText(point);
    await expect(tack).toHaveText(side);
  }
  await expect(page.getByRole('group', { name: 'Speed 4.5 knots' })).toBeVisible();
  const needle = page.getByTestId('compass-needle');
  const heading = (await geometry(needle)).fromCentre;
  expect(heading.x).toBeGreaterThan(0);
  expect(heading.y).toBeGreaterThan(0);
  expect(heading.x).toBeCloseTo(heading.y);
  await lab(page, 'setOrbit', 110);
  await lab(page, 'step', 0);
  expect((await geometry(needle)).fromCentre).toEqual(heading);

  await lab(page, 'setWaypoint', { x: start.x - 600, z: start.z + 600 });
  await expect(page.getByTestId('hud-waypoint')).toHaveText('0.46 nm · 315° NW');
  const diamond = (await geometry(page.getByTestId('compass-waypoint'))).fromCentre;
  expect(diamond.x).toBeLessThan(0);
  expect(diamond.y).toBeLessThan(0);
  expect(diamond.x).toBeCloseTo(diamond.y);
  // North is 45° away from the wind, outside the 36° no-go sector and inside the close-hauled course.
  await lab(page, 'setWaypoint', { x: start.x, z: start.z + 700 });
  await expect(page.getByText('Waypoint upwind. Tack between 011° NNE and 259° WSW.')).toBeVisible();
});

test('waypoints: click open water in 3D and follow the world marker and chevrons', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'medium', zoom: 0.72, heading: 0, orbit: 0, hour: 18.5 });
  const sea = page.locator('#renderCanvas');
  const size = (await sea.boundingBox())!;
  const clickX = size.width * 0.55;
  const clickY = size.height * 0.4;
  const water = {
    x: Math.round(size.width * 0.47),
    y: Math.round(size.height * 0.43),
    width: Math.round(size.width * 0.12),
    height: Math.round(size.height * 0.27),
  };
  const routePixels = () =>
    page.evaluate(async (area) => {
      const { control } = (window as unknown as { __aosLab: LabHook }).__aosLab;
      const canvas = document.querySelector<HTMLCanvasElement>('#renderCanvas')!;
      const gl = canvas.getContext('webgl2')!;
      // Sample in the frame that just rendered, before the browser discards the drawing buffer.
      await control.nextFrames(1);
      const scaleX = gl.drawingBufferWidth / canvas.clientWidth;
      const scaleY = gl.drawingBufferHeight / canvas.clientHeight;
      const x = Math.round(area.x * scaleX);
      const y = gl.drawingBufferHeight - Math.round((area.y + area.height) * scaleY);
      const width = Math.round(area.width * scaleX);
      const height = Math.round(area.height * scaleY);
      const data = new Uint8Array(width * height * 4);
      gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      let gold = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (Math.abs(data[i]! - 255) + Math.abs(data[i + 1]! - 204) + Math.abs(data[i + 2]! - 120) < 20) gold++;
      }
      return gold;
    }, water);
  const withoutRoute = await routePixels();
  const start = await lab(page, 'pose');

  await sea.click({ position: { x: clickX, y: clickY } });
  const picked = (await labState(page)).ship.waypoint;
  expect(picked).not.toBeNull();
  expect(picked!.x).toBeGreaterThan(start.x);
  expect(picked!.z).toBeGreaterThan(start.z + 60);
  expect(await lab(page, 'elevationAt', picked!.x, picked!.z)).toBeLessThan(-(await lab(page, 'region')).draftM);
  const badge = page.getByTestId('world-waypoint');
  await lab(page, 'nextFrames', 2);
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText(/Waypoint.*nm/);
  const anchor = (await badge.boundingBox())!;
  expect(Math.abs(anchor.x + anchor.width / 2 - clickX)).toBeLessThan(12);
  await lab(page, 'nextFrames', 2);
  expect((await routePixels()) - withoutRoute, 'gold chevrons in the sea below the badge').toBeGreaterThan(5);
  await page.screenshot({ path: test.info().outputPath('sea-waypoint.png') });

  // Even a drag that returns to the start remains an orbit gesture.
  await page.mouse.move(clickX, clickY);
  await page.mouse.down();
  await page.mouse.move(clickX + 80, clickY, { steps: 4 });
  await page.mouse.move(clickX, clickY, { steps: 4 });
  await page.mouse.up();
  expect((await labState(page)).ship.waypoint).toEqual(picked);
  await sea.click({ position: { x: clickX, y: 10 } });
  await expect(
    page.getByRole('region', { name: 'Exploration and waypoint' }).getByText('Choose open water below the horizon.'),
  ).toBeVisible();
  expect((await labState(page)).ship.waypoint).toEqual(picked);

  // The marker follows its world point when the camera rotates, then Escape clears the route.
  const needle = page.getByTestId('compass-needle');
  const rotation = (await needle.getAttribute('transform'))!;
  await lab(page, 'setOrbit', -12);
  await lab(page, 'step', 0);
  await lab(page, 'nextFrames', 2);
  expect(Math.abs((await badge.boundingBox())!.x - anchor.x)).toBeGreaterThan(40);
  await expect(needle).toHaveAttribute('transform', rotation);
  await page.keyboard.press('Escape');
  expect((await labState(page)).ship.waypoint).toBeNull();
  await lab(page, 'nextFrames', 2);
  await expect(badge).toBeHidden();
  await expect(page.getByTestId('compass-waypoint')).toHaveCount(0);
});

test('waypoints: the camera ray rejects a ship and Sorella Grigia in front of water', async ({ page }) => {
  const x = 1700;
  const z = -1390;
  const zoom = 0.35;
  await openLab(page, { x, z, zoom, heading: 90, paused: 1, quality: 'low' });
  const canvas = page.locator('#renderCanvas');
  const box = (await canvas.boundingBox())!;
  const camera = await lab(page, 'camera');
  const sin = Math.sin(camera.betaRad);
  const cos = Math.cos(camera.betaRad);
  const eyeX = x - camera.radiusM * sin;
  const eyeY = camera.targetY + camera.radiusM * cos;
  // At heading east, points sharing the ship's northing project onto the centre column.
  const screenY = (east: number, height: number) => {
    const dx = east - eyeX;
    const dy = height - eyeY;
    const perspectiveY = (dx * cos + dy * sin) / ((dx * sin - dy * cos) * Math.tan(0.4));
    return (box.height * (1 - perspectiveY)) / 2;
  };
  const pick = (east: number, height: number, append = false) =>
    canvas.click({
      position: { x: box.width / 2, y: screenY(east, height) },
      modifiers: append ? ['Shift'] : [],
    });
  const notice = page
    .getByRole('region', { name: 'Exploration and waypoint' })
    .getByRole('status')
    .filter({ hasText: 'Choose open water clear of land and ships.' });
  await expect(notice).toBeHidden();

  await pick(1950, 0);
  const water = (await labState(page)).ship.waypoint!;
  expect(water.x).toBeGreaterThan(1935);
  expect(water.x).toBeLessThan(1965);
  expect(Math.abs(water.z - z)).toBeLessThan(5);

  await pick(x, 1);
  await expect(notice).toBeVisible();
  expect((await labState(page)).ship.waypoint).toEqual(water);

  await pick(1950, 0);
  await expect(notice).toBeHidden();

  const behindIsland = 3000;
  const rayHeight = (eyeY * (behindIsland - 2300)) / (behindIsland - eyeX);
  expect(await lab(page, 'elevationAt', behindIsland, z)).toBeLessThan(-10);
  expect(await lab(page, 'elevationAt', 2300, z)).toBeGreaterThan(rayHeight + 10);
  await pick(behindIsland, 0);
  await expect(notice).toBeVisible();
  expect((await labState(page)).ship.waypoint).toEqual(water);
  await expect(notice).toBeHidden({ timeout: 8000 });

  await pick(1880, 0, true);
  const route = (await lab(page, 'route'))!;
  expect(route.stops).toHaveLength(2);
  expect(route.stops[0]).toEqual(water);
  expect(route.stops[1]!.x).toBeGreaterThan(1865);
  expect(route.stops[1]!.x).toBeLessThan(1895);
  await pick(1950, 0);
  expect(await lab(page, 'route')).toBeNull();
});

test('chart: pan by dragging, zoom by button and set waypoints by keyboard', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low' });
  const start = await lab(page, 'pose');
  const mini = page.locator(MINIMAP);
  await page.getByRole('button', { name: 'Zoom minimap in' }).click();
  await mini.focus();
  expect(await mini.evaluate((element) => getComputedStyle(element).borderRadius)).toBe('50%');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  const picked = (await labState(page)).ship.waypoint;
  expect(picked?.x).toBeCloseTo(start.x - 160, 1);
  expect(picked?.z).toBeCloseTo(start.z, 1);

  const chartButton = page.getByRole('button', { name: 'Chart M' });
  await chartButton.click();
  const dialog = page.getByRole('dialog', { name: 'Nautical chart' });
  const chart = page.locator(CHART);
  const zoomScale = dialog.locator('.chart-scale');
  const previousScale = await zoomScale.textContent();
  await page.getByRole('button', { name: 'Zoom chart in' }).click();
  await page.getByRole('button', { name: 'Find ship' }).click();
  const box = (await chart.boundingBox())!;
  const bounds = (await lab(page, 'region')).bounds;
  const span = Math.max(bounds.maxZ - bounds.minZ, bounds.maxX - bounds.minX) * 1.05 * 0.8;
  await chart.focus();
  await page.keyboard.press('Enter');
  const tooClose = dialog.getByText('Choose a waypoint farther from the ship.');
  await expect(tooClose).toBeVisible();
  await expect(zoomScale).not.toHaveText(previousScale!);

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2 - 42, { steps: 4 });
  // A release may arrive without a click. A subsequent hover must leave the dragged centre alone.
  await chart.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 0 });
  await page.mouse.move(box.x + box.width / 2 + 135, box.y + box.height / 2 - 70);
  await page.mouse.up();
  await page.mouse.move(box.x + box.width / 2 + 145, box.y + box.height / 2 - 76);
  expect((await labState(page)).ship.waypoint).toEqual(picked);
  await page.keyboard.press('Enter');
  const panned = (await labState(page)).ship.waypoint!;
  const metresPerPixel = span / box.width;
  expect(Math.abs(panned.x - (start.x - 100 * metresPerPixel))).toBeLessThan(2 * metresPerPixel);
  expect(Math.abs(panned.z - (start.z - 42 * metresPerPixel))).toBeLessThan(2 * metresPerPixel);
  await expect(tooClose).toBeHidden();

  await page.getByRole('button', { name: 'Find ship' }).click();
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  const next = (await labState(page)).ship.waypoint;
  expect(next?.x).toBeCloseTo(start.x - 0.13 * span, 1);
  expect(next?.z).toBeCloseTo(start.z, 1);
  await page.getByRole('button', { name: 'Fit region' }).click();
  await chart.focus();
  await page.keyboard.press('Enter');
  const centre = { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 };
  expect((await labState(page)).ship.waypoint).toEqual(centre);

  const chartNotice = page.getByTestId('chart').getByRole('status', { includeHidden: true });
  await page.getByRole('button', { name: 'Find ship' }).click();
  await chart.focus();
  await page.keyboard.press('Enter');
  await expect(chartNotice).toHaveText('Choose a waypoint farther from the ship.');
  await page.keyboard.press('Escape');
  await expect(chartButton).toBeFocused();
  await expect(chartNotice).toHaveText('');

  await page.evaluate(() => {
    const state = (window as unknown as { __aosLab: LabHook }).__aosLab;
    state.chart = { ...state.chart!, bounds: { minX: -2600, maxX: 1300, minZ: -3000, maxZ: 0 } };
  });
  await chartButton.click();
  await chart.focus();
  await page.keyboard.press('Enter');
  expect((await labState(page)).ship.waypoint).toEqual({ x: -650, z: -1500 });
});

test('helm controls and help work on a phone at enlarged interface scale', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await openLab(page, { paused: 1, quality: 'low', sails: 'furled' });
  await page.getByRole('button', { name: 'Raise sails' }).click();
  await expect(page.getByText('Sails reefed')).toBeVisible();
  await page.getByRole('button', { name: 'Raise sails' }).click();
  await expect(page.getByText('Full sail')).toBeVisible();
  await page.getByRole('button', { name: 'Lower sails' }).click();
  await expect(page.getByText('Sails reefed')).toBeVisible();
  const steer = page.getByRole('button', { name: 'Steer starboard' });
  const before = (await lab(page, 'pose')).headingDeg;
  await steer.focus();
  await page.keyboard.down('Space');
  const turned = await lab(page, 'step', 10);
  await page.keyboard.up('Space');
  expect(angleDiff(before, turned.headingDeg)).toBeGreaterThan(3);

  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  const help = page.getByRole('dialog', { name: 'Sailing help and settings' });
  await expect(help).toBeVisible();
  const scale = help.getByLabel('Interface scale');
  await scale.selectOption('130');
  await scale.focus();
  await page.keyboard.press('Escape');
  await expect(help).toBeVisible();
  await help.getByRole('button', { name: 'Close' }).focus();
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
});

test('layout: long wind text and chart scale fit at 130% on desktop and phone', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', windFrom: 335, windKn: 45 });
  await page.getByRole('button', { name: 'Help' }).click();
  const help = page.getByRole('dialog', { name: 'Sailing help and settings' });
  await help.getByLabel('Interface scale').selectOption('130');
  await help.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('hud-wind')).toHaveText('Wind NNW · Force 9');
  for (const [width, height] of [
    [1024, 768],
    [1150, 720],
    [390, 844],
    [320, 680],
  ] as const) {
    await page.setViewportSize({ width, height });
    const layout = await page.evaluate(() => {
      const panels = Array.from(document.querySelectorAll('.tracker, .hud-actions, .navigation, .helm, .minimap'));
      return {
        outsideViewport: panels
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight;
          })
          .map((el) => el.className),
        overlapping: panels
          .filter((el, i) => {
            const a = el.getBoundingClientRect();
            return panels.slice(i + 1).some((other) => {
              const b = other.getBoundingClientRect();
              return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
            });
          })
          .map((el) => el.className),
        overflowing: Array.from(document.querySelectorAll('.navigation, .helm button'))
          .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
          .map((el) => el.textContent?.trim()),
      };
    });
    expect(layout, `${width}×${height}`).toEqual({ outsideViewport: [], overlapping: [], overflowing: [] });
    if (width <= 390)
      await expect(page.getByRole('button', { name: 'Steer starboard' })).toHaveText(/Stbd/, { useInnerText: true });
    await page.getByRole('button', { name: /^Chart/ }).click();
    const chart = page.getByRole('dialog', { name: 'Nautical chart' });
    const scale = chart.locator('.chart-scale');
    const [label, bar] = await Promise.all([
      scale.locator('span').first().boundingBox(),
      scale.locator('.chart-scale-bar').boundingBox(),
    ]);
    const map = (await chart.locator('canvas').boundingBox())!;
    expect(label!.x).toBeGreaterThanOrEqual(map.x);
    expect(label!.x + label!.width).toBeLessThanOrEqual(map.x + map.width);
    expect(label!.y + label!.height).toBeLessThanOrEqual(bar!.y + 1);
    expect(bar!.width).toBeLessThan(map.width / 4 + 1);
    await chart.getByRole('button', { name: /^Close/ }).click();
    if (width <= 390)
      await page.screenshot({ path: test.info().outputPath(`navigation-${width}x${height}-scaled.png`) });
  }
});

test('keyboard: visible modals gate shortcuts and form controls keep their Escape', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low' });
  const sea = page.locator('#renderCanvas');
  await sea.press('KeyM');
  const chart = page.getByRole('dialog', { name: 'Nautical chart' });
  await expect(chart).toBeVisible();
  await page.keyboard.press('F3');
  await page.keyboard.press('Backquote');
  expect((await labState(page)).ui.diagnosticsOpen).toBe(false);
  await page.keyboard.press('Escape');
  await expect(chart).toBeHidden();

  const start = await lab(page, 'pose');
  const waypoint = { x: start.x - 360, z: start.z };
  await lab(page, 'setWaypoint', waypoint);
  await sea.press('F3');
  await expect(page.getByRole('complementary', { name: 'Diagnostics' })).toBeVisible();
  await page.getByTestId('diag-quality').press('Escape');
  await page.getByTestId('diag-ambient').press('Escape');
  expect((await labState(page)).ship.waypoint).toEqual(waypoint);

  await lab(page, 'showHud', false);
  await sea.press('KeyM');
  await sea.press('Shift+Slash');
  expect((await labState(page)).ui).toMatchObject({ chartOpen: false, helpOpen: false });
  await sea.press('KeyW');
  await lab(page, 'nextFrames', 2);
  await expect.poll(async () => (await labState(page)).ship.sails).toBe('full');
});

test('quality presets never change horizontal motion', async ({ page }) => {
  await openLab(page, { paused: 1 });
  const start = await lab(page, 'resetShip');
  const sail = async (first: string, second: string) => {
    // Rewind the forecast and NPCs too. A saved voyage resumes on its own simulation clock.
    await openLab(page, { paused: 1, t: 0 });
    await lab(page, 'setPose', { x: start.x, z: start.z, headingDeg: start.headingDeg, speedKn: 0 });
    await lab(page, 'setHelm', { sails: 'full', rudder: 0.3 });
    await lab(page, 'setQuality', first);
    await expect.poll(async () => (await lab(page, 'inspect')).waterQuality, { timeout: 30000 }).toBe(first);
    await lab(page, 'nextFrames', 2);
    await lab(page, 'step', 40);
    await lab(page, 'setQuality', second);
    await expect.poll(async () => (await lab(page, 'inspect')).waterQuality, { timeout: 30000 }).toBe(second);
    await lab(page, 'nextFrames', 2);
    const p = await lab(page, 'step', 40);
    return { x: p.x, z: p.z, headingDeg: p.headingDeg, speedKn: p.speedKn };
  };
  const low = await sail('low', 'low');
  const mixed = await sail('high', 'medium');
  const medium = await sail('medium', 'high');
  expect(Math.hypot(low.x - start.x, low.z - start.z), 'the ship actually moved').toBeGreaterThan(50);
  expect(mixed).toEqual(low);
  expect(medium).toEqual(low);

  // The presets really differ in rendering (hardware scaling).
  await lab(page, 'setQuality', 'low');
  await lab(page, 'nextFrames', 2);
  const lowWidth = (await lab(page, 'profile')).display.renderWidth;
  await lab(page, 'setQuality', 'medium');
  await lab(page, 'nextFrames', 2);
  const mediumWidth = (await lab(page, 'profile')).display.renderWidth;
  expect(lowWidth).toBeLessThan(mediumWidth);
});

test('reduced motion: OS preference, URL override and the diagnostics toggle', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openLab(page);
  expect((await lab(page, 'camera')).reducedMotion).toBe(true);
  await expect(page.locator('.hud')).toHaveClass(/reduced/);

  await openLab(page, { reducedMotion: 0 });
  expect((await lab(page, 'camera')).reducedMotion, 'URL overrides the OS preference').toBe(false);

  await lab(page, 'openDiagnostics', true);
  await page.getByTestId('diag-reduced-motion').check();
  expect((await lab(page, 'camera')).reducedMotion).toBe(true);
  expect((await labState(page)).reducedMotion).toBe(true);
  await expect(page.locator('.hud')).toHaveClass(/reduced/);
});

test('weather and time of day from the diagnostics panel change the scene', async ({ page }) => {
  await openLab(page, { paused: 1, diag: 1, hour: 12, sea: 'calm', zoom: 0.4 });
  const canvasShot = async (): Promise<Buffer> => {
    await lab(page, 'showHud', false);
    await lab(page, 'nextFrames', 3);
    const png = await page.locator('canvas#renderCanvas').screenshot();
    await lab(page, 'showHud', true);
    await lab(page, 'nextFrames', 1);
    return png;
  };
  const noon = await canvasShot();

  await page.getByTestId('diag-hour').fill('0');
  expect((await labState(page)).environment.timeOfDayHours).toBe(0);
  const night = await canvasShot();
  const [lNoon, lNight] = [await meanLuminance(page, noon), await meanLuminance(page, night)];
  test
    .info()
    .annotations.push({ type: 'luminance', description: `noon ${lNoon.toFixed(1)}, night ${lNight.toFixed(1)}` });
  expect(lNight, 'night is darker than noon').toBeLessThan(lNoon * 0.7);

  await page.getByTestId('diag-hour').fill('12');
  await page.getByTestId('diag-sea').selectOption('storm');
  await page.getByTestId('diag-wind-speed').fill('20');
  await page.getByTestId('diag-wind-from').fill('200');
  const s = await labState(page);
  expect(s.environment.seaState).toBe('storm');
  expect(s.environment.wind.speedMs).toBe(20);
  expect((s.environment.wind.fromRad * 180) / Math.PI).toBeCloseTo(200, 6);
  const storm = await canvasShot();
  const diff = await imageDifference(page, noon, storm);
  test.info().annotations.push({ type: 'storm-vs-calm', description: `mean abs diff ${diff.toFixed(2)}` });
  expect(diff, 'storm looks different from a calm noon').toBeGreaterThan(2);
});

test('profile export: diagnostics downloads a complete profile JSON', async ({ page }) => {
  await openLab(page, { diag: 1, quality: 'low' });
  await page.getByTestId('profile-reset').click();
  await lab(page, 'nextFrames', 30);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30_000 }),
    page.getByTestId('profile-download').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^aos-lab-profile-low-.*\.json$/);
  const profile = JSON.parse(await readFile(await download.path(), 'utf8')) as LabProfile;
  expect(profile.schema).toBe('aos-lab-profile/1');
  expect(profile.settings.quality).toBe('low');
  expect(profile.gpu.renderer).not.toBe('');
  expect(profile.frames.session.samples).toBeGreaterThanOrEqual(30);
  expect(profile.frames.session.p99).toBeGreaterThanOrEqual(profile.frames.session.p50);
  expect(profile.display.renderWidth).toBeGreaterThan(0);
  expect(profile.manual).toEqual({ cpu: '', gpu: '', os: '', browserVersion: '', notes: '' });
  await page.getByTestId('profile-copy').click();
  await expect(page.locator('.profile-status')).toHaveText(/copied|Clipboard unavailable/);
});

test('sound: every recording decodes, loads after the first gesture and is credited', async ({ page }) => {
  await openLab(page, { diag: 1, quality: 'low' });

  // Decode every manifest file with an OfflineAudioContext: no audio device needed.
  const files = SAILING_SOUNDS.map((s) => s.file);
  const decoded = await page.evaluate(async (names) => {
    const ctx = new OfflineAudioContext(2, 44100, 44100);
    const out: { file: string; status: number; duration: number; peak: number; error?: string }[] = [];
    for (const file of names) {
      const r = await fetch(`./assets/audio/${file}`);
      try {
        const b = await ctx.decodeAudioData(await r.arrayBuffer());
        let peak = 0;
        for (let c = 0; c < b.numberOfChannels; c++) {
          for (const v of b.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
        }
        out.push({ file, status: r.status, duration: b.duration, peak });
      } catch (e) {
        out.push({ file, status: r.status, duration: 0, peak: 0, error: String(e) });
      }
    }
    return out;
  }, files);
  for (const d of decoded) {
    const s = SAILING_SOUNDS.find((x) => x.file === d.file)!;
    expect(d.status, d.file).toBe(200);
    expect(d.error, d.file).toBeUndefined();
    expect(d.peak, `${d.file} is not silent`).toBeGreaterThan(0.02);
    expect(d.peak, `${d.file} does not clip`).toBeLessThanOrEqual(1);
    if (s.seamSec && s.trim) {
      // Loop length = trimmed span minus the seam folded into the head (MP3 padding: < 0.1 s).
      expect(Math.abs(d.duration - (s.trim.duration - s.seamSec)), d.file).toBeLessThan(0.1);
    } else {
      expect(d.duration, d.file).toBeGreaterThan(0.3);
    }
  }
  test.info().annotations.push({
    type: 'decoded',
    description: decoded.map((d) => `${d.file} ${d.duration.toFixed(2)} s peak ${d.peak.toFixed(2)}`).join(', '),
  });

  // The first gesture starts sound and loads the recordings (synth fallback until then).
  await expect(page.getByTestId('diag-audio')).toContainText('starts with your first click');
  await page.getByTestId('diag-ambient').focus();
  await page.keyboard.press('ArrowLeft');
  await expect
    .poll(async () => (await labState(page)).audio.recordings, { timeout: 30_000 })
    .toMatch(/^(ready|partial|failed)$/);
  const audio = (await labState(page)).audio;
  expect(audio.recordings).toBe('ready');
  expect(audio.loaded).toBe(SAILING_SOUNDS.length);
  expect(audio.ambient).toBeCloseTo(0.95, 5);

  // Credits: one dialog generated from the manifest, every file listed with its source link.
  await page.getByRole('button', { name: 'Help' }).click();
  const creditsButton = page.getByTestId('sound-credits-open');
  await creditsButton.click();
  const dialog = page.getByTestId('sound-credits');
  await expect(dialog).toBeVisible();
  for (const s of SAILING_SOUNDS) await expect(dialog).toContainText(s.file);
  // The tuna boil's churn and splashes are in the set, decoded above and credited to their recordists.
  const boilFiles = ['boil.mp3', 'fish-splash-1.mp3', 'fish-splash-2.mp3', 'fish-splash-3.mp3'];
  for (const file of boilFiles) {
    expect(decoded.find((d) => d.file === file)?.duration, file).toBeGreaterThan(1);
    await expect(dialog.locator('code', { hasText: file })).toHaveCount(1);
  }
  for (const recordist of ['adviseme333', 'paulprit']) await expect(dialog).toContainText(recordist);
  for (const id of ['679403', '507092', '507091', '507094'])
    await expect(dialog.locator(`a[href$="/sounds/${id}/"]`)).toHaveCount(1);
  await expect(dialog).toContainText('Eldritch Grim');
  const links = await dialog.locator('a[href^="https://freesound.org/"],a[href^="https://opengameart.org/"]').count();
  expect(links).toBe(new Set(SAILING_SOUNDS.map((s) => s.source)).size);
  const start = await lab(page, 'pose');
  const waypoint = { x: start.x - 360, z: start.z };
  await lab(page, 'setWaypoint', waypoint);
  const sails = (await labState(page)).ship.sails;
  await page.keyboard.press('KeyS');
  await page.mouse.click(970, 330);
  const blocked = await labState(page);
  expect(blocked.ship.waypoint).toEqual(waypoint);
  expect(blocked.ship.sails).toBe(sails);

  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  await expect(creditsButton).toBeFocused();
  await creditsButton.click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(creditsButton).toBeFocused();

  // Exercise the gesture-started effects bus, including the stop at the end of the heave.
  const tackle = await page.evaluate(async () => {
    const { control } = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const proto = AudioBufferSourceNode.prototype;
    const originalStart = proto.start,
      originalStop = proto.stop;
    const played: { duration: number; loop: boolean }[] = [];
    let stoppedLoop = false;
    proto.start = function (...args) {
      if (this.buffer) played.push({ duration: this.buffer.duration, loop: this.loop });
      originalStart.apply(this, args);
    };
    proto.stop = function (...args) {
      stoppedLoop ||= this.loop;
      originalStop.apply(this, args);
    };
    try {
      control.setPose({ x: 0, z: -180, headingDeg: 0 });
      control.setAnchor(true);
      control.step(0.7);
      control.setAnchor(false);
      control.step(4);
      control.row(true);
      // Sweeps take about five seconds to run out before the first stroke sounds.
      for (let i = 0; i < 30; i++) {
        control.step(0.35);
        await control.nextFrames(1);
      }
      control.row(false);
      return { played, stoppedLoop };
    } finally {
      proto.start = originalStart;
      proto.stop = originalStop;
    }
  });
  for (const file of ['anchor-run.mp3', 'anchor-splash.mp3', 'windlass.mp3', 'oar-stroke.mp3']) {
    const reference = decoded.find((d) => d.file === file)!;
    expect(
      tackle.played.some(
        (p) => Math.abs(p.duration - reference.duration) < 0.01 && p.loop === (file === 'windlass.mp3'),
      ),
      file,
    ).toBe(true);
  }
  expect(tackle.stoppedLoop).toBe(true);
});

test('sound fallback: undecodable recordings leave the synthesised voices and no error', async ({ page }) => {
  // Serve garbage for every recording: fetch succeeds, decodeAudioData rejects.
  await page.route('**/assets/audio/*.mp3', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/mpeg', body: 'not audio' }),
  );
  const warnings: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'warning' && m.text().includes('sea audio')) warnings.push(m.text());
  });
  await openLab(page, { diag: 1, quality: 'low' });
  await page.getByTestId('diag-effects').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await labState(page)).audio.recordings, { timeout: 30_000 }).toBe('failed');
  await expect(page.getByTestId('diag-audio')).toContainText('synthesised fallback');
  expect(warnings.length).toBe(SAILING_SOUNDS.length);
  // The lab keeps running: simulation advances and frames render.
  await lab(page, 'step', 5);
  await lab(page, 'nextFrames', 3);
});

test('traffic contact: meet the trader bow to bow', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', sails: 'full' });
  const npc = (await labState(page)).traffic[0]!;
  const dx = Math.sin(npc.headingRad),
    dz = Math.cos(npc.headingRad);
  await lab(page, 'setPose', {
    x: npc.pos.x + dx * 45,
    z: npc.pos.z + dz * 45,
    headingDeg: ((npc.headingRad * 180) / Math.PI + 540) % 360,
    speedKn: 10,
  });
  const pose = await lab(page, 'step', 3);
  const event = (await labState(page)).lastContact;
  expect(event).toMatchObject({ kind: 'collision', otherId: npc.id });
  await expect(page.getByText('Contact with another ship')).toBeVisible();
  expect(pose.speedKn).toBeLessThan(3);
  expect(pose.grounded).toBe(false);
});

test('shallow water reduces speed with the same wind, heading and initial way', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', sails: 'full', windKn: 15 });
  const a = await approachPose(page, 'wild-shore', 700);
  const heading = (a.headingDeg + 180) % 360,
    r = (heading * Math.PI) / 180;
  await lab(page, 'setEnvironment', { windFromDeg: (heading + 90) % 360 });
  const draft = (await lab(page, 'region')).draftM;
  let found = false;
  for (let offset = 16; offset < 180; offset += 2) {
    const x = a.landfall.x + Math.sin(r) * offset,
      z = a.landfall.z + Math.cos(r) * offset;
    const sternDepth = -(await lab(page, 'elevationAt', x - 15 * Math.sin(r), z - 15 * Math.cos(r)));
    if (sternDepth < draft + 0.3 || sternDepth > draft + 2) continue;
    // A quay or pier is solid but not terrain: setPose refuses a hull on it, so look further.
    const placed = await page.evaluate(
      (pose) => {
        try {
          (window as unknown as { __aosLab: LabHook }).__aosLab.control.setPose(pose);
          return true;
        } catch (e) {
          if (e instanceof RangeError) return false;
          throw e;
        }
      },
      { x, z, headingDeg: heading, speedKn: 5 },
    );
    if (!placed) continue;
    found = true;
    break;
  }
  expect(found).toBe(true);
  const shallow = await lab(page, 'step', 4);
  expect(shallow.grounded).toBe(false);
  await lab(page, 'setPose', { x: a.start.x, z: a.start.z, headingDeg: heading, speedKn: 5 });
  const deep = await lab(page, 'step', 4);
  expect(deep.speedKn - shallow.speedKn).toBeGreaterThan(0.1);
});

test('traffic uses loaded draft at the rendered waterline on every NPC', async ({ page }) => {
  const run = async (load: number) => {
    await openLab(page, { trafficLoad: load, sea: 'calm', windKn: 0, quality: 'low', paused: 1, t: 40 });
    // A zero-step refresh reads the applied Babylon transforms on the same stationary frame.
    await lab(page, 'step', 0);
    const initial = (await labState(page)).traffic;
    const acceleration: number[] = [];
    for (const vessel of initial.slice(0, 2)) {
      const before = (await labState(page)).traffic.find((v) => v.id === vessel.id)!;
      await lab(page, 'setEnvironment', {
        windFromDeg: ((before.headingRad * 180) / Math.PI + 450) % 360,
        windKn: 23.33,
      });
      await lab(page, 'step', 3);
      const after = (await labState(page)).traffic.find((v) => v.id === vessel.id)!;
      acceleration.push(after.speedMs - before.speedMs);
    }
    return { initial, acceleration };
  };
  const empty = await run(0),
    full = await run(1);
  expect(empty.initial).toHaveLength(4);
  for (let i = 0; i < 2; i++) {
    expect(empty.acceleration[i]!).toBeGreaterThan(0);
    expect(full.acceleration[i]!).toBeLessThan(empty.acceleration[i]!);
  }
  for (const a of empty.initial) {
    const b = full.initial.find((v) => v.id === a.id)!;
    expect(a.pos).toEqual(b.pos);
    const draftChange = a.id.startsWith('lateen-coaster') ? 0.6 : 0.7;
    expect(b.draftM - a.draftM).toBeCloseTo(draftChange, 6);
    expect(a.heaveM - b.heaveM).toBeCloseTo(draftChange, 6);
  }
});
