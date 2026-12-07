// Ocean-lab journey recipes (`make journeys`). Each test is one journey in
// .claude/skills/ocean-lab-verify/journeys/ and fails on any console error.
// Software WebGL: correctness only, never frame-time evidence.
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import type { LabProfile } from '../apps/ocean-lab/src/profile';
import {
  approachPose,
  canvasHasColourNear,
  expect,
  imageDifference,
  lab,
  labState,
  meanLuminance,
  openLab,
  test,
  type LabHook,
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

test('approach land: shoal warning, never on land, aground, then sail clear', async ({ page }) => {
  await openLab(page, { paused: 1, zoom: 0.35, hour: 15, quality: 'low' });
  const approach = await approachPose(page, 'wild-shore', 700);
  await lab(page, 'setHelm', { sails: 'full' });
  await lab(page, 'setPose', { x: approach.start.x, z: approach.start.z, headingDeg: approach.headingDeg, speedKn: 5 });
  const draft = (await lab(page, 'region')).draftM;

  let sawShoal = false;
  let pose = await lab(page, 'pose');
  for (let i = 0; i < 200 && !pose.grounded; i++) {
    pose = await lab(page, 'step', 2);
    expect(pose.elevationM, 'the ship never stands on land or in water shallower than its draft').toBeLessThanOrEqual(
      -draft,
    );
    const warning = (await page.locator('.warning').allTextContents()).join(' ');
    if (warning.includes('Shoal water ahead')) sawShoal = true;
  }
  expect(sawShoal, '"Shoal water ahead" shown before grounding').toBe(true);
  expect(pose.grounded, 'ship grounds instead of sailing onto land').toBe(true);
  expect(pose.speedKn).toBe(0);
  await expect(page.getByText('Aground — turn away from the shore')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('aground.png') });

  // Hard to starboard: the ship pivots slowly while aground, then sails clear.
  await lab(page, 'setHelm', { rudder: 1 });
  for (let i = 0; i < 20 && pose.grounded; i++) pose = await lab(page, 'step', 30);
  await lab(page, 'setHelm', { rudder: 0 });
  pose = await lab(page, 'step', 60);
  expect(pose.grounded, 'ship can turn away and sail off a lee shore').toBe(false);
  expect(pose.speedKn).toBeGreaterThan(0.5);
});

test('waypoints: click the minimap and the chart; the ship marker shows on both', async ({ page }) => {
  await openLab(page, { paused: 1 });
  const start = await lab(page, 'pose');

  // Minimap: north up, ship at the centre, 3200 m across (LabHud.vue minimapView).
  const mini = page.locator(MINIMAP);
  const mb = (await mini.boundingBox())!;
  expect(await canvasHasColourNear(page, MINIMAP, mb.width / 2, mb.height / 2), 'player marker at minimap centre').toBe(
    true,
  );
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
  const region = await lab(page, 'region');
  const chart = page.locator(CHART);
  const cb = (await chart.boundingBox())!;
  const span = Math.max(region.bounds.maxX - region.bounds.minX, region.bounds.maxZ - region.bounds.minZ) * 1.05;
  const centre = { x: (region.bounds.minX + region.bounds.maxX) / 2, z: (region.bounds.minZ + region.bounds.maxZ) / 2 };
  const toCanvas = (p: { x: number; z: number }) => ({
    x: cb.width / 2 + ((p.x - centre.x) * cb.width) / span,
    y: cb.height / 2 - ((p.z - centre.z) * cb.width) / span,
  });
  await lab(page, 'nextFrames', 2);
  const shipOnChart = toCanvas(start);
  expect(await canvasHasColourNear(page, CHART, shipOnChart.x, shipOnChart.y), 'player marker on the chart').toBe(true);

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

  // The autopilot steers towards the chart waypoint.
  await lab(page, 'setHelm', { sails: 'full' });
  const d0 = Math.hypot(start.x - target.x, start.z - target.z);
  await lab(page, 'step', 180);
  s = await labState(page);
  expect(s.ship.autopilot, 'autopilot active').not.toBeNull();
  expect(s.ship.autopilot!.distanceM).toBeLessThan(d0 - 150);
});

test('compass: true wind FROM, points of sail, and a fixed rose when the view orbits', async ({ page }) => {
  await openLab(page, { paused: 1, windFrom: 315, windKn: 13, heading: 359.8, quality: 'low' });
  await expect(page.getByTestId('hud-heading')).toHaveText('Heading 000° N');
  await expect(page.getByRole('group', { name: 'Wind from NW · Force 4' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Speed 0.0 knots' })).toBeVisible();
  const windArrow = page.getByTestId('compass-wind-arrow');
  const angleOf = (rotation: string | null): number => Number(rotation?.slice(7, -1));
  expect(angleOf(await windArrow.getAttribute('transform'))).toBeCloseTo(135);
  await expect(page.getByTestId('compass-no-go')).toHaveAttribute('d', /^M 0 0 L/);
  const start = await lab(page, 'pose');
  for (const [headingDeg, text] of [
    [305, 'In irons'],
    [0, 'Close-hauled'],
    [45, 'Beam reach'],
    [90, 'Broad reach'],
    [135, 'Running'],
  ] as const) {
    await lab(page, 'setPose', { x: start.x, z: start.z, headingDeg, speedKn: 4.5 });
    await expect(page.getByTestId('hud-point-of-sail')).toHaveText(text);
  }
  await expect(page.getByRole('group', { name: 'Speed 4.5 knots' })).toBeVisible();
  const needle = page.getByTestId('compass-needle');
  const shipRotation = await needle.getAttribute('transform');
  await lab(page, 'setOrbit', 110);
  await lab(page, 'nextFrames', 3);
  expect(await needle.getAttribute('transform')).toBe(shipRotation);

  await lab(page, 'setWaypoint', { x: start.x - 600, z: start.z + 600 });
  await expect(page.getByTestId('hud-waypoint')).toHaveText('0.46 nm · 315° NW');
  expect(angleOf(await page.getByTestId('compass-waypoint').getAttribute('transform'))).toBeCloseTo(-45);
  await expect(page.getByText('Waypoint upwind. Tack between 359° N and 271° W.')).toBeVisible();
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
  const routePixels = async (): Promise<number> => {
    const screenshot = await page.screenshot({ clip: water });
    return page.evaluate(async (png) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let gold = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i]! > 200 && data[i + 1]! > 130 && data[i + 1]! - data[i + 2]! > 45) gold++;
      }
      return gold;
    }, screenshot.toString('base64'));
  };
  const withoutRoute = await routePixels();
  const start = await lab(page, 'pose');

  await sea.click({ position: { x: clickX, y: clickY } });
  const picked = (await labState(page)).ship.waypoint;
  expect(picked).not.toBeNull();
  expect(picked!.x).toBeGreaterThan(start.x);
  expect(picked!.z).toBeGreaterThan(start.z + 60);
  expect(await lab(page, 'elevationAt', picked!.x, picked!.z)).toBeLessThan(-(await lab(page, 'region')).draftM);
  const badge = page.getByTestId('world-waypoint');
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText(/Waypoint.*nm/);
  const anchor = (await badge.boundingBox())!;
  expect(Math.abs(anchor.x + anchor.width / 2 - clickX)).toBeLessThan(12);
  await lab(page, 'nextFrames', 3);
  const withRoute = await routePixels();
  await page.screenshot({ path: test.info().outputPath('sea-waypoint.png') });
  expect(withRoute - withoutRoute, 'gold chevrons in the sea below the badge').toBeGreaterThan(12);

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
  await lab(page, 'nextFrames', 3);
  const moved = (await badge.boundingBox())!;
  expect(Math.abs(moved.x - anchor.x)).toBeGreaterThan(40);
  await expect(needle).toHaveAttribute('transform', rotation);
  await page.keyboard.press('Escape');
  await expect(badge).toBeHidden();
  await expect(page.getByTestId('compass-waypoint')).toHaveCount(0);
});

test('chart: pan by dragging, zoom by button and set waypoints by keyboard', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low' });
  const start = await lab(page, 'pose');
  const mini = page.locator(MINIMAP);
  await page.getByRole('button', { name: 'Zoom minimap in' }).click();
  await lab(page, 'nextFrames', 3);
  await mini.focus();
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
  await expect(zoomScale).not.toHaveText(previousScale!);
  await page.getByRole('button', { name: 'Find ship' }).click();
  await lab(page, 'nextFrames', 3);
  const box = (await chart.boundingBox())!;
  const bounds = (await lab(page, 'region')).bounds;
  const span = Math.max(bounds.maxZ - bounds.minZ, bounds.maxX - bounds.minX) * 1.05 * 0.8;
  await chart.focus();
  await page.keyboard.press('Enter');
  const tooClose = dialog.getByText('Choose a waypoint farther from the ship.');
  await expect(tooClose).toBeVisible();

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2 - 42, { steps: 4 });
  await page.mouse.up();
  expect((await labState(page)).ship.waypoint).toEqual(picked);
  await lab(page, 'nextFrames', 3);
  await page.keyboard.press('Enter');
  const panned = (await labState(page)).ship.waypoint!;
  const metresPerPixel = span / box.width;
  expect(Math.abs(panned.x - (start.x - 100 * metresPerPixel))).toBeLessThan(2 * metresPerPixel);
  expect(Math.abs(panned.z - (start.z - 42 * metresPerPixel))).toBeLessThan(2 * metresPerPixel);
  await expect(tooClose).toBeHidden();

  await page.getByRole('button', { name: 'Find ship' }).click();
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await lab(page, 'nextFrames', 3);
  await page.keyboard.press('Enter');
  const next = (await labState(page)).ship.waypoint;
  expect(next?.x).toBeCloseTo(start.x - 0.13 * span, 1);
  expect(next?.z).toBeCloseTo(start.z, 1);
  await page.keyboard.press('Escape');
  await expect(chartButton).toBeFocused();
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

  await page.getByRole('button', { name: 'Help', exact: true }).click();
  const help = page.getByRole('dialog', { name: 'Sailing help and settings' });
  await expect(help).toBeVisible();
  await help.getByLabel('Interface scale').selectOption('130');
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  const layout = await page.evaluate(() => {
    const rects = Array.from(document.querySelectorAll('.tracker, .hud-actions, .navigation, .helm, .minimap'), (el) =>
      el.getBoundingClientRect(),
    );
    const buttons = Array.from(document.querySelectorAll('.helm button'), (el) => el.getBoundingClientRect());
    return {
      clipped: [...rects, ...buttons].some(
        (r) => r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight,
      ),
      overlaps: rects.some((a, i) =>
        rects.slice(i + 1).some((b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top),
      ),
    };
  });
  expect(layout).toEqual({ clipped: false, overlaps: false });
  await page.screenshot({ path: test.info().outputPath('navigation-320x680-scaled.png') });
});

test('quality presets never change horizontal motion', async ({ page }) => {
  await openLab(page, { paused: 1 });
  const start = await lab(page, 'resetShip');
  const sail = async (first: string, second: string) => {
    await lab(page, 'setPose', { x: start.x, z: start.z, headingDeg: start.headingDeg, speedKn: 0 });
    await lab(page, 'setHelm', { sails: 'full', rudder: 0.3 });
    await lab(page, 'setQuality', first);
    await lab(page, 'nextFrames', 2);
    await lab(page, 'step', 40);
    await lab(page, 'setQuality', second);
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
