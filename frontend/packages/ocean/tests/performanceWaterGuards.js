import assert from 'node:assert/strict';
import process from 'node:process';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

// Current baked-sky renderer, current water with ONLY the three lossless guards reversed.
// This compares optimized water against the same celestial scene, not against an older app.
const browser = await chromium.launch({
  channel: process.env.PROBE_BROWSER ?? 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11', '--disable-software-rasterizer'],
});
const results = [];
const browserVersion = browser.version();
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.routeWebSocket('**', (socket) => socket.close());
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route(/\/packages\/ocean\/src\/ocean\.ts(?:\?.*)?$/, async (route) => {
    const response = await route.fetch(),
      source = await response.text();
    const needle = /const water = new Mesh\((['"])Gerstner ocean\1, scene\);/;
    assert.match(source, needle);
    await route.fulfill({ response, body: source.replace(needle, '$& window.__currentWaterProbe={scene,water};') });
  });
  for (const [name, utc, sea, zoom] of [
    ['night', '2026-12-28T01:00:00Z', 'breeze', 0.15],
    ['day', '2026-06-21T11:00:00Z', 'breeze', 0.15],
    ['storm', '2026-06-21T11:00:00Z', 'storm', 0.5],
    ['horizon', '2026-06-21T18:00:00Z', 'breeze', 0.8],
  ]) {
    if (process.env.PROBE_SHOT && process.env.PROBE_SHOT !== name) continue;
    const url = new URL(process.env.LAB_URL ?? 'http://127.0.0.1:5174');
    url.search = new URLSearchParams({
      shot: '1',
      pos: '-232997,827240',
      heading: '28',
      utc,
      t: '100',
      paused: '1',
      quality: 'high',
      zoom: String(zoom),
      orbit: '12',
      sea,
      windKn: sea === 'storm' ? '40' : '13',
      windFrom: '315',
      sails: 'full',
      speedKn: '5',
      hud: '0',
    });
    await page.goto(url.href);
    await page.waitForFunction(() => window.__maestrale?.capture && window.__currentWaterProbe, null, {
      timeout: 120000,
    });
    await page.evaluate(() => window.__maestrale.capture.settled(120000));
    const result = await page.evaluate(async () => {
      const { scene, water } = window.__currentWaterProbe,
        engine = scene.getEngine(),
        gl = engine._gl,
        material = water.material;
      const realNow = performance.now.bind(performance),
        heldNow = realNow();
      performance.now = () => heldNow;
      engine.getDeltaTime = () => 0;
      scene.getAnimationRatio = () => 0;
      scene.animationsEnabled = false;
      const debug = gl.getExtension('WEBGL_debug_renderer_info'),
        renderer = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
      if (!/Intel/i.test(renderer) || /SwiftShader|llvmpipe|Software|Basic Render/i.test(renderer))
        throw Error('Expected Intel hardware, got ' + renderer);
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (!ext) throw Error('No GPU timer');
      const candidate = material.shaderPath;
      let baseline = candidate.fragmentSource;
      const replace = (before, after) => {
        if (!baseline.includes(before)) throw Error('Guard missing: ' + before);
        baseline = baseline.replace(before, after);
      };
      replace('if(depth<20. && dist<670.)', 'if(depth<20.)');
      replace('if(rangeM<85. && sunVisible>0. && day>0.)', 'if(rangeM<85.)');
      replace(
        `      vec4 centre=textureLod(shipMirror,uv,blur);
      vec4 neighbours=centre+centre;
      if(proximity>0.) neighbours=textureLod(shipMirror,uv+smear,blur)+textureLod(shipMirror,uv-smear,blur);
      vec4 image=.44*centre+.28*neighbours;`,
        `      vec4 image=.44*textureLod(shipMirror,uv,blur)
                +.28*(textureLod(shipMirror,uv+smear,blur)+textureLod(shipMirror,uv-smear,blur));`,
      );
      const hash = async (source) =>
        Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))), (v) =>
          v.toString(16).padStart(2, '0'),
        ).join('');
      const sourceHashes = { baseline: await hash(baseline), candidate: await hash(candidate.fragmentSource) };
      const change = async (original) => {
        material.shaderPath = original ? { ...candidate, fragmentSource: baseline } : candidate;
        material.setDefine('CURRENT_WATER_BASELINE', original);
        await material.forceCompilationAsync(water);
        // Eight is the current High sky-mirror cadence. Drain pending cloud strips and warm whole cycles.
        for (let i = 0; i < 80; i++) scene.render();
        gl.finish();
      };
      const pixels = () => {
        scene.render();
        const bytes = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        return bytes;
      };
      const difference = (a, b) => {
        let max = 0,
          changed = 0;
        for (let i = 0; i < a.length; i++) {
          const d = Math.abs(a[i] - b[i]);
          max = Math.max(max, d);
          if (d) changed++;
        }
        return { maxDifference: max, changedChannels: changed };
      };
      await change(true);
      const before = pixels(),
        baselineControl = difference(before, pixels());
      await change(false);
      const after = pixels(),
        candidateControl = difference(after, pixels()),
        parity = difference(before, after);
      if (baselineControl.maxDifference !== 0 || candidateControl.maxDifference !== 0)
        throw Error('Unstable baked-sky controls ' + JSON.stringify({ baselineControl, candidateControl }));
      if (parity.maxDifference > 1) throw Error('Water parity failed ' + JSON.stringify(parity));
      const windows = [],
        wait = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const scope = 'scene';
      for (let pass = 0; pass < 3; pass++)
        for (const original of pass % 2 ? [false, true] : [true, false]) {
          await change(original);
          const samples = [];
          for (let index = 0; index < 40; index++) {
            if (gl.getParameter(ext.GPU_DISJOINT_EXT)) throw Error('Disjoint before timing');
            const query = gl.createQuery();
            gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
            scene.render();
            gl.endQuery(ext.TIME_ELAPSED_EXT);
            const deadline = realNow() + 15000;
            while (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
              if (realNow() > deadline) throw Error('GPU timeout');
              await wait();
            }
            if (gl.getParameter(ext.GPU_DISJOINT_EXT)) throw Error('Disjoint after timing');
            samples.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
            gl.deleteQuery(query);
          }
          const sorted = samples.toSorted((a, b) => a - b);
          windows.push({
            pass,
            variant: original ? 'baseline' : 'candidate',
            scope,
            p50Ms: sorted[20],
            p95Ms: sorted[37],
            drawCalls: engine._drawCalls?.current ?? null,
            samples,
          });
        }
      await change(false);
      return {
        renderer,
        width: gl.drawingBufferWidth,
        height: gl.drawingBufferHeight,
        sourceHashes,
        baselineControl,
        candidateControl,
        parity,
        windows,
        disjoints: 0,
        method:
          'Current baked-sky scene with same celestial models and lighting. Reverse only three water guards for baseline. Full scene.render GPU includes mirrors/shadows and onAfterRender sky jobs; 80 warm frames and40 measured frames, whole High eight-frame sky-mirror cycles. Static held scene, not game FPS or CPU simulation.',
      };
    });
    assert.deepEqual(errors, []);
    results.push({ name, browserVersion, baseHead: '3b60a097c6ba1fce1f2f70e97b7ca5cfe644f14e', ...result });
    if (process.env.PROBE_OUTPUT) await writeFile(process.env.PROBE_OUTPUT, JSON.stringify(results, null, 2));
    console.log(
      JSON.stringify({
        name,
        ...result,
        windows: result.windows.map(({ samples, ...w }) => ({ ...w, sampleCount: samples.length })),
      }),
    );
  }
} finally {
  await browser.close();
}
