// Run in the verification skill's e2e container. An optional Vite module directory supplies
// previous waves.ts and dispersion.ts for a paired comparison on identical positions and weather.
import assert from 'node:assert/strict';
import process from 'node:process';
import { chromium } from 'playwright';

const url = new URL(process.env.LAB_URL ?? 'http://127.0.0.1:5174');
url.search = 'wildlife=on&season=summer&hour=10&t=39600&x=780&z=-290&quality=medium&paused=1&sea=breeze';
const baseline = process.argv[2] ?? '';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  // Capture the same production sampler and world passed to the wildlife system without adding a lab API.
  await page.route('**/src/wildlife.ts*', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const factory = 'export async function createLabWildlife(scene, params, options) {';
    assert.ok(source.includes(factory), 'Missing wildlife composition hook');
    await route.fulfill({ response, body: source.replace(factory, factory + '\nwindow.samplerProbe = options;') });
  });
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
      const { Spectrum } = await import(baseline + '/waves.ts');
      const { PhaseAtlas } = await import(baseline + '/dispersion.ts');
      const previous = new Spectrum();
      previous.a.splice(0, previous.a.length, ...current.a);
      previous.k.splice(0, previous.k.length, ...current.k);
      previous.updateSamplingWeights?.();
      previous.depthAt = current.depthAt;
      previous.atlas = new PhaseAtlas(current.atlas.bounds, current.depthAt, current.atlas.size);
      variants.previous = previous;
    }
    const { createWildlifeMotion } = await import('/@fs/app/frontend/packages/wildlife-view/src/motion/index.ts');
    const pos = options.ship().pos;
    const flocks = Array.from({ length: 18 }, (_, i) => ({
      key: 'probe/' + i,
      speciesId: 'scopolis-shearwater',
      layer: 'cell',
      count: 6,
      startUtcSec: 39000,
      endUtcSec: 42000,
      track: { kind: 'loiter', centre: pos, radiusM: 0, periodSec: 0 },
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
    if (fixture.animals !== 41 || coordinates.length !== 48) throw Error('Saturation fixture changed');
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
    const costs = {};
    for (const operation of ['motion', 'heightAt', 'sample']) {
      const keys = Object.keys(variants).filter((name) => operation !== 'sample' || name !== 'flat');
      const times = Object.fromEntries(keys.map((name) => [name, []]));
      for (let i = 0; i < 80; i++) {
        const order = i % 2 ? [...keys].reverse() : keys;
        for (const name of order) {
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
      costs[operation] = Object.fromEntries(
        keys.map((name) => {
          const sorted = times[name].sort((a, b) => a - b);
          return [name, { medianMs: sorted[35], p95Ms: sorted[66] }];
        }),
      );
    }
    return {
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
  assert.ok(report.maxHeightDifferenceM < 0.0005, 'Compared samplers differ by over half a millimetre');
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
