// Wildlife evidence captures. Run from frontend/ in the Playwright container against this checkout's lab:
//   docker compose ... run --rm --no-deps e2e node ../tools/wildlife-view/capture.mjs <mode> [filter]
// Modes:
//   sheets   close contact sheets of every species and state from the turntable scene
//   stills   the full lab with ?wildlife=fixture: close, medium, far × dawn, day, dusk, the sea
//            alternating calm and rough (STILLS=all for every combination); `scheduled` adds the
//            scheduled pod from ?wildlife=on
//   clips    frame-stepped PNG sequences for a few of those views at 960 × 540 and 12 frames a
//            second (CLIP_SIZE, CLIP_FPS, CLIP_FRAMES; assemble with ffmpeg on the host)
//   budget   per preset: inspect() counts and animation-frame intervals with wildlife on and off
//            (ROUNDS alternating page loads), as JSON
//   draws    per preset: the engine's own draw calls per frame with the wildlife meshes hidden and
//            shown
//   soak     the lab under way with the fixtures while sea, hour and preset change: scene object
//            counts and the heap after garbage collection, start against end
// Output goes to lab-captures/wildlife-2026-12-08/ (git-ignored). Headless Chromium renders with
// SwiftShader: these prove looks and counts, never frame time.
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

// Playwright is installed for the frontend workspace, the working directory, not beside this file.
const { chromium } = createRequire(path.resolve('package.json'))('@playwright/test');

const [mode = 'sheets', filter = ''] = process.argv.slice(2);
const BASE = process.env.LAB_URL ?? 'http://127.0.0.1:5174';
const OUT = path.resolve(process.env.WILDLIFE_CAPTURE_DIR ?? 'lab-captures/wildlife-2026-12-08');
const TURNTABLE = '/@fs/app/frontend/packages/wildlife-view/src/render/turntable.ts';

const TIMES = { dawn: 6.4, day: 13.5, dusk: 18.6 };
const ZOOMS = { close: 0, medium: 0.42, far: 0.75 };
const SEAS = ['calm', 'rough'];

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
// SwiftShader on a busy machine can take minutes over one screenshot of the full lab.
page.setDefaultTimeout(600_000);
page.on('pageerror', (e) => console.error('pageerror:', e.message));
page.on('console', (m) => {
  if (m.type() === 'error') console.error('console.error:', m.text());
});

async function openLab(params) {
  const search = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  await page.goto(`${BASE}/?${search}`);
  await page.waitForFunction(() => window.__aosLab?.ready === true || window.__aosLab?.error, null, {
    timeout: 300_000,
  });
  const error = await page.evaluate(() => window.__aosLab.error);
  if (error) throw new Error(`lab failed to start: ${error}`);
}
const lab = (method, ...args) => page.evaluate(([m, a]) => window.__aosLab.control[m](...a), [method, args]);

async function underWay(seconds = 10) {
  const p = await lab('pose');
  await lab('setPose', {
    x: p.x,
    z: p.z,
    headingDeg: p.headingDeg,
    speedKn: 6,
  });
  await lab('step', seconds);
  await lab('nextFrames', 3);
}

// WILDLIFE=off repeats a still without animals, to tell their marks from the lab's own.
const WILDLIFE = process.env.WILDLIFE ?? 'fixture';
const labParams = (extra) => ({
  wildlife: WILDLIFE,
  paused: 1,
  t: 100,
  quality: 'high',
  windFrom: 315,
  windKn: 13,
  sails: 'full',
  heading: 250,
  hud: 0,
  ...extra,
});

if (mode === 'sheets') {
  await mkdir(path.join(OUT, 'sheets'), { recursive: true });
  // A module shown as text is a bare document on the lab's origin: Vite serves the turntable's
  // imports to it, but the lab itself never starts.
  await page.goto(`${BASE}/@vite/client`);
  await page.evaluate(async (url) => {
    document.body.innerHTML =
      '<canvas id="turntable" style="position:fixed;inset:0;width:100vw;height:100vh"></canvas>';
    const canvas = document.getElementById('turntable');
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    const { createTurntable } = await import(url);
    window.__turntable = createTurntable(canvas);
  }, TURNTABLE);
  const species = await page.evaluate(() => window.__turntable.species);
  const views = [
    ['side', { distanceM: 7.5, aroundDeg: 0, aboveDeg: 4 }],
    ['above', { distanceM: 9, aroundDeg: 25, aboveDeg: 55 }],
    ['below', { distanceM: 8, aroundDeg: -30, aboveDeg: -30 }],
    ['near', { distanceM: 2.6, aroundDeg: 30, aboveDeg: 18, column: 1 }],
    ['near-below', { distanceM: 2.4, aroundDeg: -35, aboveDeg: -25, column: 0 }],
    ['near-rest', { distanceM: 2.2, aroundDeg: 20, aboveDeg: 12, column: 4, low: true }],
    ['far', { distanceM: 120, aroundDeg: 0, aboveDeg: 8, quality: 'medium' }],
    ['speck', { distanceM: 420, aroundDeg: 0, aboveDeg: 8, quality: 'medium' }],
  ];
  for (const [row, id] of species.entries()) {
    if (filter && !id.includes(filter)) continue;
    for (const [name, view] of views)
      for (const timeSec of [0.31, 0.47]) {
        const stats = await page.evaluate((v) => window.__turntable.shot(v), {
          row,
          timeSec,
          ...view,
        });
        const file = path.join(OUT, 'sheets', `${id}-${name}-${timeSec}.png`);
        await page.screenshot({ path: file });
        console.log(file, JSON.stringify(stats));
      }
  }
}

if (mode === 'stills') {
  await mkdir(path.join(OUT, 'stills'), { recursive: true });
  const every = process.env.STILLS === 'all';
  for (const [t, [time, hour]] of Object.entries(TIMES).entries())
    for (const [z, [zoom, value]] of Object.entries(ZOOMS).entries())
      for (const sea of SEAS) {
        const id = `${zoom}-${time}-${sea}${WILDLIFE === 'fixture' ? '' : `-${WILDLIFE}`}`;
        if (filter ? !id.includes(filter) : !every && sea !== SEAS[(t + z) % 2]) continue;
        // Close: off the port bow looking aft, the pod in front of the ship. Wider: the port quarter.
        await openLab(
          labParams({ sea, hour, zoom: value, orbit: zoom === 'close' ? -140 : zoom === 'medium' ? -38 : -18 }),
        );
        await underWay();
        await page.screenshot({ path: path.join(OUT, 'stills', `${id}.png`) });
        const seen = await page.evaluate(() => window.__aosLab.control.inspect().wildlife);
        await writeFile(
          path.join(OUT, 'stills', `${id}.json`),
          JSON.stringify({ url: page.url(), ...seen, events: undefined }, null, 2),
        );
        console.log(id, seen.animals, 'animals', seen.drawCalls, 'draws', seen.samplesUsed, 'samples');
      }
}

if (mode === 'stills' && (!filter || 'scheduled'.includes(filter))) {
  // The scheduled path: the W1 schedule and motion from src/motion, four bottlenose dolphins.
  for (const [id, zoom, orbit] of [
    ['scheduled-close', 0, -140],
    ['scheduled-medium', 0.3, -38],
  ]) {
    await openLab({
      wildlife: 'on',
      season: 'summer',
      hour: 10,
      t: 39600,
      x: 780,
      z: -290,
      sea: 'breeze',
      paused: 1,
      quality: 'high',
      hud: 0,
      zoom,
      orbit,
    });
    await lab('step', 2);
    await lab('nextFrames', 3);
    await page.screenshot({ path: path.join(OUT, 'stills', `${id}.png`) });
    const seen = await page.evaluate(() => window.__aosLab.control.inspect().wildlife);
    await writeFile(path.join(OUT, 'stills', `${id}.json`), JSON.stringify({ url: page.url(), ...seen }, null, 2));
    console.log(id, seen.animals, 'animals', seen.drawCalls, 'draws', seen.events.length, 'events');
  }
}

if (mode === 'clips') {
  const clips = {
    'close-day-calm': { sea: 'calm', hour: TIMES.day, zoom: 0, orbit: -140 },
    'close-dusk-rough': {
      sea: 'rough',
      hour: TIMES.dusk,
      zoom: 0.08,
      orbit: -128,
    },
    'medium-dawn-calm': {
      sea: 'calm',
      hour: TIMES.dawn,
      zoom: 0.42,
      orbit: -38,
    },
    'far-day-rough': { sea: 'rough', hour: TIMES.day, zoom: 0.75, orbit: -38 },
    'close-day-reduced': {
      sea: 'calm',
      hour: TIMES.day,
      zoom: 0,
      orbit: -140,
      reducedMotion: 1,
    },
  };
  // Software rendering takes tens of seconds over a full-size frame, so clips are smaller and
  // slower than the stills by default.
  const FPS = Number(process.env.CLIP_FPS ?? 12),
    FRAMES = Number(process.env.CLIP_FRAMES ?? 24);
  const [width, height] = (process.env.CLIP_SIZE ?? '960x540').split('x').map(Number);
  await page.setViewportSize({ width, height });
  for (const [id, params] of Object.entries(clips)) {
    if (filter && !filter.split(',').some((part) => id.includes(part))) continue;
    const dir = path.join(OUT, 'clips', id);
    await mkdir(dir, { recursive: true });
    await openLab(labParams(params));
    await underWay();
    for (let f = 0; f < FRAMES; f++) {
      await lab('step', 1 / FPS);
      await lab('nextFrames', 1);
      await page.screenshot({
        path: path.join(dir, `${String(f).padStart(4, '0')}.png`),
      });
    }
    console.log(`${id}: ${FRAMES} frames at ${FPS} fps in ${dir}`);
  }
}

if (mode === 'budget') {
  await mkdir(OUT, { recursive: true });
  const ROUNDS = Number(process.env.ROUNDS ?? 1),
    FRAMES = Number(process.env.TIMING_FRAMES ?? 40);
  const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  // Intervals between animation frames while the paused lab redraws the same scene.
  const frameTimes = () =>
    page.evaluate(
      (n) =>
        new Promise((done) => {
          const out = [];
          let last;
          const tick = (t) => {
            if (last !== undefined) out.push(t - last);
            last = t;
            if (out.length < n) requestAnimationFrame(tick);
            else done(out);
          };
          requestAnimationFrame(tick);
        }),
      FRAMES,
    );
  const rows = [];
  for (const quality of ['low', 'medium', 'high']) {
    if (filter && quality !== filter) continue;
    const counts = {},
      times = { off: [], fixture: [] };
    // Off and on alternate, so drift in the machine's load lands on both.
    for (let round = 0; round < ROUNDS; round++)
      for (const wildlife of ['off', 'fixture']) {
        await openLab(labParams({ wildlife, quality, sea: 'breeze', hour: 13.5, zoom: 0.2, orbit: -140 }));
        await underWay(4);
        await lab('nextFrames', 5);
        times[wildlife].push(...(await frameTimes()));
        const seen = await page.evaluate(() => window.__aosLab.control.inspect().wildlife);
        counts[wildlife] = { ...seen, events: undefined };
      }
    const summary = (list) => {
      const sorted = [...list].sort((x, y) => x - y);
      return { frames: sorted.length, p50Ms: percentile(sorted, 0.5), p95Ms: percentile(sorted, 0.95) };
    };
    const off = summary(times.off),
      on = summary(times.fixture);
    const row = {
      quality,
      wildlifeDrawCalls: counts.fixture.drawCalls,
      ...counts.fixture,
      // SwiftShader on a shared machine: evidence that the measurement runs, not of frame time.
      swiftShaderFrameMs: { rounds: ROUNDS, off, on, p95DifferenceMs: on.p95Ms - off.p95Ms },
    };
    rows.push(row);
    console.log(JSON.stringify(row));
    await writeFile(path.join(OUT, `budget-${quality}.json`), JSON.stringify(row, null, 2));
  }
}

if (mode === 'draws') {
  // What the engine counts, against what inspect() reports. The lab is paused, so the animals stay
  // where they are; a layer mask hides the wildlife meshes without the renderer noticing.
  await mkdir(OUT, { recursive: true });
  await openLab(labParams({ wildlife: 'fixture', quality: 'high', sea: 'breeze', hour: 13.5, zoom: 0.2, orbit: -140 }));
  await underWay();
  const rows = [];
  for (const quality of ['low', 'medium', 'high']) {
    await lab('setQuality', quality);
    await lab('nextFrames', 5);
    const row = await page.evaluate(async () => {
      const control = window.__aosLab.control;
      const url = performance
        .getEntriesByType('resource')
        .map((r) => r.name)
        .find((n) => n.includes('@babylonjs_core_Engines_engine.js'));
      const { Engine } = await import(url);
      const meshes = Engine.LastCreatedScene.meshes.filter((m) => m.name.startsWith('wildlife'));
      // Babylon resets its draw-call counter each frame only when a SceneInstrumentation exists.
      // The lab has none, so frameStats().window.drawCalls is a running total since the engine was
      // made, and the calls in one frame are the difference between two readings.
      const FRAMES = 4;
      const perFrame = async (mask) => {
        for (const m of meshes) m.layerMask = mask;
        const before = control.frameStats().window.drawCalls;
        await control.nextFrames(FRAMES);
        return (control.frameStats().window.drawCalls - before) / FRAMES;
      };
      const shown = [],
        hidden = [];
      for (let i = 0; i < 3; i++) {
        hidden.push(await perFrame(0));
        shown.push(await perFrame(0x0fffffff));
      }
      const seen = control.inspect().wildlife;
      return {
        sceneDrawCallsPerFrame: { wildlifeHidden: hidden, wildlifeShown: shown },
        engineDrawCallsFromWildlife: shown.map((n, i) => n - hidden[i]),
        reportedDrawCalls: seen.drawCalls,
        animals: seen.animals,
        meshes: meshes.filter((m) => m.isEnabled()).map((m) => `${m.name}: ${m.thinInstanceCount ?? 0}`),
      };
    });
    rows.push({ quality, ...row });
    console.log(JSON.stringify(rows.at(-1)));
  }
  await writeFile(path.join(OUT, 'draws.json'), JSON.stringify(rows, null, 2));
}

if (mode === 'soak') {
  // The lab under way with the fixtures while sea, hour and preset change, the way e2e/soak.spec.ts
  // does it: Babylon object counts and the heap after garbage collection must end where they began.
  const CYCLES = Number(process.env.SOAK_CYCLES ?? 24);
  const presets = ['medium', 'low', 'high'],
    seas = ['calm', 'breeze', 'rough'];
  await mkdir(OUT, { recursive: true });
  await openLab({ ...labParams({ sea: 'breeze', hour: 13.5, zoom: 0.3, orbit: -38, quality: 'medium' }), paused: 0 });
  const cdp = await page.context().newCDPSession(page);
  const heapMb = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576;
  };
  const start = async () => {
    await lab('setEnvironment', { sea: 'breeze', hour: 13.5 });
    await lab('setQuality', 'medium');
    await lab('nextFrames', 5);
  };
  // Warm-up: every preset and sea once, so one-time creation is not counted as growth.
  for (const quality of presets)
    for (const sea of seas) {
      await lab('setEnvironment', { sea, hour: 12 });
      await lab('setQuality', quality);
      await lab('nextFrames', 2);
    }
  await start();
  const resourcesStart = await lab('sceneResources'),
    heapStart = await heapMb(),
    simStart = (await lab('pose')).simTimeSec;
  const series = [];
  let frames = 0;
  for (let cycle = 0; cycle < CYCLES; cycle++) {
    await lab('setEnvironment', { sea: seas[cycle % seas.length], hour: (6 + cycle * 1.5) % 24 });
    if (cycle % 2 === 0) await lab('setQuality', presets[(cycle / 2) % presets.length]);
    await lab('step', 20);
    await lab('nextFrames', 10);
    frames += 10;
    const seen = await page.evaluate(() => window.__aosLab.control.inspect().wildlife);
    series.push({ cycle, animals: seen.animals, drawCalls: seen.drawCalls, heapMb: await heapMb() });
  }
  await start();
  const report = {
    caveat: 'Headless software WebGL (SwiftShader): a leak and error check, not performance evidence.',
    simulatedSec: Math.round((await lab('pose')).simTimeSec - simStart),
    framesRendered: frames,
    resourcesStart,
    resourcesEnd: await lab('sceneResources'),
    heapStartMb: heapStart,
    heapEndMb: await heapMb(),
    series,
  };
  await writeFile(path.join(OUT, 'soak.json'), JSON.stringify(report, null, 2));
  console.log(
    `soak: ${report.simulatedSec} s simulated, ${frames} frames, heap ${heapStart.toFixed(1)} -> ${report.heapEndMb.toFixed(1)} MB, ` +
      `scene ${JSON.stringify(resourcesStart)} -> ${JSON.stringify(report.resourcesEnd)}`,
  );
}

await browser.close();
