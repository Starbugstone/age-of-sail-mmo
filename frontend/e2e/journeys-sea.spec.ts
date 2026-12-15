// Ocean-lab journeys for the sea, ships, traffic and sound (`run.sh journeys`), one per recipe in
// .claude/skills/ocean-lab-verify/journeys/. Read-only render state comes from
// `__aosLab.control.inspect()` (apps/ocean-lab/src/inspect.ts). Every test fails on a console error.
// Headless Chromium renders WebGL in software (SwiftShader): correctness only, never frame-time evidence.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { WeatherState } from '@aos/contracts';
import { expect, imageDifference, lab, labState, openLab, test, type LabHook } from './support/lab';

// Read, not imported: Node ESM refuses JSON imports without an import attribute.
const weather = JSON.parse(readFileSync(path.resolve('../shared/data/ocean/weather.json'), 'utf8')) as {
  seed: number;
  transitionSec: number;
  presets: Record<'calm' | 'breeze' | 'rough' | 'storm', WeatherState>;
};
const PRESETS = weather.presets;
const angleDiff = (a: number, b: number): number => ((((b - a) % 360) + 540) % 360) - 180;

/** Runs several control calls in one page task, so no frame renders between them. */
async function atomically(page: Page, calls: ReadonlyArray<readonly [string, ...unknown[]]>): Promise<void> {
  await page.evaluate(
    (list) => {
      const c = (window as unknown as { __aosLab: { control: Record<string, (...a: unknown[]) => unknown> } }).__aosLab
        .control;
      for (const [m, ...args] of list) c[m]!(...args);
    },
    calls as Array<[string, ...unknown[]]>,
  );
}

/** Morphs that cycle with time (luffing and the flag's ripple); reduced motion must zero them. The
 * others (Gather, Pressure, Backwind, FlagDroop) follow the real sail plan and apparent wind. */
const CYCLIC_CLOTH = ['LuffSin', 'LuffCos', 'FlagWave', 'FlagReturn'] as const;

/** Largest range of any cyclic cloth morph over 2 s of stepped time, one frame per sample. */
async function clothSwing(page: Page, pick: (i: Awaited<ReturnType<typeof inspect>>) => Record<string, number>) {
  const samples: Record<string, number>[] = [];
  for (let i = 0; i < 8; i++) {
    await lab(page, 'step', 0.25);
    await lab(page, 'nextFrames', 1);
    samples.push(pick(await inspect(page)));
  }
  let swing = 0;
  for (const name of CYCLIC_CLOTH) {
    const values = samples.map((s) => s[name] ?? 0);
    swing = Math.max(swing, Math.max(...values) - Math.min(...values));
  }
  return swing;
}

const inspect = (page: Page) => lab(page, 'inspect');

test('traffic: NPC vessels spawn on open-water routes, draw near the ship and keep sailing', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'medium', zoom: 1 });
  const start = await inspect(page);
  expect(start.traffic, 'four vessels at every preset').toHaveLength(4);
  const ship = await lab(page, 'pose');
  const drafts = new Map((await labState(page)).traffic.map((t) => [t.id, t.draftM]));
  for (const v of start.traffic) {
    expect(v.elevationM, `${v.id} starts deeper than its draft`).toBeLessThan(-drafts.get(v.id)!);
    expect(v.grounded).toBe(false);
    const near = Math.hypot(v.x - ship.x, v.z - ship.z) < 6000;
    expect(v.visible, `${v.id} drawn only within 6 km of the camera focus`).toBe(near);
    if (near) expect(v.lod, `${v.id} has an active detail level`).not.toBeNull();
  }
  // Minimap and chart markers come from the same state (`__aosLab.traffic`).
  expect([...drafts.keys()]).toEqual(start.traffic.map((t) => t.id));

  // Traffic advances with the fixed-step simulation (control.step), so three simulated minutes
  // are quick; check depth and grounding every 10 s of the way.
  let now = start;
  for (let i = 0; i < 18; i++) {
    await lab(page, 'step', 10);
    now = await inspect(page);
    for (const v of now.traffic) {
      expect(v.elevationM, `${v.id} never sails onto land or shoal (t+${(i + 1) * 10} s)`).toBeLessThan(
        -drafts.get(v.id)!,
      );
      expect(v.grounded, `${v.id} never grounds`).toBe(false);
    }
  }
  const moved = now.traffic.map((v) => {
    const s = start.traffic.find((t) => t.id === v.id)!;
    return { id: v.id, m: Math.hypot(v.x - s.x, v.z - s.z), kn: v.speedKn };
  });
  test.info().annotations.push({
    type: 'traffic after 180 s',
    description: moved.map((v) => `${v.id} ${v.m.toFixed(0)} m, ${v.kn.toFixed(1)} kn`).join('; '),
  });
  for (const v of moved) expect(v.m, `${v.id} keeps sailing`).toBeGreaterThan(100);
  await lab(page, 'nextFrames', 3);
  await page.screenshot({ path: test.info().outputPath('traffic-far-zoom.png') });
});

test('cloth: sails fill and gather with the sail plan, and the flag lifts with the apparent wind', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'medium', zoom: 0, sea: 'breeze', windFrom: 315, windKn: 16 });
  const spawn = await lab(page, 'resetShip');
  const settle = async (sails: string, windKn: number) => {
    await lab(page, 'setEnvironment', { windKn });
    await lab(page, 'setHelm', { sails, rudder: 0 });
    for (let i = 0; i < 6; i++) {
      await lab(page, 'step', 1);
      await lab(page, 'nextFrames', 1); // cloth trims on rendered frames, from the simulation clock
    }
    return (await inspect(page)).ship.cloth;
  };
  await lab(page, 'setPose', { x: spawn.x, z: spawn.z, headingDeg: 45, speedKn: 5 }); // beam reach
  const full = await settle('full', 16);
  const furled = await settle('furled', 16);
  const light = await settle('full', 2);
  test.info().annotations.push({ type: 'full, 16 kn', description: JSON.stringify(full) });
  test.info().annotations.push({ type: 'furled, 16 kn', description: JSON.stringify(furled) });
  test.info().annotations.push({ type: 'full, 2 kn', description: JSON.stringify(light) });
  expect(full.Gather, 'full sail is not gathered').toBeLessThan(0.05);
  expect(full.Pressure, 'full sail on a reach draws').toBeGreaterThan(0.2);
  expect(furled.Gather, 'furled sails gather').toBeGreaterThan(0.9);
  expect(furled.Pressure, 'furled sails carry no belly').toBeLessThan(0.1);
  expect(light.Pressure!).toBeLessThan(full.Pressure! * 0.5);
  expect(full.FlagDroop, 'flag streams in a fresh breeze').toBeLessThan(light.FlagDroop! - 0.3);
});

test('ship LOD: detail level follows camera distance and the quality preset', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'medium', zoom: 0 });
  const lodAt = async (zoom: number) => {
    await lab(page, 'setZoom', zoom);
    await lab(page, 'nextFrames', 3);
    return (await inspect(page)).ship;
  };
  const close = await lodAt(0);
  const mid = await lodAt(0.5);
  const far = await lodAt(1);
  test.info().annotations.push({
    type: 'medium preset',
    description: `zoom 0: LOD${close.lod} at ${close.cameraDistanceM.toFixed(0)} m, 0.5: LOD${mid.lod} at ${mid.cameraDistanceM.toFixed(0)} m, 1: LOD${far.lod} at ${far.cameraDistanceM.toFixed(0)} m`,
  });
  expect([close.lod, mid.lod, far.lod]).toEqual([0, 1, 2]);
  expect(close.cameraDistanceM).toBeLessThan(mid.cameraDistanceM);
  const overlap = await lodAt(0.63);
  expect(overlap.lodCoverage[0]).toBe(0);
  expect(overlap.lodCoverage[1]).toBeGreaterThan(0);
  expect(overlap.lodCoverage[2]).toBeGreaterThan(0);
  expect(overlap.lodCoverage.reduce((a, b) => a + b)).toBeCloseTo(1);
  await lodAt(0.75);
  expect((await lodAt(0.63)).lodCoverage).toEqual(overlap.lodCoverage);

  // The previous water surface stays visible until the requested program is ready.
  const switchQuality = async (preset: 'low' | 'medium' | 'high') => {
    await lab(page, 'setQuality', preset);
    await expect.poll(async () => (await inspect(page)).waterQuality, { timeout: 30000 }).toBe(preset);
  };
  await switchQuality('low');
  expect((await lodAt(0)).lod, 'low preset never uses the closest level').toBe(1);
  // The initial Medium surface needs no spare program handle until the first switch back.
  // Exercise that path before checking that repeated round trips retain no more resources.
  await switchQuality('medium');
  await switchQuality('high');
  expect((await lodAt(0)).lod).toBe(0);
  expect((await lodAt(1)).lod).toBe(2);
  const high = await lab(page, 'sceneResources');
  await switchQuality('medium');
  await lab(page, 'nextFrames', 3);
  const medium = await lab(page, 'sceneResources');
  expect(high.textures - medium.textures, 'ship reflection and shadow targets released').toBeGreaterThanOrEqual(2);
  await switchQuality('high');
  await lab(page, 'nextFrames', 3);
  expect(await lab(page, 'sceneResources'), 'returning to High preserves resource counts').toEqual(high);
});

test('cargo: a laden ship floats lower, gathers less way and turns slower', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', sea: 'calm', windFrom: 315, windKn: 13, diag: 1 });
  const spawn = await lab(page, 'resetShip');
  const sail = async (load: number) => {
    await lab(page, 'setLoad', load);
    await lab(page, 'setHelm', { sails: 'full', rudder: 0 });
    await lab(page, 'setPose', { x: spawn.x, z: spawn.z, headingDeg: 45, speedKn: 0 }); // beam reach
    await lab(page, 'step', 45);
    let heave = 0;
    for (let i = 0; i < 20; i++) {
      await lab(page, 'step', 1);
      heave += (await inspect(page)).ship.heaveM / 20;
    }
    const before = await lab(page, 'pose');
    await lab(page, 'setHelm', { rudder: 1 });
    const after = await lab(page, 'step', 8);
    return {
      draftM: (await lab(page, 'region')).draftM,
      speedKn: before.speedKn,
      turnDeg: angleDiff(before.headingDeg, after.headingDeg),
      heaveM: heave,
    };
  };
  const empty = await sail(0);
  const laden = await sail(1);
  test.info().annotations.push({ type: 'empty', description: JSON.stringify(empty) });
  test.info().annotations.push({ type: 'laden', description: JSON.stringify(laden) });
  expect(laden.draftM).toBeGreaterThan(empty.draftM + 0.5);
  expect(laden.heaveM, 'laden hull sits lower in the water').toBeLessThan(empty.heaveM - 0.5);
  expect(laden.speedKn, 'laden ship is slower').toBeLessThan(empty.speedKn * 0.97);
  expect(laden.turnDeg, 'laden ship turns slower').toBeLessThan(empty.turnDeg * 0.95);
  expect(empty.turnDeg).toBeGreaterThan(3);

  // The diagnostics slider is the user path to the same setting.
  await page.getByTestId('diag-load').fill('0.25');
  expect((await labState(page)).loadFraction).toBe(0.25);
});

test('the first playable frame has water and a breeze sheds spray from both the sea and the bow', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const draw = gl.drawElements;
    const kinds = new WeakMap<WebGLProgram, string>();
    const canvas = () => document.querySelector('#renderCanvas') as HTMLCanvasElement;
    const link = gl.linkProgram;
    gl.linkProgram = function (program) {
      const source = this.getAttachedShaders(program)
        ?.map((shader) => this.getShaderSource(shader))
        .join(' ');
      if (source?.includes('shipCoverage') && source.includes('vLoft'))
        kinds.set(program, source.includes('#define MORPHTARGETS') ? 'rig' : 'hull');
      link.call(this, program);
    };
    gl.drawElements = function (mode, count, type, offset) {
      const program = this.getParameter(this.CURRENT_PROGRAM) as WebGLProgram;
      if (program && this.canvas === canvas()) {
        if (!kinds.has(program)) {
          const has = (name: string) => this.getUniformLocation(program, name) !== null;
          const kind =
            has('windStrength') && has('wakeMap')
              ? 'sea'
              : has('launchPhase')
                ? 'bow'
                : has('airLight') && has('phaseMap')
                  ? 'crest'
                  : '';
          kinds.set(program, kind);
        }
        const kind = kinds.get(program);
        if (kind && this.getParameter(this.DRAW_FRAMEBUFFER_BINDING) === null) {
          const data = canvas().dataset;
          if (!data[kind]) data[kind + 'Ready'] = String((window as unknown as { __aosLab: LabHook }).__aosLab.ready);
          data[kind] = String(count);
        }
      }
      return draw.call(this, mode, count, type, offset);
    };
  });
  const canvas = page.locator('#renderCanvas');
  // Low can finish linking the rig before the hull. High can draw a
  // reflection before the camera pass. Neither is ready to reveal yet.
  for (const quality of ['low', 'medium', 'high']) {
    await openLab(page, { paused: 1, quality, sea: 'breeze', windKn: 17, reducedMotion: 0 });
    for (const kind of ['sea', 'hull', 'rig']) {
      await expect(canvas, `${quality} first ${kind} draw`).toHaveAttribute(`data-${kind}-ready`, 'false');
    }
  }
  const spawn = await lab(page, 'resetShip');
  await lab(page, 'setPose', { x: spawn.x, z: spawn.z, headingDeg: 250, speedKn: 8 });
  await lab(page, 'step', 0.1);
  await expect(canvas).toHaveAttribute('data-bow', /^[1-9]\d*$/);
  await expect(canvas).toHaveAttribute('data-crest', /^[1-9]\d*$/);
  await lab(page, 'setReducedMotion', true);
  await lab(page, 'nextFrames', 2);
  await canvas.evaluate((el) => {
    el.removeAttribute('data-bow');
    el.removeAttribute('data-crest');
  });
  await lab(page, 'nextFrames', 3);
  await expect(canvas).not.toHaveAttribute('data-bow');
  await expect(canvas).not.toHaveAttribute('data-crest');
});

test('far zoom keeps moving wave detail beyond the dense water grid', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openLab(page, {
    paused: 1,
    t: 100,
    quality: 'medium',
    zoom: 1,
    heading: 250,
    orbit: 78,
    windFrom: 244,
    windKn: 13,
    sea: 'breeze',
    hour: 15,
    hud: 0,
    wildlife: 'off',
  });
  // Two open-water strips on the same bearing, clear of the ship, land and traffic.
  const strip = (y: number) => page.screenshot({ clip: { x: 240, y, width: 240, height: 36 } });
  const far = await strip(205);
  const near = await strip(320);
  await lab(page, 'step', 1);
  await lab(page, 'nextFrames', 2);
  const outer = await imageDifference(page, far, await strip(205));
  const inner = await imageDifference(page, near, await strip(320));
  test.info().annotations.push({ type: 'wave motion', description: JSON.stringify({ outer, inner }) });
  expect(inner).toBeGreaterThan(1);
  expect(outer).toBeGreaterThan(inner * 0.3);
});

test('Medium water draws with one program through calm, storm, dusk and night', async ({ page }) => {
  // Observe every simulated frame even on the software WebGL runner.
  test.setTimeout(8 * 60_000);
  await page.setViewportSize({ width: 384, height: 216 });
  await openLab(page, { paused: 1, quality: 'medium', sea: 'calm', hour: 12, hud: 0, wildlife: 'off' });
  const probe = readFileSync('../.claude/skills/ocean-lab-verify/scripts/evals/water-transitions.js', 'utf8');
  const result = await page.evaluate<unknown>('(async () => { const c=window.__aosLab.control;\n' + probe + '\n})()');
  expect(result).toEqual({ frames: 455, waterPrograms: 1, newWaterLinks: 0, missed: [] });
});

test('weather transition: sea state blends on lab time and an interrupted change starts from the blend', async ({
  page,
}) => {
  await openLab(page, {
    paused: 1,
    quality: 'medium',
    sea: 'calm',
    windKn: 4,
    windFrom: 315,
    hour: 12,
    zoom: 0.4,
    hud: 0,
  });
  // The preset retains 82% swell variance. Only the local chop responds to 4 kn.
  const windFraction = (4 * 1852) / 3600 / 17;
  const calmHeight = PRESETS.calm.significantHeightM * Math.sqrt(0.82 + 0.18 * windFraction * (2 - windFraction));
  const w = async () => (await inspect(page)).weather;
  expect((await w()).significantHeightM).toBeCloseTo(calmHeight, 3);
  const calmShot = await page.locator('canvas#renderCanvas').screenshot();

  // A running clock blends (a paused one applies at once, see below). Resume, change, pause in one task.
  await atomically(page, [['resume'], ['setEnvironment', { sea: 'storm', windKn: 35, windFromDeg: 225 }], ['pause']]);
  expect((await labState(page)).environment.seaState, 'target state changes at once').toBe('storm');
  const t0 = await w();
  expect(t0.significantHeightM, 'rendered sea has not jumped').toBeLessThan(calmHeight + 0.3);

  await lab(page, 'step', weather.transitionSec / 2);
  const half = await w();
  const midHs = (calmHeight + PRESETS.storm.significantHeightM) / 2;
  test.info().annotations.push({ type: 'half-way', description: JSON.stringify(half) });
  expect(Math.abs(half.significantHeightM - midHs), 'half-way height').toBeLessThan(0.6);
  expect(half.precipitation).toBeGreaterThan(0.2);
  expect(half.precipitation).toBeLessThan(0.7);
  expect(Math.abs(angleDiff(half.windFromDeg, (315 + 225) / 2)), 'wind veers through the blend').toBeLessThan(15);

  // Interrupt: back to calm. The new blend starts from the current mix, not from the storm preset.
  await atomically(page, [['resume'], ['setEnvironment', { sea: 'calm', windKn: 4 }], ['pause']]);
  const interrupted = await w();
  expect(Math.abs(interrupted.significantHeightM - half.significantHeightM), 'no jump on interrupt').toBeLessThan(0.3);
  await lab(page, 'step', weather.transitionSec / 2);
  const back = await w();
  expect(back.significantHeightM).toBeLessThan(interrupted.significantHeightM);
  expect(back.significantHeightM).toBeGreaterThan(calmHeight);
  await lab(page, 'step', weather.transitionSec);
  expect((await w()).significantHeightM).toBeCloseTo(calmHeight, 2);

  // Full storm: rain curtain on, heavy sea, low visibility, and a different picture.
  await atomically(page, [['resume'], ['setEnvironment', { sea: 'storm', windKn: 35 }], ['pause']]);
  await lab(page, 'step', weather.transitionSec + 1);
  await lab(page, 'nextFrames', 3);
  const storm = await inspect(page);
  expect(storm.weather.significantHeightM).toBeCloseTo(PRESETS.storm.significantHeightM, 2);
  expect(storm.weather.visibilityM).toBeCloseTo(PRESETS.storm.visibilityM, 0);
  expect(storm.effects.rain, 'rain mesh "rain" found and enabled in a storm').toBe(true);
  const stormShot = await page.locator('canvas#renderCanvas').screenshot();
  await page.screenshot({ path: test.info().outputPath('storm.png') });
  expect(await imageDifference(page, calmShot, stormShot), 'storm looks different from calm').toBeGreaterThan(4);

  // Paused clock: a change applies immediately (frame-by-frame inspection, captures).
  await lab(page, 'setEnvironment', { sea: 'calm', windKn: 4 });
  expect((await w()).significantHeightM).toBeCloseTo(calmHeight, 3);
  await lab(page, 'nextFrames', 2);
  expect((await inspect(page)).effects.rain, 'no rain in a calm').toBe(false);
});

test('a paused ship sits on the same waves after a long jump and an instant weather edit', async ({ page }) => {
  await openLab(page, {
    paused: 1,
    quality: 'medium',
    sea: 'storm',
    t: 40,
    windFrom: 244,
    windKn: 31,
    x: 0,
    z: -180,
    sails: 'furled',
    load: 0.5,
    hud: 0,
  });
  const place = { x: 550, z: -1470, headingDeg: 0, speedKn: 0 };
  const pose = async () => {
    await lab(page, 'nextFrames', 3);
    const { heaveM, pitchDeg, rollDeg } = (await inspect(page)).ship;
    return { heaveM, pitchDeg, rollDeg };
  };
  await lab(page, 'setPose', place);
  const jumped = await pose();
  // On the second reset the render grid is already at the destination.
  await lab(page, 'setPose', place);
  const local = await pose();
  expect(jumped).toEqual(local);
  await lab(page, 'setEnvironment', { sea: 'calm' });
  const calm = await pose();
  expect(Math.abs(calm.rollDeg - local.rollDeg) + Math.abs(calm.pitchDeg - local.pitchDeg)).toBeGreaterThan(0.1);
  await lab(page, 'setEnvironment', { sea: 'storm' });
  const restored = await pose();
  expect(restored.heaveM).toBeCloseTo(local.heaveM, 5);
  expect(restored.rollDeg).toBeCloseTo(local.rollDeg, 5);
  expect(restored.pitchDeg).toBeCloseTo(local.pitchDeg, 5);
});

test('wakes: the hull leaves a wake that persists, is bounded and fades after its lifetime', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'medium', sea: 'calm', zoom: 0.15, orbit: 160, hour: 15 });
  const spawn = await lab(page, 'resetShip');
  await lab(page, 'setHelm', { sails: 'full', rudder: 0 });
  // setPose then inspect in one task: any rendered frame in between records a fresh sample at 6 kn.
  const cleared = await page.evaluate(
    ({ x, z }) => {
      const c = (window as unknown as { __aosLab: LabHook }).__aosLab.control;
      c.setPose({ x, z, headingDeg: 45, speedKn: 6 });
      return c.inspect().wake.samples;
    },
    { x: spawn.x, z: spawn.z },
  );
  expect(cleared, 'setPose clears the wake').toBe(0);

  await lab(page, 'step', 12);
  const young = (await inspect(page)).wake;
  expect(young.samples).toBeGreaterThan(20);
  expect(young.oldestAgeSec).toBeGreaterThan(5);
  await lab(page, 'nextFrames', 3);
  await page.screenshot({ path: test.info().outputPath('wake-under-way.png') });

  await lab(page, 'step', 40);
  const steady = (await inspect(page)).wake;
  expect(steady.oldestAgeSec!, 'old samples expire (lifetime ≈ 5.6 s)').toBeLessThanOrEqual(5.6);
  expect(steady.samples, 'history is bounded').toBeLessThanOrEqual(80);

  // Furl and drift to a stop: the wake stays on the water behind the stopped ship, then fades out.
  await lab(page, 'setHelm', { sails: 'furled' });
  let pose = await lab(page, 'pose');
  let waited = 0;
  for (; waited < 600 && pose.speedKn > 0.2; waited += 5) pose = await lab(page, 'step', 5);
  test.info().annotations.push({ type: 'stopped', description: `${pose.speedKn.toFixed(2)} kn after ${waited} s` });
  expect(pose.speedKn, 'furled ship loses way (< 0.12 m/s records no wake)').toBeLessThanOrEqual(0.2);
  const stopped = (await inspect(page)).wake;
  expect(stopped.samples, 'wake persists after the ship stops').toBeGreaterThan(0);
  await lab(page, 'step', 25);
  expect((await inspect(page)).wake.samples, 'and has faded 25 s later').toBe(0);
});

test('reduced motion: rain, spray, flag and sail flutter calm down', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'medium', sea: 'storm', windKn: 30, reducedMotion: 0, zoom: 0.1 });
  const spawn = await lab(page, 'resetShip');
  await lab(page, 'setHelm', { sails: 'reefed', rudder: 0 });
  await lab(page, 'setPose', { x: spawn.x, z: spawn.z, headingDeg: 45, speedKn: 6 });
  await lab(page, 'step', 2);
  await lab(page, 'nextFrames', 2);
  const normal = await inspect(page);
  expect(normal.effects.rain, 'rain in a storm').toBe(true);
  expect(normal.effects.spray, 'bow spray under way').toBeGreaterThan(0);
  const normalSwing = await clothSwing(page, (i) => i.ship.cloth);
  expect(normalSwing, 'flag and luff move with time').toBeGreaterThan(0.05);

  await lab(page, 'setReducedMotion', true);
  await lab(page, 'nextFrames', 2);
  const reduced = await inspect(page);
  expect(reduced.effects.rain, 'no rain particles').toBe(false);
  expect(reduced.effects.spray, 'no spray particles').toBe(0);
  const reducedSwing = await clothSwing(page, (i) => i.ship.cloth);
  test.info().annotations.push({
    type: 'cloth swing',
    description: `normal ${normalSwing.toFixed(3)}, reduced ${reducedSwing.toFixed(3)}`,
  });
  expect(reducedSwing, 'no cyclic flag or sail flutter').toBeLessThan(0.02);

  // Camera heave follow is checked in apps/ocean-lab/src/cameraRig.test.ts: the rig integrates
  // rendered frames, and at SwiftShader's 2–4 fps a real-time window samples too little swell.
});

test('reduced motion: NPC traffic sails and flags stop fluttering', async ({ page }) => {
  // Regression for the bug found on 2026-12-07 (traffic passed no reducedMotion to updateRig);
  // fixed on main when @aos/ships started reading ctx.reducedMotion as well.
  await openLab(page, { paused: 1, quality: 'medium', reducedMotion: 1, zoom: 1 });
  const visible = (await inspect(page)).traffic.findIndex((v) => v.visible);
  expect(visible, 'a traffic vessel is drawn').toBeGreaterThanOrEqual(0);
  const swing = await clothSwing(page, (i) => i.traffic[visible]!.cloth);
  test.info().annotations.push({ type: 'traffic cloth swing (reduced motion)', description: swing.toFixed(3) });
  expect(swing).toBeLessThan(0.02);
});

test('audio: the first gesture starts sound; mute and both buses reach the output', async ({ page }) => {
  // Tap everything the app connects to the speakers with an analyser (test-side, no app hook).
  await page.addInitScript(() => {
    const w = window as unknown as { __audioTap?: AnalyserNode; __audioContexts: number };
    w.__audioContexts = 0;
    const Original = window.AudioContext;
    window.AudioContext = class extends Original {
      constructor(...args: ConstructorParameters<typeof AudioContext>) {
        super(...args);
        w.__audioContexts++;
      }
    };
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      if (args[0] instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        w.__audioTap ??= this.context.createAnalyser();
        connect.call(this, w.__audioTap);
      }
      return connect.apply(this, args);
    } as typeof AudioNode.prototype.connect;
  });
  await openLab(page, { quality: 'low', diag: 1, sea: 'rough', windKn: 20 });
  const rms = () =>
    page.evaluate(async () => {
      const w = window as unknown as { __audioTap?: AnalyserNode };
      if (!w.__audioTap) return -1;
      await new Promise((r) => setTimeout(r, 600));
      const d = new Float32Array(w.__audioTap.fftSize);
      w.__audioTap.getFloatTimeDomainData(d);
      return Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length);
    });
  const contexts = () => page.evaluate(() => (window as unknown as { __audioContexts: number }).__audioContexts);
  await lab(page, 'nextFrames', 10);
  expect(await contexts(), 'no AudioContext before a gesture').toBe(0);
  expect((await labState(page)).audio.recordings).toBe('off');

  // A real key gesture that changes nothing else (a canvas click would also set a waypoint).
  await page.getByTestId('diag-ambient').focus();
  await page.keyboard.press('ArrowLeft');
  expect(await contexts(), 'first gesture creates the AudioContext').toBe(1);
  await expect.poll(async () => (await labState(page)).audio.recordings, { timeout: 30_000 }).toBe('ready');
  const state = await page.evaluate(() => (window as unknown as { __audioTap: AnalyserNode }).__audioTap.context.state);
  expect(state).toBe('running');
  await expect.poll(rms, { timeout: 10_000, message: 'output is audible' }).toBeGreaterThan(0.002);
  const audible = await rms();

  // The mute toggle lives in the Help dialog.
  await page.getByRole('button', { name: 'Help' }).click();
  await page.getByRole('button', { name: 'Sound on' }).click();
  await expect(page.getByRole('button', { name: 'Sound off' })).toHaveAttribute('aria-pressed', 'true');
  expect((await labState(page)).audio.muted).toBe(true);
  await expect.poll(rms, { timeout: 5_000, message: 'muted output is silent' }).toBeLessThan(0.0005);
  await page.getByRole('button', { name: 'Sound off' }).click();
  await expect.poll(rms, { timeout: 5_000 }).toBeGreaterThan(0.002);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Sound on' })).toBeHidden();

  // Buses: ambient (loops) and effects (one-shots) both to 0 → silence; ambient back → audible.
  await page.getByTestId('diag-ambient').fill('0');
  await page.getByTestId('diag-effects').fill('0');
  const s = (await labState(page)).audio;
  expect([s.ambient, s.effects]).toEqual([0, 0]);
  await expect.poll(rms, { timeout: 5_000, message: 'both buses at 0 are silent' }).toBeLessThan(0.0005);
  await page.getByTestId('diag-ambient').fill('1');
  await expect.poll(rms, { timeout: 5_000, message: 'ambient bus carries the loops' }).toBeGreaterThan(0.002);
  test.info().annotations.push({ type: 'rms', description: `audible ${audible.toFixed(4)}` });
});

// Recipe: journeys/sound.md#the-ships-gulls. The gulls in company call while they are drawn, with
// no shore and no boil in hearing: `inspect().audio` gives the rate and counts the calls played.
test("sound: the ship's own gulls call in open water while they are drawn, and not at night", async ({ page }) => {
  const sound = async () => (await inspect(page)).audio;
  const settle = async () => {
    await lab(page, 'step', 0.5);
    await lab(page, 'nextFrames', 2);
  };
  // 600 m off the coast: inside the gulls' kilometre, far outside the 250 m ring the shore is heard in.
  await openLab(page, {
    paused: 1,
    diag: 1,
    quality: 'medium',
    season: 'summer',
    hour: 12,
    sea: 'breeze',
    t: 100,
    x: 1060,
    z: -420,
    heading: 180,
    sails: 'full',
    windFrom: 20,
    windKn: 8.5,
    zoom: 0.22,
  });
  expect((await sound()).gullRate, 'no sound before a gesture').toBe(0);
  await page.getByTestId('diag-ambient').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await labState(page)).audio.recordings, { timeout: 30_000 }).toBe('ready');
  await expect.poll(async () => (await sound()).running, { timeout: 15_000 }).toBe(true);

  // Six gulls in company, no boil: a call about every six seconds (0.3 a second before the 2.7 s gap).
  await settle();
  const noon = await sound();
  expect(noon.gullRecordings).toBe(5);
  expect(noon.boil.level).toBe(0);
  expect(noon.gullRate).toBeGreaterThan(0.12);
  expect(noon.gullRate).toBeLessThan(0.4);

  // Night: the gulls are not drawn, so none calls. That also shows the shore adds nothing here.
  await lab(page, 'setEnvironment', { hour: 1 });
  await settle();
  expect((await sound()).gullRate).toBe(0);
  await lab(page, 'setEnvironment', { hour: 12 });
  await settle();
  expect((await sound()).gullRate).toBeCloseTo(noon.gullRate, 5);

  // Under way with the clock running: calls are played, some and not a loop. She gathers way in
  // stepped time first (half-second steps keep the birds' flight going), so the run starts at speed.
  for (let i = 0; i < 20; i++) await lab(page, 'step', 0.5);
  await lab(page, 'nextFrames', 2);
  const before = await lab(page, 'pose');
  expect(before.speedKn).toBeGreaterThan(3);
  expect((await sound()).gullRate, 'the gulls work her wake').toBeGreaterThan(0.12);
  const played = (await sound()).gullCalls;
  const started = Date.now();
  await lab(page, 'resume');
  await expect.poll(async () => (await sound()).gullCalls, { timeout: 60_000 }).toBeGreaterThanOrEqual(played + 2);
  await lab(page, 'pause');
  const tookSec = (Date.now() - started) / 1000;
  const calls = (await sound()).gullCalls - played;
  const after = await lab(page, 'pose');
  expect(before.z - after.z, 'she sailed south meanwhile').toBeGreaterThan(1);
  expect(after.speedKn).toBeGreaterThan(3);
  expect((await sound()).gullRate, 'the gulls are still with her').toBeGreaterThan(0.12);
  // Never closer together than the 2 s gap plus half the shortest call (1.3 s).
  expect(calls).toBeLessThanOrEqual(Math.ceil(tookSec / 2.6) + 1);
  test.info().annotations.push({ type: 'gull calls', description: `${calls} in ${tookSec.toFixed(1)} s` });

  // A storm clears the sky of gulls, and their calls with them.
  await lab(page, 'setEnvironment', { sea: 'storm' });
  await settle();
  expect((await sound()).gullRate).toBe(0);
});

test('crew: work the sheets, take the capstan and rest under reduced motion', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'medium', zoom: 0, sea: 'calm', sails: 'furled', x: 0, z: -180 });
  expect((await inspect(page)).ship.crew).toMatchObject({ count: 8, lod: 'full' });
  await lab(page, 'setHelm', { sails: 'full', rudder: 0.6 });
  await lab(page, 'step', 1);
  await lab(page, 'nextFrames', 1);
  expect((await inspect(page)).ship.crew.activities).toContain('hauling');
  await lab(page, 'step', 5);
  await lab(page, 'nextFrames', 2);
  const watch = (await inspect(page)).ship.crew.activities;
  expect(watch).toContain('patrol');
  expect(watch).not.toContain('hauling');
  await lab(page, 'setAnchor', true);
  await lab(page, 'step', 18);
  await lab(page, 'setAnchor', false);
  await lab(page, 'step', 1);
  await lab(page, 'nextFrames', 1);
  expect((await inspect(page)).ship.crew.activities.filter((a) => a === 'capstan')).toHaveLength(2);
  await lab(page, 'setReducedMotion', true);
  await lab(page, 'nextFrames', 1);
  expect(new Set((await inspect(page)).ship.crew.activities)).toEqual(new Set(['idle']));
  await lab(page, 'setZoom', 1);
  await lab(page, 'nextFrames', 3);
  expect((await inspect(page)).ship.crew).toEqual({ lod: 'hidden', count: 0, activities: [] });
});

test('crew: a passing coaster carries a watch only inside the near camera band', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'medium', zoom: 0 });
  const coaster = (await inspect(page)).traffic.find((v) => v.id.startsWith('lateen-coaster'))!;
  await lab(page, 'setPose', { x: coaster.x, z: coaster.z, headingDeg: 0 });
  await lab(page, 'nextFrames', 3);
  const crew = async () => (await inspect(page)).traffic.find((v) => v.id === coaster.id)!.crew;
  expect(await crew()).toMatchObject({ lod: 'full', count: 4 });
  await lab(page, 'setZoom', 0.35);
  await lab(page, 'nextFrames', 3);
  expect(await crew()).toEqual({ lod: 'hidden', count: 0, activities: [] });
  expect((await inspect(page)).ship.crew).toMatchObject({ lod: 'simple', count: 8 });
});

test('ship lanterns use the same WebGL programs from noon through dusk and back', async ({ page }) => {
  // Keep the camera and ship still. A change of hour alone used to compile and
  // retain a second family of hull, rig and glass programs for the point lights.
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const link = gl.linkProgram;
    const programs = { linked: 0, withLamps: 0, guarded: 0 };
    Object.defineProperty(window, 'shipPrograms', { value: programs });
    gl.linkProgram = function (program) {
      const source = this.getAttachedShaders(program)
        ?.map((shader) => this.getShaderSource(shader))
        .join(' ');
      if (source?.includes('shipCoverage')) {
        programs.linked++;
        if (
          source.includes('vLoft') &&
          source.includes('#define POINTLIGHT2') &&
          source.includes('#define POINTLIGHT3')
        ) {
          programs.withLamps++;
          if (source.includes('litStern')) programs.guarded++;
        }
      }
      link.call(this, program);
    };
  });
  await openLab(page, { paused: 1, quality: 'medium', sea: 'breeze', hour: 12, zoom: 0, wildlife: 'off' });
  const links = () =>
    page.evaluate(
      () =>
        (window as unknown as { shipPrograms: { linked: number; withLamps: number; guarded: number } }).shipPrograms,
    );
  await lab(page, 'nextFrames', 6);
  const noon = await links();
  expect(noon.withLamps).toBeGreaterThanOrEqual(2);
  expect(noon.guarded, 'the hull and rig skip both unlit stern lamps in daylight').toBe(noon.withLamps);
  for (const hour of [18.5, 23, 12]) {
    await lab(page, 'setEnvironment', { hour });
    await lab(page, 'nextFrames', 4);
    expect(await links(), `linked ship programs at ${hour}`).toEqual(noon);
  }
});

test('day cycle follows simulation time, crosses midnight and can hold a selected hour', async ({ page }) => {
  await openLab(page, { paused: 1, diag: 1, quality: 'low', wildlife: 'off' });
  const cycle = page.getByTestId('diag-cycle');
  await expect(cycle).toBeChecked();
  const hour = async () => (await labState(page)).environment.timeOfDayHours;
  await lab(page, 'setEnvironment', { hour: 23.99 });
  await lab(page, 'nextFrames', 4);
  expect(await hour()).toBeCloseTo(23.99, 6);
  await lab(page, 'step', 1.8);
  expect(await hour()).toBeCloseTo(0.01, 6);
  await cycle.uncheck();
  await lab(page, 'step', 2);
  expect(await hour()).toBeCloseTo(0.01, 6);
  await cycle.check();
  await lab(page, 'step', 9);
  expect(await hour()).toBeCloseTo(0.11, 6);
});
