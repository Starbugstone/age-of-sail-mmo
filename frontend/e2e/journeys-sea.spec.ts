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

/** Largest swing of any cloth morph weight across samples taken after each simulated step and frame. */
async function clothSwing(page: Page, pick: (i: Awaited<ReturnType<typeof inspect>>) => Record<string, number>) {
  const samples: Record<string, number>[] = [];
  for (let i = 0; i < 8; i++) {
    await lab(page, 'step', 0.25);
    await lab(page, 'nextFrames', 1);
    samples.push(pick(await inspect(page)));
  }
  let swing = 0;
  for (const name of Object.keys(samples[0]!)) {
    const values = samples.map((s) => s[name] ?? 0);
    swing = Math.max(swing, Math.max(...values) - Math.min(...values));
  }
  return swing;
}

const inspect = (page: Page) => lab(page, 'inspect');

test('traffic: NPC vessels spawn on open-water routes, draw near the ship and keep sailing', async ({ page }) => {
  await openLab(page, { quality: 'low' });
  expect((await inspect(page)).traffic, 'low preset sails two vessels').toHaveLength(2);

  await openLab(page, { quality: 'medium', zoom: 1 });
  const draft = (await lab(page, 'region')).draftM;
  const start = await inspect(page);
  expect(start.traffic, 'medium preset sails four vessels').toHaveLength(4);
  const ship = await lab(page, 'pose');
  for (const v of start.traffic) {
    expect(v.elevationM, `${v.id} starts in deep water`).toBeLessThan(-draft);
    expect(v.grounded).toBe(false);
    const near = Math.hypot(v.x - ship.x, v.z - ship.z) < 6000;
    expect(v.visible, `${v.id} drawn only within 6 km of the camera focus`).toBe(near);
    if (near) expect(v.lod, `${v.id} has an active detail level`).not.toBeNull();
  }
  // Minimap and chart markers come from the same state (`__aosLab.traffic`).
  expect((await labState(page)).traffic.map((t) => t.id)).toEqual(start.traffic.map((t) => t.id));

  // Traffic advances with rendered frames on real time (not with control.step), so wait.
  const moved = new Map<string, number>();
  await expect
    .poll(
      async () => {
        const now = await inspect(page);
        for (const v of now.traffic) {
          expect(v.elevationM, `${v.id} never sails onto land or shoal`).toBeLessThan(-draft);
          expect(v.grounded, `${v.id} never grounds`).toBe(false);
          const s = start.traffic.find((t) => t.id === v.id)!;
          moved.set(v.id, Math.hypot(v.x - s.x, v.z - s.z));
        }
        return Math.min(...moved.values());
      },
      { timeout: 90_000, intervals: [2_000], message: 'every vessel moves at least 10 m' },
    )
    .toBeGreaterThan(10);
  test.info().annotations.push({
    type: 'traffic moved (m)',
    description: [...moved].map(([id, d]) => `${id} ${d.toFixed(0)}`).join(', '),
  });
  await page.screenshot({ path: test.info().outputPath('traffic-far-zoom.png') });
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

  await lab(page, 'setQuality', 'low');
  expect((await lodAt(0)).lod, 'low preset never uses the closest level').toBe(1);
  await lab(page, 'setQuality', 'high');
  expect((await lodAt(0)).lod).toBe(0);
  expect((await lodAt(1)).lod).toBe(2);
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

test('weather transition: sea state blends on lab time and an interrupted change starts from the blend', async ({
  page,
}) => {
  await openLab(page, { paused: 1, quality: 'medium', sea: 'calm', hour: 12, zoom: 0.4, hud: 0 });
  const w = async () => (await inspect(page)).weather;
  expect((await w()).significantHeightM).toBeCloseTo(PRESETS.calm.significantHeightM, 3);
  const calmShot = await page.locator('canvas#renderCanvas').screenshot();

  // A running clock blends (a paused one applies at once, see below). Resume, change, pause in one task.
  await atomically(page, [['resume'], ['setEnvironment', { sea: 'storm', windFromDeg: 225 }], ['pause']]);
  expect((await labState(page)).environment.seaState, 'target state changes at once').toBe('storm');
  const t0 = await w();
  expect(t0.significantHeightM, 'rendered sea has not jumped').toBeLessThan(PRESETS.calm.significantHeightM + 0.3);

  await lab(page, 'step', weather.transitionSec / 2);
  const half = await w();
  const midHs = (PRESETS.calm.significantHeightM + PRESETS.storm.significantHeightM) / 2;
  test.info().annotations.push({ type: 'half-way', description: JSON.stringify(half) });
  expect(Math.abs(half.significantHeightM - midHs), 'half-way height').toBeLessThan(0.6);
  expect(half.precipitation).toBeGreaterThan(0.2);
  expect(half.precipitation).toBeLessThan(0.7);
  expect(Math.abs(angleDiff(half.windFromDeg, (315 + 225) / 2)), 'wind veers through the blend').toBeLessThan(15);

  // Interrupt: back to calm. The new blend starts from the current mix, not from the storm preset.
  await atomically(page, [['resume'], ['setEnvironment', { sea: 'calm' }], ['pause']]);
  const interrupted = await w();
  expect(Math.abs(interrupted.significantHeightM - half.significantHeightM), 'no jump on interrupt').toBeLessThan(0.3);
  await lab(page, 'step', weather.transitionSec / 2);
  const back = await w();
  expect(back.significantHeightM).toBeLessThan(interrupted.significantHeightM);
  expect(back.significantHeightM).toBeGreaterThan(PRESETS.calm.significantHeightM);
  await lab(page, 'step', weather.transitionSec);
  expect((await w()).significantHeightM).toBeCloseTo(PRESETS.calm.significantHeightM, 2);

  // Full storm: rain curtain on, heavy sea, low visibility, and a different picture.
  await atomically(page, [['resume'], ['setEnvironment', { sea: 'storm' }], ['pause']]);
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
  await lab(page, 'setEnvironment', { sea: 'calm' });
  expect((await w()).significantHeightM).toBeCloseTo(PRESETS.calm.significantHeightM, 3);
  await lab(page, 'nextFrames', 2);
  expect((await inspect(page)).effects.rain, 'no rain in a calm').toBe(false);
});

test('wave agreement: the shared GLSL surface and the CPU sampler give the same sea', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low' });
  // Undisplaced points p; the shader returns the displacement at p, the CPU inverts it.
  const points: number[] = [];
  for (let i = 0; i < 64; i++) points.push(-1900 + ((i * 7919) % 3800), -3400 + ((i * 104729) % 3800));
  const cases = [
    { sea: 'breeze', t: 100 },
    { sea: 'storm', t: 100 },
    { sea: 'storm', t: 3 * 86400 + 123.4 }, // multi-day regional clock: the folded phase path
  ];
  const results = await page.evaluate(waveAgreement, { cases, points, presets: PRESETS, seed: weather.seed });
  for (const r of results) {
    test.info().annotations.push({
      type: `${r.sea} t=${r.t}`,
      description: `max |GPU − CPU| height ${r.worst.toFixed(5)} m${r.naiveWorst === null ? '' : `; unfolded float32 clock ${r.naiveWorst.toFixed(3)} m`}`,
    });
    expect(r.worst, `${r.sea} at t=${r.t}: shader height = CPU height at the displaced point`).toBeLessThan(0.01);
    // Calibration: raw phases with the unfolded clock disagree, so the check is sensitive.
    if (r.naiveWorst !== null) expect(r.naiveWorst).toBeGreaterThan(0.05);
  }
});

/**
 * In-page. Imports the lab's own `waves.ts` from the Vite dev server (the URL the app already
 * loaded), evaluates `surface()` from its GLSL with transform feedback on a separate WebGL 2
 * context, and compares with `Spectrum.heightAt` at the displaced points.
 */
async function waveAgreement(o: {
  cases: { sea: string; t: number }[];
  points: number[];
  presets: Record<string, unknown>;
  seed: number;
}) {
  const names = performance.getEntriesByType('resource').map((e) => e.name);
  // The exact module if it is still in the resource timing buffer, else built from any package URL.
  const base = names.map((n) => /^(.*\/packages\/)[a-z-]+\/src\//.exec(n)?.[1]).find(Boolean);
  const url =
    names.find((n) => /\/packages\/ocean\/src\/waves\.ts(\?|$)/.test(n)) ??
    (base ? `${base}ocean/src/waves.ts` : undefined);
  if (!url) throw new Error('waves.ts not among loaded modules: this journey needs the Vite dev server (run.sh)');
  type SpectrumLike = {
    k: number[];
    a: number[];
    shaderK: number[];
    configure(w: unknown, wind: { fromRad: number; speedMs: number }, seed: number): void;
    shaderTime(t: number): number;
    heightAt(x: number, z: number, t: number): number;
  };
  const mod = (await import(/* @vite-ignore */ url)) as {
    Spectrum: new () => SpectrumLike;
    waveGLSL: string;
  };
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) throw new Error('no WebGL 2');
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'compile');
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(
    prog,
    compile(
      gl.VERTEX_SHADER,
      `#version 300 es
precision highp float;
in vec2 p; out vec3 offsetOut;
${mod.waveGLSL}
void main(){ vec3 off, n; float c; surface(p, off, n, c); offsetOut = off; gl_Position = vec4(0.); }`,
    ),
  );
  gl.attachShader(
    prog,
    compile(gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float; out vec4 c; void main(){ c = vec4(0.); }`),
  );
  gl.transformFeedbackVaryings(prog, ['offsetOut'], gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
  gl.useProgram(prog);
  const n = o.points.length / 2;
  const input = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, input);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(o.points), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const out = gl.createBuffer();
  gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, out);
  gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, n * 12, gl.STATIC_READ);
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out);
  gl.enable(gl.RASTERIZER_DISCARD);
  const gpu = (k: number[], a: number[], seconds: number): Float32Array => {
    gl.uniform4fv(gl.getUniformLocation(prog, 'waveK'), new Float32Array(k));
    gl.uniform4fv(gl.getUniformLocation(prog, 'waveA'), new Float32Array(a));
    gl.uniform1f(gl.getUniformLocation(prog, 'waveSeconds'), seconds);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, n);
    gl.endTransformFeedback();
    const result = new Float32Array(n * 3);
    gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, result);
    return result;
  };
  const worstError = (s: SpectrumLike, offsets: Float32Array, t: number): number => {
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const cpu = s.heightAt(o.points[2 * i]! + offsets[3 * i]!, o.points[2 * i + 1]! + offsets[3 * i + 2]!, t);
      worst = Math.max(worst, Math.abs(cpu - offsets[3 * i + 1]!));
    }
    return worst;
  };
  const wind = { fromRad: (315 * Math.PI) / 180, speedMs: 12 };
  const results = o.cases.map((c) => {
    const s = new mod.Spectrum();
    s.configure(o.presets[c.sea], wind, o.seed);
    const seconds = s.shaderTime(c.t); // also folds whole intervals into shaderK, as the ocean does
    const worst = worstError(s, gpu(s.shaderK, s.a, seconds), c.t);
    const naiveWorst = c.t > 86400 ? worstError(s, gpu(s.k, s.a, c.t), c.t) : null;
    return { ...c, worst, naiveWorst };
  });
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return results;
}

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
  expect(young.oldestAgeSec).toBeGreaterThan(10);
  await lab(page, 'nextFrames', 3);
  await page.screenshot({ path: test.info().outputPath('wake-under-way.png') });

  await lab(page, 'step', 40);
  const steady = (await inspect(page)).wake;
  expect(steady.oldestAgeSec!, 'old samples expire (lifetime ≈ 24 s)').toBeLessThanOrEqual(24.5);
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

test('reduced motion: rain, spray, flag and sail flutter and camera heave all calm down', async ({ page }) => {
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

  // Camera: heave follow is damped (real time; the rig integrates rendered frames, not control.step).
  const heaveRange = async (on: boolean): Promise<number> => {
    await lab(page, 'setReducedMotion', on);
    await lab(page, 'resume');
    const ys: number[] = [];
    for (let i = 0; i < 16; i++) {
      await page.waitForTimeout(400);
      ys.push((await lab(page, 'camera')).targetY);
    }
    await lab(page, 'pause');
    return Math.max(...ys) - Math.min(...ys);
  };
  const camNormal = await heaveRange(false);
  const camReduced = await heaveRange(true);
  test.info().annotations.push({
    type: 'camera target y range',
    description: `normal ${camNormal.toFixed(3)} m, reduced ${camReduced.toFixed(3)} m`,
  });
  expect(camNormal).toBeGreaterThan(0.05);
  expect(camReduced, 'camera follows heave far less').toBeLessThan(camNormal * 0.5);
});

test('reduced motion: NPC traffic sails and flags stop fluttering', async ({ page }) => {
  // Known app bug (2026-12-07): TrafficFleet.update passes no reducedMotion to ShipVisual.updateRig,
  // so NPC flags keep waving. Remove test.fail() when apps/ocean-lab/src/traffic.ts is fixed.
  test.fail(true, 'traffic.ts does not forward reducedMotion to updateRig');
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

  await page.locator('canvas#renderCanvas').click({ position: { x: 800, y: 300 } });
  expect(await contexts(), 'first gesture creates the AudioContext').toBe(1);
  await expect.poll(async () => (await labState(page)).audio.recordings, { timeout: 30_000 }).toBe('ready');
  const state = await page.evaluate(() => (window as unknown as { __audioTap: AnalyserNode }).__audioTap.context.state);
  expect(state).toBe('running');
  await expect.poll(rms, { timeout: 10_000, message: 'output is audible' }).toBeGreaterThan(0.002);
  const audible = await rms();

  const mute = page.getByRole('button', { name: 'Sound on' });
  await mute.click();
  await expect(page.getByRole('button', { name: 'Sound off' })).toHaveAttribute('aria-pressed', 'true');
  expect((await labState(page)).audio.muted).toBe(true);
  await expect.poll(rms, { timeout: 5_000, message: 'muted output is silent' }).toBeLessThan(0.0005);
  await page.getByRole('button', { name: 'Sound off' }).click();
  await expect.poll(rms, { timeout: 5_000 }).toBeGreaterThan(0.002);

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

test('context loss: the scene comes back after the GPU context is lost and restored', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', zoom: 0.3, hour: 15 });
  await lab(page, 'nextFrames', 3);
  const before = await page.locator('canvas#renderCanvas').screenshot();
  await page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas#renderCanvas')!;
    const ext = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context');
    if (!ext) throw new Error('WEBGL_lose_context unavailable');
    ext.loseContext();
    await new Promise((r) => setTimeout(r, 500));
    ext.restoreContext();
  });
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.querySelector<HTMLCanvasElement>('canvas#renderCanvas')!.getContext('webgl2')!.isContextLost(),
      ),
    )
    .toBe(false);
  await lab(page, 'nextFrames', 10);
  const after = await page.locator('canvas#renderCanvas').screenshot();
  await page.screenshot({ path: test.info().outputPath('after-context-restore.png') });
  const diff = await imageDifference(page, before, after);
  test.info().annotations.push({ type: 'before vs after restore', description: `mean abs diff ${diff.toFixed(2)}` });
  expect(diff, 'the restored frame matches the frame before the loss').toBeLessThan(3);
  expect((await labState(page)).error).toBeNull();
  // The simulation still steps after the restore.
  expect((await lab(page, 'step', 2)).simTimeSec).toBeGreaterThan(0);
});
