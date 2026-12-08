// Run in the verification skill's e2e container. An optional Vite module directory supplies
// previous waves.ts and dispersion.ts for a paired comparison on identical positions and weather.
import assert from 'node:assert/strict';
import process from 'node:process';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { chromium } from 'playwright';

// Build the ordinary app with one benchmark-only export at the wildlife composition point.
const root = fileURLToPath(new URL('../../../apps/ocean-lab/', import.meta.url));
const motionModule = fileURLToPath(new URL('../../wildlife-view/src/motion/index.ts', import.meta.url));
const outDir = await mkdtemp(join(tmpdir(), 'aos-sampler-'));
const baseline = process.argv[2]?.replace(/^\/@fs/, '');
const config = {
  root,
  configFile: join(root, 'vite.config.ts'),
  build: { outDir, emptyOutDir: true, sourcemap: false },
  logLevel: 'warn',
  plugins: [
    {
      name: 'sampler-benchmark',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/apps/ocean-lab/src/wildlife.ts')) return;
        const hook = '  const mode = params.wildlife';
        assert.ok(code.includes(hook), 'Missing wildlife composition point');
        const imports = baseline
          ? `import {Spectrum} from ${JSON.stringify(join(baseline, 'waves.ts'))};
      import {PhaseAtlas} from ${JSON.stringify(join(baseline, 'dispersion.ts'))};`
          : '';
        return (
          `import {createWildlifeMotion} from ${JSON.stringify(motionModule)};
${imports}
` +
          code.replace(
            hook,
            `  window.samplerProbe={...options,createWildlifeMotion${baseline ? ',Spectrum,PhaseAtlas' : ''}};
` + hook,
          )
        );
      },
    },
  ],
};
let server, browser;
try {
  await build(config);
  server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
  const url = new URL('http://127.0.0.1:' + server.httpServer.address().port);
  url.search = 'wildlife=on&season=summer&hour=10&t=39600&x=780&z=-290&quality=medium&paused=1&sea=breeze';
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url.href);
  await page.waitForFunction(() => window.__aosLab?.ready && !!window.samplerProbe, null, { timeout: 180000 });
  const report = await page.evaluate(async (baseline) => {
    const options = window.samplerProbe;
    const c = window.__aosLab.control;
    c.setEnvironment({ sea: 'rough' });
    await c.nextFrames(2);
    const current = options.sampler;
    const variants = { current, flat: { heightAt: () => 0 } };
    if (baseline) {
      const { Spectrum, PhaseAtlas } = options;
      const previous = new Spectrum();
      const stride = previous.a.length / 12;
      for (let i = 0; i < 12; i++) for (let j = 0; j < 3; j++) previous.a[stride * i + j] = current.a[3 * i + j];
      previous.k.splice(0, previous.k.length, ...current.k);
      previous.updateSamplingWeights?.();
      previous.depthAt = current.depthAt;
      if (previous.footprint) Object.assign(previous.footprint, current.footprint);
      previous.atlas = new PhaseAtlas(current.atlas.bounds, current.depthAt, current.atlas.size);
      variants.previous = previous;
    }
    const { createWildlifeMotion } = options;
    const pos = options.ship().pos;
    const flocks = Array.from({ length: 18 }, (_, i) => ({
      key: 'probe/' + i,
      speciesId: 'scopolis-shearwater',
      layer: 'cell',
      count: 6,
      startUtcSec: 39000,
      endUtcSec: 42000,
      track: {
        kind: 'loiter',
        centre: { x: pos.x + ((i % 5) - 2) * 42, z: pos.z + (Math.floor(i / 5) - 1) * 37 },
        radiusM: 0,
        periodSec: 0,
      },
    }));
    const frame = { timeSec: 39600, dtSec: 1 / 60, reducedMotion: false, camera: { globalPosition: pos } };
    function flockMotion(sampler) {
      const motion = createWildlifeMotion({ ...options, quality: 'medium', sampler });
      motion.setEvents(flocks, { season: 'summer', dayPhase: 'day', seaState: 'rough', visibilityM: 5400 }, 39600);
      return motion;
    }
    const coordinates = [];
    const fixture = flockMotion({
      heightAt(x, z) {
        coordinates.push([x, z]);
        return 0;
      },
    });
    fixture.update(frame);
    const atlas = current.atlas;
    const cell = (x, z) =>
      [
        Math.round(((x - atlas.bounds.minX) * (atlas.size - 1)) / (atlas.bounds.maxX - atlas.bounds.minX)),
        Math.round(((z - atlas.bounds.minZ) * (atlas.size - 1)) / (atlas.bounds.maxZ - atlas.bounds.minZ)),
      ].join('/');
    const visitedCells = new Set(coordinates.map(([x, z]) => cell(x, z))).size;
    if (coordinates.length !== 48 || visitedCells < 4)
      throw Error(
        'Unsaturated or clustered fixture ' + JSON.stringify([fixture.animals, coordinates.length, visitedCells]),
      );
    const motion = Object.fromEntries(Object.entries(variants).map(([name, sampler]) => [name, flockMotion(sampler)]));
    let checksum = 0,
      maxHeightDifferenceM = 0;
    for (const [x, z] of coordinates)
      for (let j = 0; j < 20 && variants.previous; j++) {
        const t = 39600 + j / 3;
        maxHeightDifferenceM = Math.max(
          maxHeightDifferenceM,
          Math.abs(current.heightAt(x, z, t) - variants.previous.heightAt(x, z, t)),
        );
      }
    const operations = ['motion', 'heightAt', 'sample'];
    const batches = Object.fromEntries(
      operations.map((op) => [
        op,
        Object.fromEntries(
          Object.keys(variants)
            .filter((name) => op !== 'sample' || name !== 'flat')
            .map((name) => [name, []]),
        ),
      ]),
    );
    for (let i = 0; i < 80; i++) {
      for (let k = 0; k < operations.length; k++) {
        const operation = operations[(i + k) % operations.length],
          times = batches[operation];
        const keys = Object.keys(times);
        for (const name of i % 2 ? keys.reverse() : keys) {
          const sampler = variants[name],
            flock = motion[name];
          const start = performance.now();
          for (let j = 0; j < 20; j++) {
            frame.timeSec = 39600 + (i * 20 + j) / 60;
            if (operation === 'motion') flock.update(frame);
            else
              for (let h = 0; h < coordinates.length; h++) {
                const x = coordinates[h][0],
                  z = coordinates[h][1];
                checksum +=
                  operation === 'heightAt'
                    ? sampler.heightAt(x, z, frame.timeSec)
                    : sampler.sample(x, z, frame.timeSec).normal.y;
              }
          }
          const ms = (performance.now() - start) / (operation === 'motion' ? 20 : 20 * coordinates.length);
          if (i >= 10) times[name].push(ms);
        }
      }
    }
    const costs = {};
    for (const [operation, times] of Object.entries(batches)) {
      costs[operation] = Object.fromEntries(
        Object.keys(times).map((name) => {
          const sorted = times[name].sort((a, b) => a - b);
          return [name, { medianMs: sorted[35], p95Ms: sorted[66] }];
        }),
      );
    }
    return {
      visitedCells,
      animals: fixture.animals,
      samples: coordinates.length,
      measuredBatches: 70,
      checksum,
      maxHeightDifferenceM,
      costs,
    };
  }, baseline);
  assert.deepEqual(errors, []);
  assert.ok(Number.isFinite(report.checksum) && report.checksum !== 0);
  // Old renderers may use different distance filters. Report that difference with their timing.
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  await server?.close();
  await rm(outDir, { recursive: true, force: true });
}
