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
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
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
      if (program && this.getUniformLocation(program, 'patchOffset')) window.windWaterPainted = true;
    };
    const draw = proto.drawElementsInstanced;
    proto.drawElementsInstanced = function (mode, count, type, offset, instances) {
      draw.call(this, mode, count, type, offset, instances);
      if (!window.windDraws) return;
      const program = this.getParameter(this.CURRENT_PROGRAM);
      const field = this.getUniformLocation(program, 'trailField');
      if (!field) return;
      const uniform = (name) => this.getUniform(program, this.getUniformLocation(program, name));
      window.windDraws.push({
        instances,
        indicesPerInstance: count,
        triangles: (count / 3) * instances,
        field: Array.from(this.getUniform(program, field)),
        downwind: Array.from(uniform('trailDownwind')),
        phase: uniform('trailTime'),
        speed: uniform('trailSpeed'),
        still: uniform('trailStatic'),
        dark: uniform('trailDark'),
        rain: uniform('trailRain'),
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
        if (params.quality) c.setQuality(params.quality);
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
  async function toggle() {
    await page.evaluate(() => window.__aosLab.control.showHud(true));
    await page.getByRole('button', { name: /Help/ }).click();
    await page.getByRole('button', { name: /Wind lines/ }).click();
    await page.evaluate(() => window.__aosLab.control.showHud(false));
  }
  async function screenshot(name) {
    await page.evaluate(async () => {
      const c = window.__aosLab.control;
      c.showHud(false);
      window.windWaterPainted = false;
      await c.nextFrames(2);
    });
    await page.waitForFunction(() => window.windWaterPainted, undefined, { timeout: 120_000 });
    const data = await page.evaluate(async () => {
      // Read just after rendering, before the compositor discards the drawing buffer.
      await window.__aosLab.control.nextFrames(1);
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
  const first = await oneDraw();
  assert.ok(
    first.afterWater && first.blending && first.depthTest && !first.depthWrite,
    'trails blend after the water with the opaque depth buffer intact',
  );
  const moved = await oneDraw({ step: 1 });
  const fromEast = first.field[0] - moved.field[0];
  assert.ok(fromEast > 6 && Math.abs(moved.field[1] - first.field[1]) < 0.001);
  assert.notEqual(moved.phase, first.phase, 'the shader ages trails on the simulation clock');
  const gust = await oneDraw({ step: 1, gust: 1.15, windFromDeg: 0 });
  assert.ok(Math.abs(gust.field[0] - moved.field[0]) < 0.001 && Math.abs(gust.downwind[1] + 1) < 0.001);
  assert.ok(Math.abs((moved.field[1] - gust.field[1]) / fromEast - 1.15) < 0.001, 'gust speed is applied once');
  assert.ok(Math.abs(gust.speed / moved.speed - 1.15) < 0.001, 'the head path uses the effective gust speed');
  assert.ok(gust.instances > moved.instances, 'a positive gust adds trail slots');
  assert.equal((await oneDraw({ gust: 1 })).instances, first.instances, 'the extra slots fade with the gust');

  const presets = {};
  const instanceBudgets = { low: [12, 15], medium: [16, 20], high: [22, 28] };
  for (const [quality, budget] of Object.entries(instanceBudgets)) {
    const steady = await oneDraw({ quality, gust: 1 });
    const peak = await oneDraw({ quality, gust: 1.2 });
    presets[quality] = { steady, peak };
    assert.deepEqual([steady.instances, peak.instances], budget, `${quality} steady and gust draw budgets`);
    assert.ok(peak.triangles <= 1568, 'gusts stay within the smaller pool budget');
  }
  const night = await oneDraw({ quality: 'medium', gust: 1, hour: 1, sea: 'storm' });
  assert.equal(night.dark, 1);
  assert.ok(night.rain > 0.8);
  const dayStorm = await oneDraw({ hour: 15 });
  assert.equal(dayStorm.dark, 0, 'daytime rain keeps daytime trail lighting');
  assert.ok(dayStorm.rain > 0.8);
  const daylight = await oneDraw({ hour: 15, sea: 'breeze', windFromDeg: 90 });
  assert.equal(daylight.dark, 0);
  assert.equal(daylight.rain, 0);
  assert.ok(dayStorm.fogDensity > 4 * daylight.fogDensity, 'trails use the same aerial fog as the scene');

  const animated = await screenshot('animated');
  await toggle();
  assert.deepEqual(await readDraws(), [], 'dismissal stops the draw');
  const off = await screenshot('off');
  const animatedPixels = await changedTrailPixels(animated, off);
  assert.equal(animatedPixels.centre, 0, 'animated trails leave the camera sightline clear');
  assert.ok(animatedPixels.periphery > 100 && animatedPixels.periphery < 15_000, 'animated trails show at the sides');

  url.searchParams.set('reducedMotion', '1');
  await visit();
  assert.deepEqual(await readDraws(), [], 'dismissal survives reload');
  await toggle();
  const fixed = await oneDraw();
  assert.equal(fixed.still, 1);
  assert.ok(fixed.instances < first.instances, 'still strokes leave more room around the ship');
  assert.deepEqual(await oneDraw({ step: 1, gust: 1.15 }), fixed, 'reduced motion freezes anchors, phase and count');
  const still = await screenshot('static');
  await toggle();
  const staticOff = await screenshot('static-off');
  const staticPixels = await changedTrailPixels(still, staticOff);
  assert.equal(staticPixels.centre, 0, 'static trails leave the camera sightline clear');
  assert.ok(staticPixels.periphery > 100 && staticPixels.periphery < 15_000, 'static trails show at the sides');
  assert.deepEqual(errors, []);
  const gpu = await page.evaluate(() => window.__aosLab.control.profile().gpu);
  const report = {
    gpu,
    drawCallsPerFrame: { on: 1, off: 0 },
    presets,
    first,
    afterOneSecond: moved,
    gust,
    static: fixed,
    changedTrailPixels: { animated: animatedPixels, static: staticPixels },
  };
  await writeFile(output + '/draws.json', JSON.stringify(report, null, 2));
  console.log('Wind trails: first voyage, dismissal, speed, gust, quality, weather and static render checks passed.', {
    instances: Object.fromEntries(
      Object.entries(presets).map(([name, p]) => [name, [p.steady.instances, p.peak.instances]]),
    ),
    changedTrailPixels: report.changedTrailPixels,
  });
} finally {
  await browser.close();
}
