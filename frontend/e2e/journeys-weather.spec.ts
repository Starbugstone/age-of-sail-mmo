import { expect, lab, labState, openLab, test, type LabHook } from './support/lab';

test('weather cycle follows sailing time through a shower, a gale and a clearing', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'medium', reducedMotion: 0 });
  await lab(page, 'setHelm', { sails: 'furled' });
  const weather = async () => (await lab(page, 'inspect')).weather;
  const opening = await weather();
  expect(opening.windFromDeg).toBeCloseTo(244);
  expect(opening.windKn).toBeCloseTo(13);
  expect(opening.precipitation).toBe(0);
  await expect(page.getByTestId('hud-weather')).toHaveText('Breeze');
  await lab(page, 'step', 24);
  const shower = await weather();
  expect(shower.windFromDeg).toBeGreaterThan(250);
  expect(shower.windFromDeg).toBeLessThan(275);
  expect(shower.windKn).toBeGreaterThan(opening.windKn);
  expect(shower.overcast).toBeGreaterThan(opening.overcast);
  expect(shower.significantHeightM).toBeGreaterThan(opening.significantHeightM);
  await lab(page, 'nextFrames', 3);
  expect(await weather()).toEqual(shower);
  await lab(page, 'step', 126);
  const building = await weather();
  // Resuming in the middle of a front should not restart the blend or skip to its end.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as unknown as { __aosLab?: LabHook }).__aosLab?.ready);
  const resumed = await weather();
  expect(resumed.windKn).toBeCloseTo(building.windKn, 6);
  expect(resumed.windFromDeg).toBeCloseTo(building.windFromDeg, 6);
  expect(resumed.significantHeightM).toBeCloseTo(building.significantHeightM, 6);
  expect(resumed.precipitation).toBeCloseTo(building.precipitation, 6);

  await lab(page, 'step', 15);
  await lab(page, 'nextFrames', 2);
  const storm = await lab(page, 'inspect');
  expect(storm.weather.windKn).toBeCloseTo(29);
  expect(storm.weather.windFromDeg).toBeCloseTo(214);
  expect(storm.weather.precipitation).toBeGreaterThan(0.8);
  expect(storm.effects.rain).toBe(true);
  await expect(page.getByTestId('hud-weather')).toHaveText('Storm');
  await expect(page.getByTestId('hud-wind')).toContainText('Wind SW');
  await expect(page.getByText('Gale · consider reefing')).toBeVisible();

  await lab(page, 'step', 195);
  await lab(page, 'nextFrames', 2);
  const clearing = await lab(page, 'inspect');
  expect(clearing.effects.rain).toBe(false);
  expect(clearing.weather.visibilityM).toBeGreaterThan(opening.visibilityM);
  expect(clearing.weather.windKn).toBeLessThan(opening.windKn);
  await expect(page.getByTestId('hud-weather')).toHaveText('Calm');
});

test('weather controls hold the current blend independently of daylight and respect manual overrides', async ({
  page,
}) => {
  await openLab(page, { paused: 1, diag: 1, quality: 'low', hour: 12, sails: 'furled' });
  const cycle = page.getByTestId('diag-weather-cycle');
  await expect(cycle).toBeChecked();
  await expect(page.getByTestId('diag-cycle')).not.toBeChecked();
  await lab(page, 'step', 40);
  await page.getByTestId('diag-hour').fill('13');
  await expect(cycle).toBeChecked();
  const before = await lab(page, 'inspect');
  const held = (await labState(page)).environment;
  expect(held.timeOfDayHours).toBe(13);
  expect(held.seaState).toBe('rough');
  expect((held.wind.fromRad * 180) / Math.PI).toBeCloseTo(before.weather.windFromDeg, 6);
  await cycle.uncheck();
  await lab(page, 'step', 80);
  expect((await lab(page, 'inspect')).weather).toEqual(before.weather);
  expect((await labState(page)).environment).toEqual(held);
  await cycle.check();
  expect((await lab(page, 'inspect')).weather).toEqual(before.weather);
  await lab(page, 'step', 45);
  expect((await labState(page)).environment.seaState).toBe('storm');
  await page.getByTestId('diag-wind-from').fill('15');
  await expect(cycle).not.toBeChecked();
  await lab(page, 'step', 30);
  expect((await lab(page, 'inspect')).weather.windFromDeg).toBeCloseTo(15);
  await cycle.check();
  await lab(page, 'setEnvironment', { sea: 'calm' });
  await expect(cycle).not.toBeChecked();
  await lab(page, 'step', 80);
  expect((await labState(page)).environment.seaState).toBe('calm');
});
