// The tuna boil on the Banco dei Tonni (`run.sh journeys journeys-boil`), recipe:
// .claude/skills/ocean-lab-verify/journeys/wildlife.md#tuna-boil. The cue (churned water, fish
// breaking, birds working) and the HUD line come from the same scheduled feeding bout as the catch
// bonus: both are there during the bout and neither outside it. Cosmetic and client-side.
import type { Page } from '@playwright/test';
import { expect, lab, labState, openLab, test } from './support/lab';

const SHOAL = { x: 1500, z: -2500 };
/** Summer daylight in a breeze: the shared schedule has tuna feeding on the Banco from 3524 to 3732 s. */
const BANCO = {
  fishing: 'fixture',
  hour: 10,
  season: 'summer',
  sea: 'breeze',
  paused: 1,
  sails: 'furled',
  quality: 'medium',
};
const CUE = 'Birds working · tuna breaking';
const BUDGET = { drawCalls: 12, animals: 120, waveSamples: 48 };

const wildlife = async (page: Page) => (await lab(page, 'inspect')).wildlife;
const hasTuna = async (page: Page) => (await wildlife(page)).events.some((e) => e.speciesId === 'bluefin-tuna');

function expectNearbySchools(seen: Awaited<ReturnType<typeof wildlife>>) {
  expect(seen.groundFish).toHaveLength(1);
  const ground = seen.groundFish[0]!;
  expect(ground.schools).toBeGreaterThanOrEqual(3);
  expect(ground.fish).toBeGreaterThanOrEqual(60);
  expect(ground.nearestM).toBeLessThan(90);
  expect(seen.animals).toBeGreaterThanOrEqual(ground.fish);
  expect(seen.animals).toBeLessThanOrEqual(BUDGET.animals);
  expect(seen.drawCalls).toBeLessThanOrEqual(BUDGET.drawCalls);
  expect(seen.samplesUsed).toBeLessThanOrEqual(BUDGET.waveSamples);
  return ground;
}

test('tuna boil: drawn with its HUD cue during the bout on the Banco, and neither outside it', async ({ page }) => {
  // Hove to 60 m south of the ground's centre, 124 s before the bout.
  await openLab(page, { ...BANCO, t: 3400, x: SHOAL.x, z: SHOAL.z - 60, heading: 0 });
  await lab(page, 'nextFrames', 2);
  const fishing = page.getByTestId('hud-fishing');
  await expect(fishing).toContainText('Banco dei Tonni');
  await expect(fishing).not.toContainText(CUE);
  expect((await wildlife(page)).boils).toEqual([]);
  expect(await hasTuna(page)).toBe(false);
  expect((await lab(page, 'inspect')).economy.fishing.bout).toBe(false);

  // Into the bout: the boil is drawn on the ground and the HUD names the cue.
  await lab(page, 'step', 200);
  await lab(page, 'nextFrames', 2);
  await expect(fishing).toContainText(CUE);
  expect((await lab(page, 'inspect')).economy.fishing.bout).toBe(true);
  expect(await hasTuna(page)).toBe(true);
  let fish = 0,
    wet = 0,
    bursts = 0;
  for (let i = 0; i < 12; i++) {
    await lab(page, 'step', 0.5);
    await lab(page, 'nextFrames', 1);
    const seen = await wildlife(page);
    expect(seen.boils).toHaveLength(1);
    const [boil] = seen.boils;
    expect(boil).toMatchObject({ groundId: 'banco-dei-tonni', strength: 1 });
    expect(Math.hypot(boil!.x - SHOAL.x, boil!.z - SHOAL.z)).toBeLessThanOrEqual(40);
    expect(boil!.birds).toBeGreaterThanOrEqual(6);
    // Drawn, inside the preset's caps: the fish, the birds and the spray.
    expect(seen.animals).toBeGreaterThanOrEqual(boil!.birds + boil!.fish);
    expect(seen.animals).toBeLessThanOrEqual(BUDGET.animals);
    expect(seen.drawCalls).toBeGreaterThanOrEqual(2);
    expect(seen.drawCalls).toBeLessThanOrEqual(BUDGET.drawCalls);
    expect(seen.samplesUsed).toBeLessThanOrEqual(BUDGET.waveSamples);
    fish += boil!.fish;
    wet += boil!.plunging;
    bursts += seen.bursts ?? 0;
  }
  expect(fish).toBeGreaterThan(0);
  expect(wet).toBeGreaterThan(0);
  expect(bursts).toBeGreaterThan(0);

  // Reduced motion: the patch and the birds stay, nothing leaps, plunges or splashes.
  await lab(page, 'setReducedMotion', true);
  for (let i = 0; i < 6; i++) {
    await lab(page, 'step', 0.5);
    await lab(page, 'nextFrames', 1);
    const seen = await wildlife(page);
    expect(seen.boils[0]).toMatchObject({ groundId: 'banco-dei-tonni', strength: 1, plunging: 0 });
    expect(seen.boils[0]!.birds).toBeGreaterThanOrEqual(3);
    expect(seen.bursts).toBe(0);
  }
  await lab(page, 'setReducedMotion', false);
  await expect(fishing).toContainText(CUE);

  // Past the end of the bout (3732 s): the boil is gone and so is the cue line.
  await lab(page, 'step', 140);
  await lab(page, 'nextFrames', 2);
  expect((await lab(page, 'pose')).simTimeSec).toBeGreaterThan(3732);
  await expect(fishing).toContainText('Banco dei Tonni');
  await expect(fishing).not.toContainText(CUE);
  expect((await wildlife(page)).boils).toEqual([]);
  expect(await hasTuna(page)).toBe(false);
  expect((await lab(page, 'inspect')).economy.fishing.bout).toBe(false);
});

test('tuna boil: tuna feeding where there is no fishing ground are not drawn', async ({ page }) => {
  // The schedule has 37 tuna feeding at the open-sea anchor (1500, −3500) from 6796 to 7120 s; no ground is there.
  await openLab(page, { ...BANCO, t: 6900, x: 1500, z: -3440, heading: 0 });
  await lab(page, 'nextFrames', 2);
  expect((await wildlife(page)).boils).toEqual([]);
  expect(await hasTuna(page)).toBe(false);
  // Off any ground the fishing panel is not shown at all, so the cue must appear nowhere.
  await expect(page.getByText(CUE)).toHaveCount(0);
});

// Fish on the fishing grounds (recipe: journeys/wildlife.md#ground-fish): seen in the water on a
// ground at any hour, bout or no bout, nets or no nets, and nowhere else.
test('ground fish: tuna under the Banco and reef schools over the Secca, by day and by night, none off the grounds', async ({
  page,
}) => {
  const REEF = { x: 1060, z: -220 };
  // Hove to at the middle of the Banco, an hour before any bout: no boil, no cue line, and fish in the water.
  await openLab(page, { ...BANCO, t: 100, x: SHOAL.x, z: SHOAL.z, heading: 0 });
  await lab(page, 'nextFrames', 2);
  let glints = 0;
  for (let i = 0; i < 12; i++) {
    await lab(page, 'step', 1);
    await lab(page, 'nextFrames', 1);
    const seen = await wildlife(page);
    expect(seen.boils).toEqual([]);
    const ground = expectNearbySchools(seen);
    expect(ground).toMatchObject({ groundId: 'banco-dei-tonni', speciesId: 'bluefin-tuna', form: 'pelagic' });
    expect(ground.visibility).toBeGreaterThan(0.5);
    glints += ground.glints;
  }
  expect(glints).toBeGreaterThan(0);
  await expect(page.getByTestId('hud-fishing')).not.toContainText(CUE);
  // No nets are down: the fish do not wait for anyone to fish.
  expect((await lab(page, 'inspect')).economy.fishing.bout).toBe(false);

  // By night they are fainter, not gone.
  const day = (await wildlife(page)).groundFish[0]!;
  await lab(page, 'setEnvironment', { hour: 1 });
  await lab(page, 'nextFrames', 2);
  const night = (await wildlife(page)).groundFish[0]!;
  expect(night.fish).toBe(day.fish);
  expect(night.visibility).toBeGreaterThan(0);
  expect(night.visibility).toBeLessThan(0.5 * day.visibility);
  await lab(page, 'setEnvironment', { hour: 10 });

  // A kilometre north, between the grounds: open water, no fish drawn.
  await lab(page, 'setPose', { x: 1500, z: -1500, headingDeg: 0, speedKn: 0 });
  await lab(page, 'nextFrames', 2);
  expect((await wildlife(page)).groundFish).toEqual([]);

  // Over the reef: the catalogue's reef fish in schools, glinting, now and then touching the surface.
  await lab(page, 'setPose', { x: REEF.x, z: REEF.z, headingDeg: 0, speedKn: 0 });
  await lab(page, 'nextFrames', 2);
  let ripples = 0;
  glints = 0;
  for (let i = 0; i < 20; i++) {
    await lab(page, 'step', 1);
    await lab(page, 'nextFrames', 1);
    const ground = expectNearbySchools(await wildlife(page));
    expect(ground).toMatchObject({ groundId: 'secca-dei-franti', speciesId: 'reef-fish', form: 'school' });
    glints += ground.glints;
    ripples += ground.ripples;
  }
  expect(glints).toBeGreaterThan(0);
  expect(ripples).toBeGreaterThan(0);

  // Reduced motion: the schools drift slowly and nothing breaks the surface.
  await lab(page, 'setReducedMotion', true);
  await lab(page, 'step', 1);
  await lab(page, 'nextFrames', 1);
  expect(expectNearbySchools(await wildlife(page))).toMatchObject({ glints: 0, ripples: 0 });

  await lab(page, 'setZoom', 0);
  for (const [ground, radius] of [
    [SHOAL, 300],
    [REEF, 130],
  ] as const) {
    await lab(page, 'setPose', { x: ground.x, z: ground.z - radius + 5, headingDeg: 0, speedKn: 0 });
    await lab(page, 'nextFrames', 2);
    expect(expectNearbySchools(await wildlife(page))).toMatchObject({ glints: 0, ripples: 0 });
  }
});

// The boil's sound (recipe: journeys/wildlife.md#tuna-boil-sound): heard through `inspect().audio`
// only while the boil is drawn, louder nearer, with splashes for falling fish and gulls calling.
test('tuna boil sound: heard during the bout near the Banco, louder nearer, and silent outside it', async ({
  page,
}) => {
  const boilSound = async () => (await lab(page, 'inspect')).audio;
  await openLab(page, { ...BANCO, diag: 1, t: 3400, x: SHOAL.x, z: SHOAL.z - 60, heading: 0 });
  // A real key starts sound (autoplay policy) and loads the recordings.
  expect((await boilSound()).boil.voice).toBe('off');
  await page.getByTestId('diag-ambient').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await labState(page)).audio.recordings, { timeout: 30_000 }).toBe('ready');
  await expect.poll(async () => (await boilSound()).running, { timeout: 15_000 }).toBe(true);

  // 124 s before the bout: nothing drawn, nothing heard, no gulls in open water.
  await lab(page, 'nextFrames', 2);
  expect((await wildlife(page)).boils).toEqual([]);
  let sound = await boilSound();
  expect(sound.boil).toMatchObject({ level: 0, audible: false, voice: 'recorded', splashes: 0, splashRecordings: 3 });
  expect(sound.gullRate).toBe(0);

  // Into the bout, hove to beside the patch: the churn is up and the gulls call.
  await lab(page, 'step', 200);
  await lab(page, 'nextFrames', 2);
  expect((await wildlife(page)).boils[0]).toMatchObject({ groundId: 'banco-dei-tonni', strength: 1 });
  sound = await boilSound();
  expect(sound.boil.audible).toBe(true);
  expect(sound.boil.level).toBeGreaterThan(0.3);
  expect(sound.gullRate).toBeGreaterThan(0.2);
  const alongside = sound.boil.level;

  // Fainter from farther off, and out of hearing a kilometre away though the bout goes on.
  const levels: number[] = [];
  for (const south of [300, 600, 1000]) {
    await lab(page, 'setPose', { x: SHOAL.x, z: SHOAL.z - south, headingDeg: 0, speedKn: 0 });
    await lab(page, 'nextFrames', 2);
    levels.push((await boilSound()).boil.level);
  }
  expect(levels[0]).toBeLessThan(alongside);
  expect(levels[0]).toBeGreaterThan(levels[1]!);
  expect(levels[1]).toBeGreaterThan(0);
  expect(levels[2]).toBe(0);
  expect((await boilSound()).boil.audible).toBe(false);
  expect((await boilSound()).gullRate).toBe(0);
  await lab(page, 'setPose', { x: SHOAL.x, z: SHOAL.z - 60, headingDeg: 0, speedKn: 0 });
  await lab(page, 'nextFrames', 2);
  expect((await boilSound()).boil.level).toBeCloseTo(alongside, 1);

  // Paused, no splash is played. Running, the falls of the drawn fish are: some, and not a volley.
  expect((await boilSound()).boil.splashes).toBe(0);
  const from = (await lab(page, 'pose')).simTimeSec;
  await lab(page, 'resume');
  await expect.poll(async () => (await boilSound()).boil.splashes, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
  await lab(page, 'pause');
  const ran = (await lab(page, 'pose')).simTimeSec - from;
  const played = (await boilSound()).boil.splashes;
  expect(played).toBeLessThanOrEqual(Math.ceil(ran / 0.55) + 1);

  // Reduced motion: no fish leaps, so no splash; the patch is still drawn and its churn is quieter.
  await lab(page, 'setReducedMotion', true);
  await lab(page, 'resume');
  await lab(page, 'nextFrames', 20);
  await lab(page, 'pause');
  sound = await boilSound();
  expect(sound.boil.splashes).toBe(played);
  expect(sound.boil.audible).toBe(true);
  expect(sound.boil.level).toBeLessThan(0.7 * alongside);
  await lab(page, 'setReducedMotion', false);

  // Past the end of the bout (3732 s): the boil is gone and so is its sound.
  await lab(page, 'step', 3740 - (await lab(page, 'pose')).simTimeSec);
  await lab(page, 'nextFrames', 2);
  expect((await wildlife(page)).boils).toEqual([]);
  sound = await boilSound();
  expect(sound.boil).toMatchObject({ level: 0, audible: false });
  expect(sound.gullRate).toBe(0);
});
