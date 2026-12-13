// Soak run (`make soak`): SOAK_SIM_SEC of simulated sailing (default 600 s = 10 minutes) spread over
// at least SOAK_WALL_SEC of real rendering (default 120 s), cycling weather, time of day and quality
// presets. Fails on console errors or on JS heap growth after garbage collection; reports frame
// statistics and long frames. Software WebGL: the frame times are NOT performance evidence, only a
// stutter/leak smoke signal. Real numbers come from the real-hardware profiling recipe.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, lab, openLab, test } from './support/lab';

const SIM_SEC = Number(process.env.SOAK_SIM_SEC ?? 600);
const WALL_SEC = Number(process.env.SOAK_WALL_SEC ?? 120);
/** Allowed retained-heap growth after GC. Tuning default; investigate any real growth trend. */
const MAX_HEAP_GROWTH_MB = 16;
const OUT = path.resolve(process.env.LAB_CAPTURE_DIR ?? 'lab-captures');
const SEAS = ['calm', 'breeze', 'rough', 'storm'] as const;
const PRESETS = ['medium', 'low', 'high'] as const;

test('soak: long sail without errors, stutter report and bounded heap growth', async ({ page }) => {
  await openLab(page, { sails: 'full', zoom: 0.4, quality: 'medium' });
  const settleQuality = async (preset: (typeof PRESETS)[number]) => {
    await lab(page, 'setQuality', preset);
    // The sea keeps drawing the previous program while a new one compiles.
    await expect.poll(async () => (await lab(page, 'inspect')).waterQuality, { timeout: 30_000 }).toBe(preset);
  };
  const restoreStart = async (): Promise<void> => {
    await lab(page, 'setEnvironment', { sea: 'breeze', hour: 17.5 });
    await settleQuality('medium');
  };
  const cdp = await page.context().newCDPSession(page);
  const heapMb = async (): Promise<number> => {
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    return usedSize / 1048576;
  };

  // Circle in open water near the spawn point: no shore, steady turning, wake and sail changes.
  await lab(page, 'setHelm', { sails: 'full', rudder: 0.35 });
  // Warm-up: visit every sea state and preset once, so one-time lazy creation (pools, particle
  // systems) is not counted as a leak; then measure from the starting settings.
  for (const sea of SEAS) {
    for (const preset of PRESETS) {
      await lab(page, 'setEnvironment', { sea, hour: 12 });
      await settleQuality(preset);
      await lab(page, 'nextFrames', 3);
    }
  }
  await restoreStart();
  await lab(page, 'nextFrames', 60);
  const resourcesStart = await lab(page, 'sceneResources');
  const heapStart = await heapMb();
  await lab(page, 'resetFrameStats');
  const simStart = (await lab(page, 'pose')).simTimeSec;
  const started = Date.now();
  const heapSeries: Array<{ wallSec: number; simSec: number; heapMb: number }> = [];

  let cycle = 0;
  for (;;) {
    const wallSec = (Date.now() - started) / 1000;
    const simSec = (await lab(page, 'pose')).simTimeSec - simStart;
    if (wallSec >= WALL_SEC && simSec >= SIM_SEC) break;
    // Top up simulated time in proportion to wall time, so both limits end together.
    const targetSim = Math.min(SIM_SEC, (SIM_SEC * Math.min(wallSec + 5, WALL_SEC)) / WALL_SEC);
    if (simSec < targetSim) await lab(page, 'step', Math.min(60, targetSim - simSec));
    await lab(page, 'nextFrames', 20);
    if (++cycle % 5 === 0) {
      const k = cycle / 5;
      await lab(page, 'setEnvironment', { sea: SEAS[k % SEAS.length], hour: (6 + k * 1.5) % 24 });
      if (k % 4 === 0) await lab(page, 'setQuality', PRESETS[(k / 4) % PRESETS.length]!);
      heapSeries.push({ wallSec: Math.round(wallSec), simSec: Math.round(simSec), heapMb: await heapMb() });
    }
  }

  // Back to the starting settings: Babylon object counts must not have grown.
  await restoreStart();
  await lab(page, 'nextFrames', 20);
  const resourcesEnd = await lab(page, 'sceneResources');
  const heapEnd = await heapMb();
  const stats = await lab(page, 'frameStats');
  const pose = await lab(page, 'pose');
  const report = {
    caveat: 'This accelerated voyage checks retained resources. See profile.gpu for the test renderer.',
    simulatedSec: Math.round(pose.simTimeSec - simStart),
    wallSec: Math.round((Date.now() - started) / 1000),
    heapStartMb: heapStart,
    heapEndMb: heapEnd,
    heapGrowthMb: heapEnd - heapStart,
    heapSeries,
    resourcesStart,
    resourcesEnd,
    frames: stats.session,
    finalPose: pose,
    profile: await lab(page, 'profile'),
  };
  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, 'soak-report.json'), JSON.stringify(report, null, 2));
  console.log(
    `[soak] sim ${report.simulatedSec} s over ${report.wallSec} s wall · frames ${stats.session.samples} · ` +
      `p50 ${stats.session.p50.toFixed(1)} p95 ${stats.session.p95.toFixed(1)} p99 ${stats.session.p99.toFixed(1)} ms · ` +
      `long ${stats.session.longFrames} · ` +
      `heap ${heapStart.toFixed(1)} → ${heapEnd.toFixed(1)} MB · ` +
      `scene ${JSON.stringify(resourcesStart)} → ${JSON.stringify(resourcesEnd)} · report ${path.join(OUT, 'soak-report.json')}`,
  );

  expect(report.simulatedSec).toBeGreaterThanOrEqual(SIM_SEC - 1);
  expect(stats.session.samples, 'frames rendered during the soak').toBeGreaterThan(100);
  expect(pose.grounded, 'the soak course stays in open water').toBe(false);
  expect.soft(heapEnd - heapStart, 'retained JS heap growth after GC (MB)').toBeLessThan(MAX_HEAP_GROWTH_MB);
  expect
    .soft(resourcesEnd, 'Babylon meshes/materials/textures/lights leaked by weather or preset changes')
    .toEqual(resourcesStart);
});
