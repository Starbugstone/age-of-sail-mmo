// Run in the project's e2e container against its Vite lab. See docs/provenance/ocean.md.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import process from 'node:process';
const referenceGPU = process.env.PROBE_BROWSER === 'msedge';
const browser = await chromium.launch(
  referenceGPU
    ? { channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--disable-software-rasterizer'] }
    : { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
);
const url = process.env.LAB_URL ?? 'http://127.0.0.1:5174';
// The lab restores 300 ms after the loss; SwiftShader on a loaded machine rebuilds in a few seconds.
const RESTORE_TIMEOUT_MS = Number(process.env.PROBE_RESTORE_TIMEOUT_MS ?? 30_000);
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  // Edge requests an icon even for a JavaScript entry URL. The lab has no favicon.
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
  await page.goto(new URL('/@vite/client', url).href);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_OPERATION')) errors.push(m.text());
  });
  const error = await page.evaluate(
    async ({ moduleBase, referenceGPU }) => {
      const { buildGrid, gridEdge, gridMaxEdge } = await import(moduleBase + 'grid.ts');
      const { MarineClimate } = await import(moduleBase + 'weather.ts');
      const { shoreDepthGLSL } = await import(moduleBase + 'shore.ts');
      const { PhaseAtlas } = await import(moduleBase + 'dispersion.ts');
      const { waveGLSL } = await import(moduleBase + 'waves.ts');
      const { hullSelectorGLSL } = await import(moduleBase + 'hullSelector.ts');
      const { hullWaterGLSL } = await import(moduleBase + 'hullWater.ts');
      const gl = document.createElement('canvas').getContext('webgl2');
      if (referenceGPU) {
        const renderer = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
        if (!renderer.includes('Intel')) throw Error('Expected Intel hardware, got ' + renderer);
      }
      function feedbackProgram(vertex, varyings) {
        const program = gl.createProgram();
        function attach(type, source) {
          const shader = gl.createShader(type);
          gl.shaderSource(shader, source);
          gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
          gl.attachShader(program, shader);
        }
        attach(gl.VERTEX_SHADER, vertex);
        attach(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;out vec4 c;void main(){c=vec4(1.);}');
        gl.transformFeedbackVaryings(program, varyings, gl.INTERLEAVED_ATTRIBS);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
        gl.useProgram(program);
        return program;
      }
      const program = feedbackProgram(
        `#version 300 es
      precision highp float; uniform vec2 p, uv; uniform bool meshVertex; uniform sampler2D shoreMap; out vec3 position, normal; out float depth;
      ${shoreDepthGLSL}
      ${waveGLSL}
      void main(){vec3 offset,crests;vec3 vertex=meshVertex?gridVertex(p):vec3(p,gridSpacing(p));vec2 local=vertex.xy;
      depth=depthAt(meshVertex?.5+local/640.:uv);surfaceBands(local,depth,vertex.z,offset,normal,crests);
      position=vec3(local.x,0.,local.y)+offset;gl_Position=vec4(0.,0.,0.,1.);}`,
        ['position', 'normal', 'depth'],
      );
      const feedback = gl.createBuffer();
      gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, feedback);
      gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, 28, gl.STREAM_READ);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, feedback);
      gl.enable(gl.RASTERIZER_DISCARD);
      const loc = (key) => gl.getUniformLocation(program, key);
      const out = new Float32Array(7);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 2, 2, 0, gl.RED, gl.FLOAT, new Float32Array([-9, -5, -2, 0]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const samples = [
        [0.25, 0.25, 9, 0],
        [0.75, 0.25, 5, 0],
        [0.5, 0.5, 4, 0],
        [0.75, 0.75, 0, 0],
        [-0.1, 0.5, 80, 0],
        // Same four posts on terrain triangles, including the shared diagonal and north edge.
        [0.75, 0.25, 4.75, 1],
        [0.25, 0.75, 3.25, 1],
        [0.5, 0.5, 4.5, 1],
        [0.5, 1, 1, 1],
      ];
      const atlas = new PhaseAtlas(
        { minX: -4000, minZ: -4000, maxX: 4000, maxZ: 4000 },
        (x, z) => (z > 50 && z < 320 && Math.abs(x) < 450 ? -12 : 7 + 3 * Math.sin((x + z) / 500)),
        65,
      );
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, atlas.size, atlas.size * 3, 0, gl.RGBA, gl.FLOAT, atlas.data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.uniform1i(loc('phaseMap'), 1);
      gl.uniform4f(loc('phaseBounds'), -4000, -4000, 1 / 8000, 1 / 8000);
      let index = 0;
      const differing = [];
      let heightM = 0,
        normal = 0;
      for (const seaState of ['calm', 'breeze', 'rough', 'storm']) {
        const w = new MarineClimate({ seaState, wind: { fromRad: 2.1, speedMs: 9 }, timeOfDayHours: 17 }).waves;
        w.atlas = atlas;
        gl.uniform1f(loc('amplitudeSum'), w.amplitudeSum);
        gl.uniform3fv(loc('waveA'), w.shaderA);
        gl.uniform1f(loc('slopeHeadroom'), w.slopeHeadroom);
        for (const t of [0, 107.375, 1023.999, 1024, 1024.001, 3600, 86399.93, 999999.93, 1000000])
          for (const [x, z] of [
            [0, 0],
            [205, -311],
            [-3719.75, 2820.125],
            [44.5, 130.75],
            [-3999.875, 3999.75],
            [4010.5, -4067],
          ]) {
            const [u, v, expectedDepth, nodeAligned] = samples[index++ % samples.length];
            gl.uniform1f(loc('nodeAligned'), nodeAligned);
            w.depthAt = () => expectedDepth;
            gl.uniform2f(loc('uv'), u, v);
            gl.uniform1f(loc('waveSeconds'), w.shaderTime(t));
            gl.uniform2f(loc('swellOrigin'), w.swellOrigin.x, w.swellOrigin.y);
            gl.uniform4fv(loc('waveK'), w.shaderK);
            gl.uniform2f(loc('p'), x, z);
            gl.beginTransformFeedback(gl.POINTS);
            gl.drawArrays(gl.POINTS, 0, 1);
            gl.endTransformFeedback();
            gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out);
            if (Math.abs(out[6] - expectedDepth) > 0.0001) throw Error('Shore UV or depth mismatch at ' + [u, v]);
            const s = w.sample(out[0], out[2], t);
            if (
              Math.abs(out[1] - s.height) > 0.002 ||
              Math.hypot(s.normal.x - out[3], s.normal.y - out[4], s.normal.z - out[5]) > 0.003
            )
              differing.push([seaState, t, x, z, expectedDepth, out[1] - s.height]);
            heightM = Math.max(heightM, Math.abs(out[1] - s.height));
            normal = Math.max(normal, Math.hypot(s.normal.x - out[3], s.normal.y - out[4], s.normal.z - out[5]));
          }
      }
      // Exercise the same footprint and inverse at the shoulder of the hull patch,
      // along the transition to the outer rings and beyond. Return local XZ from feedback so a
      // large world origin cannot quantise the input to the inverse test.
      const byDistance = {};
      const originX = 855678.25,
        originZ = -741093.5;
      const bounds = { minX: originX - 320, minZ: originZ - 320, maxX: originX + 320, maxZ: originZ + 320 };
      const depthAt = (x, z) => 8 + 0.011 * (x - originX) - 0.006 * (z - originZ);
      const slopeAtlas = new PhaseAtlas(bounds, depthAt, 65);
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 65, 195, 0, gl.RGBA, gl.FLOAT, slopeAtlas.data);
      gl.uniform4f(loc('phaseBounds'), -320, -320, 1 / 640, 1 / 640);
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R32F,
        2,
        2,
        0,
        gl.RED,
        gl.FLOAT,
        new Float32Array(
          [0, 1, 2, 3].map((i) => -depthAt(bounds.minX + 640 * (i % 2), bounds.minZ + 640 * Math.floor(i / 2))),
        ),
      );
      gl.uniform1f(loc('nodeAligned'), 1);
      gl.uniform2f(loc('gridCentre'), originX, originZ);
      for (const q of ['low', 'medium', 'high']) {
        const env = { seaState: 'rough', wind: { fromRad: 2.1, speedMs: 9 }, timeOfDayHours: 17 };
        const climate = new MarineClimate(env),
          w = climate.waves;
        climate.advance(999993);
        climate.set({ ...env, seaState: 'storm', wind: { fromRad: 4.2, speedMs: 21 } });
        climate.advance(1000000);
        w.depthAt = depthAt;
        w.atlas = slopeAtlas;
        const fp = w.footprint;
        fp.set(q, originX, originZ, originX - 85, 37, originZ + 60, 0.0015);
        gl.uniform2f(loc('eyeOffset'), fp.eye.x, fp.eye.y);
        gl.uniform4f(loc('gridLod'), fp.lod.x, fp.lod.y, fp.lod.z, fp.lod.w);
        gl.uniform1f(loc('gridEdge'), gridEdge(q));
        gl.uniform1f(loc('gridMaxEdge'), gridMaxEdge(q));
        gl.uniform1f(loc('amplitudeSum'), w.amplitudeSum);
        gl.uniform3fv(loc('waveA'), w.shaderA);
        gl.uniform1f(loc('slopeHeadroom'), w.slopeHeadroom);
        const { positions, indices } = buildGrid(q);
        const points = [];
        for (let i = 0; i < positions.length; i += 3) {
          points.push([positions[i], positions[i + 2]]);
        }
        function triangleHeight(x, z, t) {
          let vertices;
          for (let i = 0; i < indices.length; i += 3) {
            const a = indices[i],
              b = indices[i + 1],
              c = indices[i + 2];
            const [ax, az] = points[a],
              [bx, bz] = points[b],
              [cx, cz] = points[c];
            const ux = bx - ax,
              uz = bz - az,
              vx = cx - ax,
              vz = cz - az;
            const det = ux * vz - uz * vx;
            if (Math.abs(det) < 1e-10) continue;
            const u = ((x - ax) * vz - (z - az) * vx) / det,
              v = (ux * (z - az) - uz * (x - ax)) / det;
            if (Math.min(u, v, 1 - u - v) >= -1e-8) {
              vertices = [
                [a, 1 - u - v],
                [b, u],
                [c, v],
              ];
              break;
            }
          }
          if (!vertices) throw Error('Missing water triangle at ' + x + ', ' + z);
          let px = 0,
            py = 0,
            pz = 0;
          gl.uniform1i(loc('meshVertex'), 1);
          for (const [id, weight] of vertices) {
            gl.uniform2f(loc('p'), positions[3 * id], positions[3 * id + 2]);
            gl.beginTransformFeedback(gl.POINTS);
            gl.drawArrays(gl.POINTS, 0, 1);
            gl.endTransformFeedback();
            gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out);
            px += out[0] * weight;
            py += out[1] * weight;
            pz += out[2] * weight;
          }
          gl.uniform1i(loc('meshVertex'), 0);
          return Math.abs(w.heightAt(originX + px, originZ + pz, t) - py);
        }
        for (const radius of [0, 50, 100, 200]) {
          const row = (byDistance[radius] ??= { maxHeightM: 0, maxNormal: 0, count: 0, meshSquares: 0, meshMaxM: 0 });
          for (let i = 0; i < 32; i++) {
            const x = Math.cos(i * 0.7) * radius,
              z = Math.sin(i * 0.7) * radius,
              t = 1000000 + i * 0.125;
            gl.uniform2f(loc('uv'), 0.5 + x / 640, 0.5 + z / 640);
            gl.uniform2f(loc('p'), x, z);
            gl.uniform1f(loc('waveSeconds'), w.shaderTime(t));
            gl.uniform2f(loc('swellOrigin'), w.swellOrigin.x, w.swellOrigin.y);
            gl.uniform4fv(loc('waveK'), w.shaderK);
            gl.beginTransformFeedback(gl.POINTS);
            gl.drawArrays(gl.POINTS, 0, 1);
            gl.endTransformFeedback();
            gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out);
            const sample = w.sample(originX + out[0], originZ + out[2], t);
            row.maxHeightM = Math.max(row.maxHeightM, Math.abs(out[1] - sample.height));
            row.maxNormal = Math.max(
              row.maxNormal,
              Math.hypot(out[3] - sample.normal.x, out[4] - sample.normal.y, out[5] - sample.normal.z),
            );
            const meshError = triangleHeight(x, z, t);
            row.meshSquares += meshError ** 2;
            row.meshMaxM = Math.max(row.meshMaxM, meshError);
            row.count++;
          }
          heightM = Math.max(heightM, row.maxHeightM);
          normal = Math.max(normal, row.maxNormal);
        }
      }
      for (const row of Object.values(byDistance)) {
        row.meshRmsM = Math.sqrt(row.meshSquares / row.count);
        delete row.meshSquares;
        if (row.meshRmsM > 0.08 || row.meshMaxM > 0.28)
          throw Error('Excess triangle interpolation error ' + JSON.stringify(row));
      }
      // Both rails share the [3.75, 7.5) m cell from wakeMask.test.ts. Probe 8 cm off each,
      // then repeat the coaster probe after its primary slot has gone stale.
      feedbackProgram(
        `#version 300 es
        precision highp float;
        out float selected;
        void main(){
          int slots=0x12;
          vec2 p=vec2(gl_VertexID==0 ? 3.84 : 6.061, 0.);
          vec4 hullPoses[2]=vec4[2](vec4(0.,0.,0.,1.),vec4(8.35,0.,0.,1.));
          vec4 hullSizes[2]=vec4[2](vec4(30.,8.,0.,0.),gl_VertexID==2 ? vec4(0.) : vec4(16.,4.7,0.,0.));
          ${hullSelectorGLSL}
          selected=float(index);
          gl_Position=vec4(0.,0.,0.,1.);
        }`,
        ['selected'],
      );
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, 3);
      gl.endTransformFeedback();
      const selected = new Float32Array(3);
      gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, selected);
      if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL feedback read failed');
      if (selected[0] !== 0 || selected[1] !== 1 || selected[2] !== 0)
        throw Error('Expected brig, coaster, then surviving brig (0,1,0), got ' + selected);
      // Run the contact shader just outside the beam at rest. A broken
      // crest catches the light, a gap keeps its shade and a lifted hull drains.
      feedbackProgram(
        `#version 300 es
        precision highp float;
        out vec2 result;
        void main(){
          int index=0;
          vec4 hullPoses[1]=vec4[1](vec4(0.,0.,0.,1.));
          vec4 hullSizes[1]=vec4[1](vec4(30.,8.,0.,1./30.));
          vec4 hullAttitudes[1]=vec4[1](vec4(0.,0.,gl_VertexID==2 ? 3. : 0.,0.));
          vec2 p=vec2(gl_VertexID==2 ? .32 : 3.97,0.), pressureSlope=vec2(0.);
          vec3 surfacePos=vec3(0.), normal=vec3(0.,1.,0.), sunDir=normal, moonDir=normal;
          vec3 chop=vec3(.5), longRipple=chop, ripples=vec3(0.);
          vec2 rudder=vec2(1.,0.);
          float day=1., nearWater=1., swirl=.5, broken=gl_VertexID==1 ? 0. : 1., breaking=.94;
          float contact=0., wash=0., hullShade=0., waterlineShade=0.;
          ${hullWaterGLSL}
          result=vec2(contact,waterlineShade);
          gl_Position=vec4(0.,0.,0.,1.);
        }`,
        ['result'],
      );
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, 3);
      gl.endTransformFeedback();
      const edge = new Float32Array(6);
      gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, edge);
      const [crest, lit, gap, shade, lifted] = edge;
      if (
        gl.getError() !== gl.NO_ERROR ||
        !(crest > gap && lit < shade && lifted === 0 && edge.every((v) => v >= 0 && v <= 1))
      )
        throw Error('Invalid crest, gap or lifted hull contact ' + edge);
      return { heightM, normal, byDistance, differing: differing.slice(-9) };
    },
    {
      moduleBase: process.env.PROBE_MODULE_BASE ?? '/@fs' + fileURLToPath(new URL('../src/', import.meta.url)),
      referenceGPU,
    },
  );
  assert.ok(error.heightM < 0.004 && error.normal < 0.003, JSON.stringify(error));
  console.log('600 GPU samples vs inverse CPU surface. Maximum errors', error);

  await page.goto(new URL('/?quality=low&paused=1&sea=storm&windKn=35&hud=0', url).href);
  await page.waitForFunction(() => window.__aosLab?.ready);
  await page.waitForLoadState('networkidle', { timeout: RESTORE_TIMEOUT_MS });
  // On hardware, several identical frames can pass while the driver compiles the first water program.
  await page.evaluate(async (timeoutMs) => {
    const gl = document.querySelector('#renderCanvas').getContext('webgl2');
    const draw = gl.drawElements;
    let waterDraws = 0;
    gl.drawElements = function (...args) {
      draw.apply(this, args);
      if (gl.getUniformLocation(gl.getParameter(gl.CURRENT_PROGRAM), 'airStrength')) waterDraws++;
    };
    try {
      const deadline = performance.now() + timeoutMs;
      while (waterDraws < 16) {
        if (performance.now() > deadline) throw Error('Water draw did not settle before context loss');
        await window.__aosLab.control.nextFrames(1);
      }
    } finally {
      gl.drawElements = draw;
    }
  }, RESTORE_TIMEOUT_MS);
  // A paused frame can repeat while the driver compiles the ship or terrain.
  // Wait on the active scene's materials before taking either side of the comparison.
  const waitForMaterials = () =>
    page.evaluate(async () => {
      const loaded = performance
        .getEntriesByType('resource')
        .find((entry) => entry.name.includes('/@babylonjs_core_Engines_engine.js?'));
      if (!loaded) throw Error('Cannot locate the active Babylon engine module');
      const { Engine } = await import(loaded.name);
      await Engine.LastCreatedScene.whenReadyAsync();
    });
  await waitForMaterials();
  const pixels = () =>
    page.evaluate(async () => {
      await window.__aosLab.control.nextFrames(1);
      return document.querySelector('#renderCanvas').toDataURL('image/png');
    });
  // The driver can finish another material after the first water draws. Use a
  // settled full scene as the reference for the byte-for-byte restore check.
  let before = await pixels();
  let matches = 0;
  const settleDeadline = Date.now() + RESTORE_TIMEOUT_MS;
  while (matches < 3 && Date.now() < settleDeadline) {
    const next = await pixels();
    matches = next === before ? matches + 1 : 0;
    before = next;
  }
  assert.equal(matches, 3, 'paused reference frame must settle before loss');
  await page.evaluate(async (restoreTimeoutMs) => {
    const canvas = document.querySelector('#renderCanvas');
    const extension = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    // A context that never comes back must fail here, not hang the probe until an outer timeout.
    const restored = new Promise((resolve, reject) => {
      const deadline = setTimeout(
        () => reject(new Error(`WebGL context not restored within ${restoreTimeoutMs} ms`)),
        restoreTimeoutMs,
      );
      canvas.addEventListener(
        'webglcontextrestored',
        () => {
          clearTimeout(deadline);
          resolve();
        },
        { once: true },
      );
    });
    canvas.addEventListener('webglcontextlost', () => setTimeout(() => extension.restoreContext(), 300), {
      once: true,
    });
    extension.loseContext();
    await restored;
    await window.__aosLab.control.nextFrames(12);
  }, RESTORE_TIMEOUT_MS);
  await waitForMaterials();
  let after = await pixels();
  const deadline = Date.now() + RESTORE_TIMEOUT_MS;
  while (after !== before && Date.now() < deadline) {
    await page.evaluate(() => window.__aosLab.control.nextFrames(4));
    after = await pixels();
  }
  assert.ok(after === before, 'paused storm must render identically after WebGL context restoration');
  const footprint = await page.evaluate(async () => {
    const control = window.__aosLab.control;
    const gl = document.querySelector('#renderCanvas').getContext('webgl2');
    const draw = gl.drawElements;
    let centre, rainAmount, surfPhase, edge;
    let draws = 0;
    const samples = [];
    // Inspect only these paused test frames, including a zoom where camera and ship are 650 m apart.
    gl.drawElements = function (...args) {
      draw.apply(this, args);

      const program = gl.getParameter(gl.CURRENT_PROGRAM);
      const loc = gl.getUniformLocation(program, 'gridCentre');
      if (!gl.getUniformLocation(program, 'airStrength')) return;
      draws++;
      edge = gl.getUniform(program, gl.getUniformLocation(program, 'gridEdge'));
      // Low draws no swash. Reading a missing uniform would throw inside the render loop and stop it.
      const swash = gl.getUniformLocation(program, 'surfPhase');
      surfPhase = swash ? gl.getUniform(program, swash) : null;
      const rain = gl.getUniformLocation(program, 'rainAmount');
      rainAmount = rain ? gl.getUniform(program, rain) : null;
      if (loc)
        centre = [gl.getUniform(program, loc), gl.getUniform(program, gl.getUniformLocation(program, 'eyeOffset'))];
    };
    try {
      control.setReducedMotion(false);
      for (const quality of ['low', 'high', 'medium', 'high', 'low', 'high']) {
        control.setQuality(quality);
        const target = { low: 1.7, medium: 1.4, high: 1.05 }[quality];
        for (const zoom of [0, 1]) {
          control.setZoom(zoom);
          const deadline = performance.now() + 30_000;
          do {
            centre = null;
            draws = 0;
            await control.nextFrames(1);
            if (!centre || draws !== 1) throw Error('Expected one ocean draw at ' + [quality, zoom, draws]);
            if (performance.now() > deadline) throw Error('Water preset never applied at ' + [quality, zoom, edge]);
          } while (Math.abs(edge - target) > 0.001);
          if ((quality === 'high') !== (rainAmount !== null))
            throw Error('Only High draws rain ripples, not ' + [quality, zoom, rainAmount]);
          const pose = control.pose();
          samples.push(Math.hypot(pose.x - centre[0][0], pose.z - centre[0][1]));
          if (zoom === 1 && Math.hypot(...centre[1]) < 80)
            throw Error('Missing tactical camera offset ' + JSON.stringify([quality, pose, Array.from(centre[1])]));
        }
      }
      control.setEnvironment({ sea: 'rough', windKn: 13 });
      await control.nextFrames(3);
      if (!(rainAmount > 0)) throw Error('Light rain should perturb the High surface');
      control.setReducedMotion(true);
      await control.nextFrames(3);
      if (rainAmount !== 0) throw Error('Rain ripples should stop with reduced motion');
      const frozen = surfPhase;
      control.step(1);
      await control.nextFrames(2);
      if (surfPhase !== frozen) throw Error('Swash moved with reduced motion');
      control.setReducedMotion(false);
      control.step(1);
      await control.nextFrames(2);
      if (surfPhase === frozen) throw Error('Swash failed to resume');
    } finally {
      gl.drawElements = draw;
    }
    return samples;
  });
  assert.ok(Math.max(...footprint) <= 0.001, 'full-band grid must stay on the hull at every zoom and preset');
  assert.deepEqual(errors, []);
  console.log('Synthetic float shore and live context restoration passed.');
} finally {
  await browser.close();
}
