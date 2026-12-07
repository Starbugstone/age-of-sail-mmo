// Run in the verification skill's e2e container against the lab. Read uniforms from the draw
// itself so a working Help toggle with a disconnected ocean hook fails this probe.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { chromium } from 'playwright';

const url = new URL(process.env.LAB_URL ?? 'http://127.0.0.1:5174');
url.search = 'paused=1&quality=medium&t=100&zoom=.28&hour=15&sea=breeze&windFrom=90&windKn=13&reducedMotion=0';
const output = 'lab-captures/wind/hud';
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
    const draw = proto.drawElementsInstanced;
    proto.drawElementsInstanced = function (mode, count, type, offset, instances) {
      draw.call(this, mode, count, type, offset, instances);
      if (!window.inspectHatches || count !== 6) return;
      const prog = this.getParameter(this.CURRENT_PROGRAM);
      const drift = this.getUniformLocation(prog, 'drift');
      if (drift) window.windDraw = { instances, drift: Array.from(this.getUniform(prog, drift)) };
    };
  });

  async function visit() {
    await page.goto(url.href);
    await page.waitForFunction(() => window.__aosLab?.ready);
    await page.evaluate(() => window.__aosLab.control.setGustOverride(1));
  }
  async function readDraw(step = 0) {
    return page.evaluate(async (seconds) => {
      const c = window.__aosLab.control;
      window.windDraw = null;
      window.inspectHatches = true;
      if (seconds) c.step(seconds);
      await c.nextFrames(3);
      window.inspectHatches = false;
      return window.windDraw;
    }, step);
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
      await c.nextFrames(2);
    });
    return page.screenshot({ path: output + '/' + name + '.png' });
  }
  // Exclude the ship, horizon and HUD. Compare visible strokes with the same paused water after dismissal.
  async function changedWaterPixels(before, after) {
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
        let changed = 0;
        for (let y = Math.ceil(canvas.height * 0.48); y < canvas.height; y++) {
          for (let x = 0; x < canvas.width; x++) {
            if (x > canvas.width * 0.33 && x < canvas.width * 0.67) continue;
            const i = 4 * (y * canvas.width + x);
            if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) >= 8)
              changed++;
          }
        }
        return changed;
      },
      [before.toString('base64'), after.toString('base64')],
    );
  }
  await visit();
  const first = await readDraw();
  assert.equal(first?.instances, 144, 'first voyage submits the hatch draw');
  const moved = await readDraw(1);
  assert.ok(moved.drift[0] < first.drift[0] - 2 && Math.abs(moved.drift[1] - first.drift[1]) < 0.001);
  const animated = await screenshot('animated');
  await toggle();
  assert.equal(await readDraw(), null, 'dismissal stops the draw');
  const off = await screenshot('off');
  const animatedPixels = await changedWaterPixels(animated, off);
  assert.ok(animatedPixels > 100, 'animated ink changes the paused water image');

  url.searchParams.set('reducedMotion', '1');
  await visit();
  assert.equal(await readDraw(), null, 'dismissal survives reload');
  await toggle();
  const fixed = await readDraw();
  assert.equal(fixed?.instances, 144);
  assert.deepEqual(await readDraw(1), fixed, 'static strokes keep their anchors');
  const still = await screenshot('static');
  await toggle();
  const staticOff = await screenshot('static-off');
  const staticPixels = await changedWaterPixels(still, staticOff);
  assert.ok(staticPixels > 100, 'static ink changes the paused water image');
  assert.deepEqual(errors, []);
  const report = {
    first,
    afterOneSecond: moved,
    afterDismissal: null,
    afterReload: null,
    static: fixed,
    staticAfterOneSecond: fixed,
    changedWaterPixels: { animated: animatedPixels, static: staticPixels },
  };
  await writeFile(output + '/draws.json', JSON.stringify(report, null, 2));
  console.log('First-voyage, dismissal, reload, animated and static chart ink passed.', report);
} finally {
  await browser.close();
}
