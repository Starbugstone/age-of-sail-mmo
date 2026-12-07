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
  const result = await page.evaluate(() => {
    const s = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const goal = { x: 0, z: -2000 };
    s.control.setWaypoint(goal);
    const tacks: number[] = [];
    let side = 0;
    let grounded = false;
    let pose = s.control.pose();
    for (let i = 0; i < 1800 && s.ship.waypoint; i++) {
      pose = s.control.step(1);
      const next = s.ship.autopilot?.tack ?? 0;
      if (next && side && next !== side) tacks.push(pose.simTimeSec);
      if (next) side = next;
      grounded ||= pose.grounded || s.lastContact?.kind === 'grounding' || s.lastContact?.kind === 'refloat';
    }
    return { tacks, grounded, timeSec: pose.simTimeSec, distanceM: Math.hypot(goal.x - pose.x, goal.z - pose.z) };
  });
  expect(result.grounded).toBe(false);
  expect(result.tacks.length).toBeGreaterThan(0);
  expect(result.distanceM).toBeLessThan(60);
  await mkdir(captures, { recursive: true });
  await writeFile(captures + '/tacks.json', JSON.stringify(result));
  await lab(page, 'setWaypoint', { x: -400, z: -2000 });
  await page.locator('#renderCanvas').press('KeyA');
  expect((await labState(page)).ship.waypoint).toBeNull();
});

test('wind: full rudder recovers from head to wind without gaining way in irons', async ({ page }) => {
  await openLab(page, { paused: 1, windFrom: 0, heading: 0, sails: 'full', quality: 'low', load: 1 });
  await expect(page.getByTestId('hud-point-of-sail')).toHaveText('In irons');
  await lab(page, 'setHelm', { rudder: 1 });
  const p = await lab(page, 'step', 35);
  expect(p.headingDeg).toBeLessThan(36);
  expect(p.speedKn).toBe(0);
  expect((await lab(page, 'step', 15)).headingDeg).toBeGreaterThan(36);
  await expect(page.getByTestId('hud-point-of-sail')).toHaveText('Close-hauled');
});

test('wind: cosmetic and gameplay gusts share a reading but only gameplay alters passage', async ({ page }) => {
  await openLab(page, { paused: 1, windFrom: 0, windKn: 16, heading: 90, sails: 'full', quality: 'low' });
  const start = await lab(page, 'pose');
  const speeds: number[] = [];
  for (const gusts of ['cosmetic', 'gameplay']) {
    await lab(page, 'setGustMode', gusts);
    for (const factor of [0.85, 1.15]) {
      await lab(page, 'setPose', { x: start.x, z: start.z, headingDeg: 90 });
      await lab(page, 'setGustOverride', factor);
      speeds.push((await lab(page, 'step', 25)).speedKn);
      await expect(page.getByTestId('hud-gust')).toHaveText(factor > 1 ? 'Gust' : 'Lull');
      expect((await labState(page)).windReadings.gust).toBe(factor);
    }
  }
  expect(speeds[0]).toBe(speeds[1]);
  expect(speeds[2]!).toBeLessThan(speeds[0]!);
  expect(speeds[3]!).toBeGreaterThan(speeds[1]!);
  await lab(page, 'setGustOverride', null);
  await lab(page, 'step', 1);
  expect((await labState(page)).windReadings.gust).not.toBe(1.15);
});

test('wind: first voyage wind lines, dismissal, reload and reduced-motion Help toggle', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', reducedMotion: 0 });
  expect((await labState(page)).windAssist).toBe('animated');
  await page.getByRole('button', { name: /Help/ }).click();
  const lines = page.getByRole('button', { name: /Wind lines/ });
  await expect(lines).toHaveAttribute('aria-pressed', 'true');
  await lines.click();
  await expect(lines).toHaveAttribute('aria-pressed', 'false');
  await openLab(page, { paused: 1, quality: 'low', reducedMotion: 1 });
  expect((await labState(page)).windAssist).toBe('off');
  await page.getByRole('button', { name: /Help/ }).click();
  await lines.click();
  await expect(lines).toHaveText('Wind lines · static');
  await lab(page, 'setReducedMotion', false);
  await expect(lines).toHaveText('Wind lines · animated');
  await mkdir(captures, { recursive: true });
  await page.screenshot({ path: captures + '/help.png' });
});
