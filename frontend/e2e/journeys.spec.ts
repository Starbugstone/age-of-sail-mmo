// Ocean-lab journey recipes (`make journeys`). Each test is one journey in
// .claude/skills/ocean-lab-verify/journeys/ and fails on any console error.
// Software WebGL: correctness only, never frame-time evidence.
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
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

const MINIMAP = '[data-testid="minimap"] canvas';
const CHART = '[data-testid="chart"] canvas';
const angleDiff = (a: number, b: number): number => ((((b - a) % 360) + 540) % 360) - 180;

/**
 * A waypoint `distanceM` away, well off the current heading (so the autopilot must turn), outside
 * the no-go zone, with navigable water all the way. Independent of the world layout.
 */
async function openWaterTarget(page: Page, distanceM: number): Promise<{ x: number; z: number }> {
  const pose = await lab(page, 'pose');
  const region = await lab(page, 'region');
  const windFromDeg = ((await labState(page)).environment.wind.fromRad * 180) / Math.PI;
  for (const offset of [70, -70, 100, -100, 50, -50, 130, -130]) {
    const bearing = pose.headingDeg + offset;
    if (Math.abs(angleDiff(windFromDeg, bearing)) < 60) continue;
    const r = (bearing * Math.PI) / 180;
    let clear = true;
    for (let d = 50; d <= distanceM + 100 && clear; d += 50) {
      const e = await lab(page, 'elevationAt', pose.x + Math.sin(r) * d, pose.z + Math.cos(r) * d);
      clear = e < -(region.draftM + 2);
    }
    if (clear) return { x: pose.x + Math.sin(r) * distanceM, z: pose.z + Math.cos(r) * distanceM };
  }
  throw new Error('no open-water waypoint found around the ship');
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
  await openLab(page, { sails: 'reefed' });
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
  await openLab(page, { paused: 1, zoom: 0.35, hour: 15 });
  const approach = await approachPose(page, 'wild-shore', 700);
  await lab(page, 'setHelm', { sails: 'full' });
  await lab(page, 'setPose', { x: approach.start.x, z: approach.start.z, headingDeg: approach.headingDeg, speedKn: 5 });
  const draft = (await lab(page, 'region')).draftM;

  const arrival = await page.evaluate(async (draft) => {
    const hook = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const api = hook.control;
    let sawShoal = false,
      maxBow = -Infinity,
      maxCentre = -Infinity,
      pose = api.pose();
    for (let i = 0; i < 720 && !pose.grounded; i++) {
      pose = api.step(1);
      const h = (pose.headingDeg * Math.PI) / 180;
      maxBow = Math.max(maxBow, api.elevationAt(pose.x + 15 * Math.sin(h), pose.z + 15 * Math.cos(h)));
      maxCentre = Math.max(maxCentre, pose.elevationM);
      if (!pose.grounded && !sawShoal && hook.ship.elevationAhead > -4) {
        await Promise.resolve();
        sawShoal = !!document.querySelector('.warning')?.textContent?.includes('Shoal water ahead');
      }
      if (maxBow > -draft + 1e-6) break;
    }
    return { pose, sawShoal, maxBow, maxCentre };
  }, draft);
  expect(arrival.maxBow, 'bow clears the bed along the approach').toBeLessThanOrEqual(-draft + 1e-6);
  expect(arrival.maxCentre).toBeLessThanOrEqual(-draft);
  expect(arrival.sawShoal, 'shoal warning before grounding').toBe(true);
  expect(arrival.pose.grounded).toBe(true);
  expect(arrival.pose.speedKn).toBe(0);
  await expect(page.getByText('Aground — turn away from the shore')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('aground.png') });

  // The footprint can scrape along the coast even after the first refloat. Hold the helm
  // until the ship actually points back towards the approach water.
  await lab(page, 'setHelm', { rudder: 1 });
  await page.evaluate((inbound) => {
    const api = (window as unknown as { __aosLab: LabHook }).__aosLab.control;
    for (let i = 0; i < 240; i++) {
      const turned = (api.step(2).headingDeg - inbound + 360) % 360;
      if (turned > 160 && turned < 220) break;
    }
  }, approach.headingDeg);
  await lab(page, 'setHelm', { rudder: 0 });
  const pose = await lab(page, 'step', 60);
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
  await mini.click({ position: { x: mb.width / 2 + 50, y: mb.height / 2 - 30 } });
  const metresPerPx = 3200 / mb.width;
  let s = await labState(page);
  expect(s.ship.waypoint!.x).toBeCloseTo(start.x + 50 * metresPerPx, -1);
  expect(s.ship.waypoint!.z).toBeCloseTo(start.z + 30 * metresPerPx, -1);

  // Chart: opened with the real key, whole region north up (LabHud.vue chartView).
  await page.locator('canvas#renderCanvas').focus();
  await page.keyboard.press('KeyM');
  await expect(page.getByRole('dialog', { name: 'Nautical chart' })).toBeVisible();
  const region = await lab(page, 'region');
  const chart = page.locator(CHART);
  const cb = (await chart.boundingBox())!;
  const span = (region.bounds.maxX - region.bounds.minX) * 1.05;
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

test('quality presets never change horizontal motion', async ({ page }) => {
  await openLab(page, { paused: 1 });
  const start = await lab(page, 'resetShip');
  const sail = async (first: string, second: string) => {
    // Rewind the NPCs as well: after a ship contact their trajectories can diverge.
    await openLab(page, { paused: 1 });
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
  await page.getByTestId('sound-credits-open').click();
  const dialog = page.getByTestId('sound-credits');
  await expect(dialog).toBeVisible();
  for (const s of SAILING_SOUNDS) await expect(dialog).toContainText(s.file);
  const links = await dialog.locator('a[href^="https://freesound.org/"]').count();
  expect(links).toBe(new Set(SAILING_SOUNDS.map((s) => s.source)).size);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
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
    await lab(page, 'setPose', { x, z, headingDeg: heading, speedKn: 5 });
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
