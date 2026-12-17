import { mkdir, writeFile } from 'node:fs/promises';
import { test, expect, lab, labState, openLab, type LabHook } from './support/lab';

const captures = 'lab-captures/wind';

test('wind: autopilot tacks to an upwind waypoint without grounding and yields the helm', async ({ page }) => {
  await openLab(page, {
    paused: 1,
    windFrom: 0,
    windKn: 16,
    heading: 56.3,
    x: 0,
    z: -2850,
    sails: 'full',
    quality: 'low',
    gusts: 'gameplay',
  });
  await lab(page, 'setWaypoint', { x: 0, z: -2000 });
  await lab(page, 'step', 1);
  await expect(page.getByTestId('hud-tack')).toHaveText('Port tack · Auto-tacking');
  const result = await page.evaluate(() => {
    const s = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const goal = { x: 0, z: -2000 };
    const tacks: number[] = [];
    // The pilot can switch to a direct course before the bow crosses the wind.
    // A tack takes the bow through irons and out on the opposite side under sail.
    let grounded = false;
    let pose = s.control.pose();
    for (let i = 0; i < 1800 && s.ship.autopilot; i++) {
      const side = s.ship.tack;
      const inIrons = s.windCues.irons;
      pose = s.control.step(1);
      const next = s.ship.tack;
      if (inIrons && side && next && next !== side && pose.sails !== 'furled') tacks.push(pose.simTimeSec);
      grounded ||= pose.grounded || s.lastContact?.kind === 'grounding' || s.lastContact?.kind === 'refloat';
    }
    return {
      tacks,
      grounded,
      speedKn: pose.speedKn,
      timeSec: pose.simTimeSec,
      distanceM: Math.hypot(goal.x - pose.x, goal.z - pose.z),
    };
  });
  expect(result.grounded).toBe(false);
  expect(result.tacks.length).toBeGreaterThan(0);
  expect(result.distanceM).toBeLessThan(5);
  expect(result.speedKn).toBe(0);
  await mkdir(captures, { recursive: true });
  await writeFile(captures + '/tacks.json', JSON.stringify(result));
  await lab(page, 'setWaypoint', { x: -400, z: -2000 });
  await page.locator('#renderCanvas').press('KeyA');
  expect((await labState(page)).ship.waypoint).toBeNull();
  await expect(page.getByTestId('hud-tack')).not.toContainText('Auto');
  await lab(page, 'setWaypoint', { x: 4500, z: -2000 });
  await lab(page, 'step', 1);
  await expect(
    page.getByRole('region', { name: 'Exploration and waypoint' }).getByText('Route paused · Waypoint unreachable'),
  ).toBeVisible();
});

test('wind: full rudder recovers from head to wind without gaining way in irons', async ({ page }) => {
  await openLab(page, { paused: 1, windFrom: 0, heading: 0, sails: 'full', quality: 'low', load: 1 });
  await expect(page.getByTestId('hud-point-of-sail')).toHaveText('In irons');
  await lab(page, 'setHelm', { rudder: 1 });
  const p = await lab(page, 'step', 21);
  expect(p.headingDeg).toBeLessThan(36);
  expect(p.speedKn).toBe(0);
  const crossing = await page.evaluate(() => {
    const { control } = (window as unknown as { __aosLab: LabHook }).__aosLab;
    let pose = control.pose();
    for (let t = 0; t < 15 && pose.headingDeg <= 36; t += 0.5) pose = control.step(0.5);
    return pose;
  });
  expect(crossing.headingDeg).toBeGreaterThan(36);
  expect(crossing.headingDeg).toBeLessThan(37);
  await expect(page.getByTestId('hud-point-of-sail')).toHaveText('In irons');
  // The HUD holds the label one degree past the geometric edge.
  expect((await lab(page, 'step', 10)).headingDeg).toBeGreaterThan(37);
  await expect(page.getByTestId('hud-point-of-sail')).toHaveText('Close-hauled');
});

test('wind: cosmetic and gameplay gusts share a reading but only gameplay alters passage', async ({ page }) => {
  const speeds: number[] = [];
  const trafficSpeeds: number[][] = [];
  for (const gusts of ['cosmetic', 'gameplay']) {
    for (const factor of [0.85, 1.15]) {
      // A fresh epoch also restores the four traffic ships and their planner state.
      // 10 kn keeps the beam reach below hull speed through the gust, so the factor shows in speed.
      await openLab(page, { paused: 1, windFrom: 0, windKn: 10, heading: 90, sails: 'full', quality: 'low' });
      expect((await labState(page)).gusts).toBe('cosmetic');
      await lab(page, 'setGustMode', gusts);
      await lab(page, 'setGustOverride', factor);
      speeds.push((await lab(page, 'step', 25)).speedKn);
      await expect(page.getByTestId('hud-gust')).toHaveText(factor > 1 ? 'Gust' : 'Lull');
      const readings = await labState(page);
      expect(readings.windReadings.gust).toBe(factor);
      trafficSpeeds.push(readings.traffic.map((v) => v.speedMs));
    }
  }
  expect(trafficSpeeds[0]).toHaveLength(4);
  expect(trafficSpeeds[0]).toEqual(trafficSpeeds[1]);
  expect(trafficSpeeds[2]!.some((speed, i) => speed < trafficSpeeds[3]![i]! - 0.05)).toBe(true);
  expect(speeds[0]).toBe(speeds[1]);
  expect(speeds[2]!).toBeLessThan(speeds[0]!);
  expect(speeds[3]!).toBeGreaterThan(speeds[1]!);
  await mkdir(captures, { recursive: true });
  await writeFile(captures + '/gust-modes.json', JSON.stringify({ playerKn: speeds, trafficMs: trafficSpeeds }));
  const gale = page.getByText('Gale · consider reefing');
  await lab(page, 'setGustMode', 'cosmetic');
  await lab(page, 'setEnvironment', { windKn: 24, sea: 'rough' });
  await lab(page, 'step', 0);
  expect((await labState(page)).windReadings.trueMs).toBeGreaterThan(12.5);
  await expect(gale).toBeHidden();
  await lab(page, 'setGustMode', 'gameplay');
  await lab(page, 'step', 0);
  await expect(gale).toBeVisible();
  await lab(page, 'openDiagnostics');
  await page.screenshot({ path: captures + '/gust-diagnostics.png' });
  await lab(page, 'setGustOverride', 0.96);
  await lab(page, 'step', 0);
  await expect(gale).toBeVisible();
  await lab(page, 'setGustOverride', 0.9);
  await lab(page, 'step', 0);
  await expect(gale).toBeHidden();
  await lab(page, 'setGustMode', 'cosmetic');
  await lab(page, 'setGustOverride', 0.85);
  await lab(page, 'setEnvironment', { windKn: 26 });
  await lab(page, 'step', 0);
  expect((await labState(page)).windReadings.trueMs).toBeLessThan(11.5);
  await expect(gale).toBeVisible();
  await lab(page, 'setGustOverride', null);
  await lab(page, 'step', 1);
  expect((await labState(page)).windReadings.gust).not.toBe(0.85);
});

test('wind: Help remembers the wind lines opt-in and dismissal across voyages', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', reducedMotion: 0 });
  expect((await labState(page)).windAssist).toBe('off');
  await page.getByRole('button', { name: /Help/ }).click();
  const lines = page.getByRole('button', { name: /Wind lines/ });
  await expect(lines).toHaveAttribute('aria-pressed', 'false');
  await lines.click();
  await expect(lines).toHaveText('Wind lines · animated');
  await openLab(page, { paused: 1, quality: 'low', reducedMotion: 1 });
  expect((await labState(page)).windAssist).toBe('static');
  await page.getByRole('button', { name: /Help/ }).click();
  await expect(lines).toHaveText('Wind lines · static');
  await expect(lines).toHaveAttribute('aria-pressed', 'true');
  await lab(page, 'setReducedMotion', false);
  await expect(lines).toHaveText('Wind lines · animated');
  await lab(page, 'setReducedMotion', true);
  await expect(lines).toHaveText('Wind lines · static');
  await mkdir(captures, { recursive: true });
  await page.screenshot({ path: captures + '/help.png' });
  await lines.click();
  await expect(lines).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await expect(page.getByRole('button', { name: /Help/ })).toBeVisible();
  expect((await labState(page)).windAssist).toBe('off');
});
