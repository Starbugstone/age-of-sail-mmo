// Run in the lab's Docker e2e runner. Read the submitted WebGL draw so a working Help toggle
// with a disconnected ocean hook still fails.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { mkdir, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { chromium } from 'playwright';

const url = new URL(process.env.LAB_URL ?? 'http://127.0.0.1:5174');
url.search = 'paused=1&quality=medium&t=100&zoom=.28&hour=15&sea=breeze&windFrom=90&windKn=13&reducedMotion=0';
const output = process.env.WIND_PROBE_OUTPUT ?? 'lab-captures/wind/hud';
await mkdir(output, { recursive: true });
const browser = await chromium.launch(
  process.env.PROBE_BROWSER === 'msedge'
    ? { channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--disable-software-rasterizer'] }
    : { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
);
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_OPERATION')) errors.push(m.text());
  });
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const drawSurface = proto.drawElements;
    proto.drawElements = function (mode, count, type, offset) {
      drawSurface.call(this, mode, count, type, offset);
      if (window.windWaterPainted) return;
      const program = this.getParameter(this.CURRENT_PROGRAM);
      if (program && this.getUniformLocation(program, 'patchOffset')) {
        window.windWaterPainted = true;
        window.windGridEdge = this.getUniform(program, this.getUniformLocation(program, 'gridEdge'));
      }
    };
    const draw = proto.drawElementsInstanced;
    proto.drawElementsInstanced = function (mode, count, type, offset, instances) {
      const program = this.getParameter(this.CURRENT_PROGRAM);
      if (!this.getUniformLocation(program, 'trailStatic')) {
        draw.call(this, mode, count, type, offset, instances);
        return;
      }
      window.windTrailPainted = true;
      if (!window.windDraws && !window.windFixture) {
        draw.call(this, mode, count, type, offset, instances);
        return;
      }
      const uniform = (name) => this.getUniform(program, this.getUniformLocation(program, name));
      const packed = new Float32Array(instances * 16);
      const previousBuffer = this.getParameter(this.ARRAY_BUFFER_BINDING);
      const matrix = this.getVertexAttrib(
        this.getAttribLocation(program, 'world3'),
        this.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING,
      );
      this.bindBuffer(this.ARRAY_BUFFER, matrix);
      this.getBufferSubData(this.ARRAY_BUFFER, 0, packed);
      const fixture = window.windFixture;
      if (fixture) {
        const view = uniform('view');
        const x = fixture.x * fixture.depth;
        const y = fixture.y * fixture.depth;
        const lateral = Math.hypot(view[0], view[8]);
        const origin = [0, 4, 8].map(
          (i) => view[i] * (x - view[12]) + view[i + 1] * (y - view[13]) + view[i + 2] * (fixture.depth - view[14]),
        );
        // Draw one straight ribbon with the live shader, at a controlled position relative to the camera.
        const ribbon = new Float32Array([
          fixture.length,
          0.5,
          1,
          0.5,
          0,
          0,
          fixture.halfWidthM,
          0,
          view[0] / lateral,
          0.5,
          view[8] / lateral,
          0,
          ...origin,
          1,
        ]);
        const width = this.drawingBufferWidth;
        const height = this.drawingBufferHeight;
        const before = new Uint8Array(width * height * 4);
        const after = new Uint8Array(before.length);
        this.readPixels(0, 0, width, height, this.RGBA, this.UNSIGNED_BYTE, before);
        this.bufferSubData(this.ARRAY_BUFFER, 0, ribbon);
        if (fixture.ignoreDepth) this.disable(this.DEPTH_TEST);
        draw.call(this, mode, count, type, offset, 1);
        if (fixture.ignoreDepth) this.enable(this.DEPTH_TEST);
        this.readPixels(0, 0, width, height, this.RGBA, this.UNSIGNED_BYTE, after);
        this.bufferSubData(this.ARRAY_BUFFER, 0, packed.subarray(0, 16));
        this.bindBuffer(this.ARRAY_BUFFER, previousBuffer);
        const columns = new Uint16Array(width);
        for (let i = 0; i < before.length; i += 4) {
          if (
            Math.max(
              Math.abs(before[i] - after[i]),
              Math.abs(before[i + 1] - after[i + 1]),
              Math.abs(before[i + 2] - after[i + 2]),
            ) >= 12
          ) {
            columns[(i / 4) % width]++;
          }
        }
        window.windFixtureResult = {
          widthPx: Math.max(...columns),
          pixels: columns.reduce((total, column) => total + column, 0),
        };
        window.windFixture = null;
        return;
      }
      this.bindBuffer(this.ARRAY_BUFFER, previousBuffer);
      draw.call(this, mode, count, type, offset, instances);
      const slots = Array.from({ length: instances }, (_, i) => {
        const k = i * 16;
        return {
          phase: packed[k + 1],
          opacity: packed[k + 2],
          id: packed[k + 3],
          amplitude: packed[k + 4],
          halfWidthM: packed[k + 6],
          downwind: [packed[k + 8], packed[k + 10]],
          seed: packed[k + 9],
          position: Array.from(packed.slice(k + 12, k + 15)),
        };
      });
      window.windDraws.push({
        instances,
        indicesPerInstance: count,
        triangles: (count / 3) * instances,
        slots,
        still: uniform('trailStatic'),
        dark: uniform('trailDark'),
        overcast: uniform('trailOvercast'),
        fogDensity: uniform('vFogInfos')[3],
        blending: this.isEnabled(this.BLEND),
        depthTest: this.isEnabled(this.DEPTH_TEST),
        depthWrite: this.getParameter(this.DEPTH_WRITEMASK),
        afterWater: window.windWaterPainted === true,
      });
    };
  });

  async function visit() {
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForFunction(() => window.__aosLab?.ready, undefined, { timeout: 150_000 });
    await page.evaluate(async () => {
      const c = window.__aosLab.control;
      c.setGustOverride(1);
      await c.nextFrames(2);
    });
    await page.waitForFunction(() => window.windWaterPainted, undefined, { timeout: 120_000 });
  }
  async function readDraws({ step = 0, quality, gust, windFromDeg, sea, hour } = {}) {
    return page.evaluate(
      async (params) => {
        const c = window.__aosLab.control;
        if (params.quality) {
          c.setQuality(params.quality);
          const edge = { low: 1.7, medium: 1.4, high: 1.05 }[params.quality];
          const deadline = performance.now() + 30_000;
          while (Math.abs(window.windGridEdge - edge) > 0.001) {
            if (performance.now() > deadline) throw Error('Wind preset never applied at ' + params.quality);
            window.windWaterPainted = false;
            await c.nextFrames(1);
          }
        }
        if (params.gust) c.setGustOverride(params.gust);
        if (params.windFromDeg !== undefined || params.sea || params.hour !== undefined) {
          c.setEnvironment({ windFromDeg: params.windFromDeg, sea: params.sea, hour: params.hour });
        }
        if (params.step) c.step(params.step);
        window.windWaterPainted = false;
        window.windDraws = [];
        await c.nextFrames(1);
        const draws = window.windDraws;
        window.windDraws = null;
        return draws;
      },
      { step, quality, gust, windFromDeg, sea, hour },
    );
  }
  async function oneDraw(params) {
    const draws = await readDraws(params);
    assert.equal(draws.length, 1, 'wind trails submit one draw per rendered frame');
    return draws[0];
  }
  async function drawFixture(params) {
    return page.evaluate(
      async (fixture) => {
        window.windFixtureResult = null;
        window.windFixture = fixture;
        await window.__aosLab.control.nextFrames(1);
        return window.windFixtureResult;
      },
      { x: 0, length: 10, halfWidthM: 0.16, ...params },
    );
  }
  async function toggle() {
    await page.evaluate(() => window.__aosLab.control.showHud(true));
    await page.getByRole('button', { name: /Help/ }).click();
    await page.getByRole('button', { name: /Wind lines/ }).click();
    await page.evaluate(() => window.__aosLab.control.showHud(false));
    if (await page.evaluate(() => window.__aosLab.windAssist !== 'off')) {
      await page.waitForFunction(() => window.windTrailPainted, undefined, { timeout: 120_000 });
    }
  }
  async function screenshot(name) {
    const data = await page.evaluate(async () => {
      const c = window.__aosLab.control;
      c.showHud(false);
      // Read just after rendering, before the compositor discards the drawing buffer.
      await c.nextFrames(1);
      return document.querySelector('#renderCanvas').toDataURL('image/png').split(',')[1];
    });
    const png = Buffer.from(data, 'base64');
    await writeFile(output + '/' + name + '.png', png);
    return png;
  }
  // Compare paused frames at the same simulation time, including the air above the horizon.
  async function changedTrailPixels(before, after) {
    return page.evaluate(
      async (pair) => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const [a, b] = await Promise.all(
          pair.map(async (png) => {
            const image = new Image();
            image.src = 'data:image/png;base64,' + png;
            await image.decode();
            canvas.width = image.width;
            canvas.height = image.height;
            ctx.drawImage(image, 0, 0);
            return ctx.getImageData(0, 0, image.width, image.height).data;
          }),
        );
        let centre = 0;
        let periphery = 0;
        for (let y = 0; y < canvas.height; y++) {
          for (let x = 0; x < canvas.width; x++) {
            const i = 4 * (y * canvas.width + x);
            if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) < 8)
              continue;
            if (Math.abs(x / canvas.width - 0.5) <= 0.053 && Math.abs(y / canvas.height - 0.5) <= 0.08) centre++;
            else periphery++;
          }
        }
        return { centre, periphery };
      },
      [before.toString('base64'), after.toString('base64')],
    );
  }

  await visit();
  assert.deepEqual(await readDraws(), [], 'wind lines are off on a first voyage');
  await toggle();
  const first = await oneDraw();
  assert.ok(
    first.afterWater && first.blending && first.depthTest && !first.depthWrite,
    'trails blend after the water with the opaque depth buffer intact',
  );
  const step = 0.3;
  const moved = await oneDraw({ step });
  const gust = await oneDraw({ step, gust: 1.15 });
  for (const [before, after, multiplier] of [
    [first, moved, 1],
    [moved, gust, 1.15],
  ]) {
    let retained = 0;
    for (const trail of after.slots) {
      const previous = before.slots.find(({ id, seed }) => id === trail.id && seed === trail.seed);
      if (!previous) continue;
      retained++;
      assert.ok(trail.phase > previous.phase);
      assert.equal(trail.halfWidthM, previous.halfWidthM);
      const expectedM = ((13 * 1852) / 3600) * step * multiplier;
      assert.ok(Math.abs(trail.position[0] - previous.position[0] + expectedM) < 0.001);
      assert.equal(trail.position[1], previous.position[1]);
      assert.equal(trail.position[2], previous.position[2]);
    }
    assert.ok(retained >= 2, 'the live ribbon centres advect along the effective wind');
  }
  assert.ok(gust.instances <= 6, 'a gust stays within the visible trail budget');
  assert.ok((await oneDraw({ step: 4, gust: 1 })).instances <= 5, 'the steady scene returns to the Medium budget');

  const presets = {};
  const instanceBudgets = { low: [4, 5], medium: [5, 6], high: [6, 6] };
  for (const [quality, budget] of Object.entries(instanceBudgets)) {
    const steady = await oneDraw({ step: 4, quality, gust: 1 });
    const peak = await oneDraw({ quality, gust: 1.2 });
    presets[quality] = { steady, peak };
    assert.ok(steady.instances <= budget[0] && peak.instances <= budget[1], `${quality} steady and gust draw budgets`);
    assert.ok(peak.triangles <= 480, 'gusts stay within the smaller pool budget');
  }
  const night = await oneDraw({ quality: 'medium', gust: 1, hour: 1, sea: 'storm' });
  assert.equal(night.dark, 1);
  assert.ok(night.overcast > 0.9);
  const dayStorm = await oneDraw({ hour: 15 });
  assert.equal(dayStorm.dark, 0, 'daytime storm dimming comes from overcast');
  assert.ok(dayStorm.overcast > 0.9);
  const hs = await page.evaluate(() => window.__aosLab.control.inspect().weather.significantHeightM);
  assert.ok(
    dayStorm.slots.every(({ position, amplitude, opacity }) => !opacity || position[1] - amplitude >= 4 + 0.8 * hs),
  );
  const daylight = await oneDraw({ hour: 15, sea: 'breeze', windFromDeg: 90 });
  assert.equal(daylight.dark, 0);
  assert.ok(daylight.overcast < 0.1);
  assert.ok(dayStorm.fogDensity > 4 * daylight.fogDensity, 'trails use the same aerial fog as the scene');

  // An identical crosswind ribbon projects thinner at twice the distance. Both measurements
  // are over sky so hull and water depth do not influence the width comparison.
  const near = await drawFixture({ depth: 46, y: 0.36, halfWidthM: 0.38 });
  const far = await drawFixture({ depth: 92, y: 0.36, halfWidthM: 0.38 });
  assert.ok(far.widthPx >= 1 && near.widthPx > far.widthPx, JSON.stringify({ near, far }));
  const cameraRange = await page.evaluate(() => window.__aosLab.control.camera().radiusM);
  const inRig = await drawFixture({ depth: cameraRange, y: 0, ignoreDepth: true, halfWidthM: 0.38 });
  assert.equal(inRig.pixels, 0, 'mist inside the vessel envelope stays clear even without depth testing');
  const behind = { depth: cameraRange + 42, y: -0.035, length: 27, halfWidthM: 0.38 };
  const front = { depth: cameraRange - 30, y: behind.y, length: 12, halfWidthM: 0.38 };
  const behindTested = await drawFixture(behind);
  const behindUnmasked = await drawFixture({ ...behind, ignoreDepth: true });
  const frontTested = await drawFixture(front);
  const frontUnmasked = await drawFixture({ ...front, ignoreDepth: true });
  assert.ok(behindTested.pixels < behindUnmasked.pixels, 'sails occlude wind behind the ship');
  assert.ok(frontTested.pixels > 0);
  assert.deepEqual(frontTested, frontUnmasked, 'wind in front of the sails remains visible');

  // Start a fresh field in the restored breeze before comparing stationary on/off frames.
  await toggle();
  assert.deepEqual(await readDraws(), [], 'dismissal stops the draw');
  await toggle();
  const animated = await screenshot('animated');
  await toggle();
  assert.deepEqual(await readDraws(), [], 'dismissal stops the draw');
  const off = await screenshot('off');
  const animatedPixels = await changedTrailPixels(animated, off);
  const animatedTotal = animatedPixels.centre + animatedPixels.periphery;
  assert.ok(animatedTotal > 60 && animatedTotal < 4_000, 'animated trails leave sparse marks');

  url.searchParams.set('reducedMotion', '1');
  await visit();
  assert.deepEqual(await readDraws(), [], 'dismissal survives reload');
  await toggle();
  const fixed = await oneDraw();
  assert.equal(fixed.still, 1);
  assert.ok(fixed.instances <= 4, 'still strokes leave room around the ship');
  const later = await oneDraw({ step: 1, gust: 1.15 });
  const retained = later.slots.filter(({ id }) => fixed.slots.some((trail) => trail.id === id));
  assert.ok(retained.length >= 2);
  for (const { id, position, phase } of retained) {
    const original = fixed.slots.find((trail) => trail.id === id);
    assert.deepEqual(position, original.position, 'reduced motion freezes anchors');
    assert.equal(phase, original.phase, 'reduced motion freezes the brush window');
  }
  const still = await screenshot('static');
  await toggle();
  const staticOff = await screenshot('static-off');
  const staticPixels = await changedTrailPixels(still, staticOff);
  const staticTotal = staticPixels.centre + staticPixels.periphery;
  assert.ok(staticTotal > 60 && staticTotal < 4_000, 'still trails leave sparse marks');
  assert.deepEqual(errors, []);
  const gpu = await page.evaluate(() => window.__aosLab.control.profile().gpu);
  const report = {
    gpu,
    drawCallsPerFrame: { on: 1, off: 0 },
    presets,
    first,
    afterStepping: moved,
    gust,
    static: fixed,
    perspective: { near, far },
    occlusion: { inRig, behindTested, behindUnmasked, frontTested, frontUnmasked },
    changedTrailPixels: { animated: animatedPixels, static: staticPixels },
  };
  await writeFile(output + '/draws.json', JSON.stringify(report, null, 2));
  console.log('Wind trails: opt-in, dismissal, speed, gust, quality, weather and static render checks passed.', {
    instances: Object.fromEntries(
      Object.entries(presets).map(([name, p]) => [name, [p.steady.instances, p.peak.instances]]),
    ),
    changedTrailPixels: report.changedTrailPixels,
  });
} finally {
  await browser.close();
}
