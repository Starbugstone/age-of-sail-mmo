// Windows Node, production previews at two URLs. Output is the raw per-draw and frame data.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import process from 'node:process';
import { chromium } from 'playwright';

const [before, after, output] = process.argv.slice(2);
assert.ok(before && after && output, 'Pass the baseline URL, candidate URL and a result JSON path');
const poses = [
  ['breeze', 0.05],
  ['breeze', 0.42],
  ['breeze', 0.8],
  ['storm', 0.42],
];
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--use-angle=d3d11', '--disable-software-rasterizer'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('aos.windLinesDismissed', '1');
    const api = WebGL2RenderingContext.prototype,
      waterPrograms = new WeakSet();
    const lookup = api.getUniformLocation,
      use = api.useProgram,
      draw = api.drawElements;
    let active, timer;
    const pending = [];
    window.waterProfile = { draws: 0, samples: [], disjoint: 0, record: false };
    api.getUniformLocation = function (program, name) {
      const location = lookup.call(this, program, name);
      if (name === 'windStrength' && location) waterPrograms.add(program);
      return location;
    };
    api.useProgram = function (program) {
      active = program;
      return use.call(this, program);
    };
    api.drawElements = function (...args) {
      if (!waterPrograms.has(active)) return draw.apply(this, args);
      const profile = window.waterProfile;
      profile.draws++;
      if (!profile.record) return draw.apply(this, args);
      timer ??= this.getExtension('EXT_disjoint_timer_query_webgl2');
      if (!timer) throw Error('Missing GPU timer');
      if (this.getParameter(timer.GPU_DISJOINT_EXT)) {
        profile.disjoint++;
        for (const query of pending) this.deleteQuery(query);
        pending.length = 0;
      }
      while (pending.length && this.getQueryParameter(pending[0], this.QUERY_RESULT_AVAILABLE)) {
        const query = pending.shift();
        profile.samples.push(this.getQueryParameter(query, this.QUERY_RESULT) / 1e6);
        this.deleteQuery(query);
      }
      if (profile.draws % 4 || pending.length >= 80) return draw.apply(this, args);
      const query = this.createQuery();
      pending.push(query);
      this.beginQuery(timer.TIME_ELAPSED_EXT, query);
      draw.apply(this, args);
      this.endQuery(timer.TIME_ELAPSED_EXT);
    };
  });
  const results = [];
  for (let pass = 0; pass < 3; pass++) {
    const order =
      pass % 2
        ? [
            ['after', after],
            ['before', before],
          ]
        : [
            ['before', before],
            ['after', after],
          ];
    for (const quality of ['low', 'medium', 'high'])
      for (const [sea, zoom] of poses)
        for (const [tag, address] of order) {
          const url = new URL(address);
          url.search = new URLSearchParams({
            quality,
            sea,
            zoom,
            windKn: sea === 'storm' ? 40 : 13,
            windFrom: 315,
            t: 100,
            paused: 1,
            hud: 0,
            heading: 28,
            orbit: 12,
            hour: 15,
            sails: sea === 'storm' ? 'reefed' : 'full',
            reducedMotion: 0,
          });
          await page.goto(url.href);
          await page.waitForFunction(() => window.__aosLab?.ready && window.waterProfile.draws > 40, null, {
            timeout: 90000,
          });
          const report = await page.evaluate(async () => {
            const c = window.__aosLab.control,
              water = window.waterProfile;
            await c.nextFrames(76);
            water.record = true;
            c.resetFrameStats();
            await c.nextFrames(160);
            water.record = false;
            return {
              profile: c.profile(),
              gpuDrawMs: water.samples,
              waterDraws: water.draws,
              disjoint: water.disjoint,
            };
          });
          assert.match(report.profile.gpu.renderer, /Intel/);
          assert.ok(report.gpuDrawMs.length >= 25 && !report.disjoint, 'Invalid GPU timing window');
          assert.deepEqual(errors, []);
          results.push({ pass, q: quality, tag, sea, zoom, report });
          await writeFile(output, JSON.stringify(results));
          console.log(pass, quality, tag, sea, zoom, report.profile.frames.window.p50);
        }
  }
} finally {
  await browser.close();
}
