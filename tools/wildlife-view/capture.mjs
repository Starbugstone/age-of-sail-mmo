// Wildlife evidence captures. Run from frontend/ in the Playwright container against this checkout's lab:
//   docker compose ... run --rm --no-deps e2e node ../tools/wildlife-view/capture.mjs <mode> [filter]
// Modes:
//   sheets   close contact sheets of every species and state from the turntable scene; with
//            SCENES=calm:19.6,rough:19.3 each view is taken again under the lab's own lights and haze
//            at those seas and hours, read from the lab first, named `<view>-<time>@<sea>-<hour>`
//   stills   the full lab with ?wildlife=fixture: close, medium, far × dawn, day, dusk, the sea
//            alternating calm and rough (STILLS=all for every combination); `scheduled` adds the
//            scheduled pod from ?wildlife=on
//   clips    frame-stepped PNG sequences for a few of those views at 960 × 540 and 12 frames a
//            second (CLIP_SIZE, CLIP_FPS, CLIP_FRAMES; assemble with ffmpeg on the host)
//   species  each shore and whale species where the fixtures put it, seen from the lab's own camera
//            position through a long lens (a spyglass view), with the lab's wide view beside it
//   budget   per preset: inspect() counts and animation-frame intervals with wildlife on and off
//            (ROUNDS alternating page loads), as JSON
//   draws    per preset: the engine's own draw calls per frame with the wildlife meshes hidden and
//            shown
//   soak     the lab under way with the fixtures while sea, hour and preset change: scene object
//            counts and the heap after garbage collection, start against end
// ASSETS=off keeps the procedural meshes in every mode (the lab's ?wildlifeModels=off), for the
// "before" of a comparison; otherwise each mode waits until the Blender models have loaded.
// Output goes to lab-captures/wildlife-species/ (git-ignored; WILDLIFE_CAPTURE_DIR moves it).
// Headless Chromium renders with SwiftShader: these prove looks and counts, never frame time.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

// Playwright is installed for the frontend workspace, the working directory, not beside this file.
const { chromium } = createRequire(path.resolve('package.json'))('@playwright/test');

const [mode = 'sheets', filter = ''] = process.argv.slice(2);
const BASE = process.env.LAB_URL ?? 'http://127.0.0.1:5174';
const OUT = path.resolve(process.env.WILDLIFE_CAPTURE_DIR ?? 'lab-captures/wildlife-species');
const TURNTABLE = '/@fs/app/frontend/packages/wildlife-view/src/render/turntable.ts';

const MODELS = process.env.ASSETS !== 'off';
let loadedBefore = -1;
/** What loading the models cost the last lab that was opened: steps, worst step and sum, ms (SwiftShader). */
let lastAdoption;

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
  if (MODELS && params.wildlife && params.wildlife !== 'off') {
    // The models load in the background and are adopted one a frame: wait until every file is in use
    // or refused. A preset with no near band asks for none, and there is nothing to wait for.
    await page.waitForFunction(() => window.__aosLab.control.inspect().wildlife.assetState !== 'loading', null, {
      timeout: 120_000,
    });
    const { assets, assetErrors, adoption } = await page.evaluate(() => window.__aosLab.control.inspect().wildlife);
    lastAdoption = Object.fromEntries(
      Object.entries(adoption).map(([k, v]) => [k, typeof v === 'number' ? Number(v.toFixed(2)) : v]),
    );
    if (assets.length !== loadedBefore || assetErrors.length)
      console.log('models', assets.length, JSON.stringify(assetErrors), JSON.stringify(lastAdoption));
    loadedBefore = assets.length;
  }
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

// SHIP=x,z,headingDeg holds the ship at a point for `budget` and `draws`, for example lying off the
// shore the `species` mode found, where all eight species are in range at once.
const SHIP = process.env.SHIP?.split(',').map(Number);
const atStation = SHIP ? { x: SHIP[0], z: SHIP[1], heading: SHIP[2], sails: 'furled' } : {};
const tag = SHIP ? '-shore' : '';
// WILDLIFE=off repeats a still without animals, to tell their marks from the lab's own.
const WILDLIFE = process.env.WILDLIFE ?? 'fixture';
const labParams = (extra) => ({
  wildlife: WILDLIFE,
  ...(MODELS ? {} : { wildlifeModels: 'off' }),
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

/** SCENES=calm:19.6,rough:19.3 as [sea, hour] pairs. */
const SCENES = (process.env.SCENES ?? '')
  .split(',')
  .filter(Boolean)
  .map((scene) => [scene.split(':')[0], Number(scene.split(':')[1])]);

if (mode === 'sheets') {
  await mkdir(path.join(OUT, 'sheets'), { recursive: true });
  // The lab's lights at each scene, as the lab sets them: the turntable has no sky of its own.
  const lights = [];
  if (SCENES.length) {
    await openLab(labParams({ sea: 'calm', hour: 12, wildlife: 'off' }));
    for (const [sea, hour] of SCENES) {
      await lab('setEnvironment', { sea, hour });
      await lab('nextFrames', 2);
      lights.push(
        await page.evaluate(async () => {
          const url = performance
            .getEntriesByType('resource')
            .map((r) => r.name)
            .find((n) => n.includes('@babylonjs_core_Engines_engine.js'));
          const scene = (await import(url)).Engine.LastCreatedScene;
          const rgb = (c) => [c.r, c.g, c.b];
          const sky = scene.lights.find((l) => l.getClassName() === 'HemisphericLight');
          const key = scene.lights.find((l) => l.getClassName() === 'DirectionalLight');
          return {
            sky: { diffuse: rgb(sky.diffuse), ground: rgb(sky.groundColor), intensity: sky.intensity },
            key: { travel: key.direction.asArray(), diffuse: rgb(key.diffuse), intensity: key.intensity },
            fog: { colour: rgb(scene.fogColor), density: scene.fogDensity },
          };
        }),
      );
    }
    await writeFile(path.join(OUT, 'sheets', 'lights.json'), JSON.stringify({ scenes: SCENES, lights }, null, 2));
  }
  // A module shown as text is a bare document on the lab's origin: Vite serves the turntable's
  // imports to it, but the lab itself never starts.
  await page.goto(`${BASE}/@vite/client`);
  await page.evaluate(
    async ([url, models]) => {
      document.body.innerHTML =
        '<canvas id="turntable" style="position:fixed;inset:0;width:100vw;height:100vh"></canvas>';
      const canvas = document.getElementById('turntable');
      canvas.width = innerWidth;
      canvas.height = innerHeight;
      const { createTurntable } = await import(url);
      window.__turntable = createTurntable(canvas, models ? { baseUrl: '/assets/wildlife/' } : undefined);
    },
    [TURNTABLE, MODELS],
  );
  console.log('models', JSON.stringify(await page.evaluate(() => window.__turntable.loaded())));
  const species = await page.evaluate(() => window.__turntable.species);
  const views = [
    // `fit` scales the distance to the row, so a whale fills the frame the way a gull does.
    ['side', { distanceM: 7.5, aroundDeg: 0, aboveDeg: 4, fit: true }],
    ['above', { distanceM: 9, aroundDeg: 25, aboveDeg: 55, fit: true }],
    ['below', { distanceM: 8, aroundDeg: -30, aboveDeg: -30, fit: true }],
    ['near', { distanceM: 2.6, aroundDeg: 30, aboveDeg: 18, column: 1, fit: true }],
    ['near-below', { distanceM: 2.4, aroundDeg: -35, aboveDeg: -25, column: 0, fit: true }],
    ['near-mid', { distanceM: 2.4, aroundDeg: 25, aboveDeg: 14, column: 2.5, low: true, fit: true }],
    ['near-rest', { distanceM: 2.2, aroundDeg: 20, aboveDeg: 12, column: 4, low: true, fit: true }],
    // One close view of each column, aimed at the animal wherever its state puts it. SHEET_AROUND
    // and SHEET_ABOVE turn the camera: 90 degrees around looks at the animal head on.
    ...[0, 1, 2, 3, 4].map((column) => [
      `column-${column}`,
      {
        distanceM: 2.2,
        aroundDeg: Number(process.env.SHEET_AROUND ?? 14),
        aboveDeg: Number(process.env.SHEET_ABOVE ?? 9),
        column,
        aim: true,
        fit: true,
      },
    ]),
    // Inside the near band at the distance the lab's camera really gets to: the model at a few dozen pixels.
    ['mid', { distanceM: 30, aroundDeg: 20, aboveDeg: 12, column: 1 }],
    ['far', { distanceM: 120, aroundDeg: 0, aboveDeg: 8, quality: 'medium' }],
    ['speck', { distanceM: 420, aroundDeg: 0, aboveDeg: 8, quality: 'medium' }],
  ];
  /** In the page: sets the turntable's lights and haze to a scene read from the lab, or back with null. */
  const relight = (light) => {
    const { scene } = window.__turntable;
    const sky = scene.lights.find((l) => l.getClassName() === 'HemisphericLight');
    const key = scene.lights.find((l) => l.getClassName() === 'DirectionalLight');
    const rgb = (c) => [c.r, c.g, c.b];
    window.__turntableDay ??= {
      sky: { diffuse: rgb(sky.diffuse), ground: rgb(sky.groundColor), intensity: sky.intensity },
      key: { travel: key.direction.asArray(), diffuse: rgb(key.diffuse), intensity: key.intensity },
      fog: { colour: rgb(scene.fogColor), density: scene.fogDensity },
      clear: rgb(scene.clearColor),
    };
    const to = light ?? window.__turntableDay;
    sky.diffuse.fromArray(to.sky.diffuse);
    sky.groundColor.fromArray(to.sky.ground);
    sky.intensity = to.sky.intensity;
    key.direction.fromArray(to.key.travel);
    key.diffuse.fromArray(to.key.diffuse);
    key.intensity = to.key.intensity;
    scene.fogColor.fromArray(to.fog.colour);
    scene.fogDensity = to.fog.density;
    scene.clearColor.set(...(to.clear ?? to.fog.colour), 1);
  };
  for (const [row, id] of species.entries()) {
    if (filter && !filter.split(',').some((part) => id.includes(part))) continue;
    // SHEET_VIEWS=side,near-rest takes the views of those names; one word takes every view it is part of.
    const wanted = (process.env.SHEET_VIEWS ?? '').split(',');
    const chosen = views.filter(([name]) => (wanted.length > 1 ? wanted.includes(name) : name.includes(wanted[0])));
    for (const [name, view] of chosen)
      for (const timeSec of (process.env.SHEET_TIMES ?? '0.31,0.47').split(',').map(Number)) {
        const stats = await page.evaluate((v) => window.__turntable.shot(v), {
          row,
          timeSec,
          ...view,
        });
        const file = path.join(OUT, 'sheets', `${id}-${name}-${timeSec}.png`);
        await page.screenshot({ path: file });
        console.log(file, JSON.stringify(stats));
        // The same view under each scene's lights, then back to the sheet's own daylight.
        for (const [n, [sea, hour]] of SCENES.entries()) {
          await page.evaluate(relight, lights[n]);
          await page.evaluate((v) => window.__turntable.shot(v), { row, timeSec, ...view });
          await page.screenshot({ path: path.join(OUT, 'sheets', `${id}-${name}-${timeSec}@${sea}-${hour}.png`) });
        }
        if (SCENES.length) await page.evaluate(relight, null);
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

if (mode === 'species') {
  // The lab camera never comes nearer than 38 m to the ship, and the ship cannot go ashore, so a
  // shag fills a dozen pixels in the lab's own view. These stills keep the camera where the lab
  // has it (levels of detail are chosen from there) and narrow the lens onto the animals.
  await mkdir(OUT, { recursive: true });
  const only = (name) => !filter || filter.split(',').some((part) => name.includes(part));
  const start = { sea: 'calm', hour: 10.5, zoom: 0, orbit: 0, sails: 'furled' };
  // SCENES repeats every still at those seas and hours, named `<still>@<sea>-<hour>`.
  await openLab(labParams(start));

  /** The fixture's own search (fixtures.ts findShore), to learn where it will set shore life out. */
  const findShore = (reach) =>
    page.evaluate((reach) => {
      const { control } = window.__aosLab;
      const from = control.pose();
      let best;
      for (let i = 0; i < 16; i++) {
        const ux = Math.sin((i * Math.PI) / 8),
          uz = Math.cos((i * Math.PI) / 8);
        for (let d = 50; d <= reach && (!best || d < best.d); d += 50) {
          if (control.elevationAt(from.x + ux * d, from.z + uz * d) < 0.5) continue;
          let wet = d - 50,
            dry = d;
          for (let n = 0; n < 8; n++) {
            const mid = 0.5 * (wet + dry);
            if (control.elevationAt(from.x + ux * mid, from.z + uz * mid) >= 0) dry = mid;
            else wet = mid;
          }
          best = { d: dry, x: from.x + ux * dry, z: from.z + uz * dry, ux, uz };
          break;
        }
      }
      if (!best) return null;
      const gx = control.elevationAt(best.x + 4, best.z) - control.elevationAt(best.x - 4, best.z),
        gz = control.elevationAt(best.x, best.z + 4) - control.elevationAt(best.x, best.z - 4);
      const steep = Math.hypot(gx, gz);
      return { ...best, from, inX: steep > 1e-3 ? gx / steep : best.ux, inZ: steep > 1e-3 ? gz / steep : best.uz };
    }, reach);

  let shore = await findShore(2500);
  if (!shore) {
    // No land near the lab's starting point: start again 700 m off the nearest shore there is.
    const far = await findShore(20000);
    if (!far) throw new Error('no shore in this region');
    await openLab(labParams({ ...start, x: Math.round(far.x - far.ux * 700), z: Math.round(far.z - far.uz * 700) }));
    shore = await findShore(2500);
  }
  console.log('shore', JSON.stringify(shore));

  // Page helpers: instance positions by species, and one frame through a long lens.
  await page.evaluate(async () => {
    const url = performance
      .getEntriesByType('resource')
      .map((r) => r.name)
      .find((n) => n.includes('@babylonjs_core_Engines_engine.js'));
    const { Engine } = await import(url);
    const scene = Engine.LastCreatedScene;
    const { control } = window.__aosLab;
    let lens;
    window.__species = {
      positions() {
        const out = {};
        for (const mesh of scene.meshes) {
          // A procedural mesh is named by its level's number, a model's by its name in the file.
          const match = /^wildlife (.+) (\d|lod0c|lod0|lod1)$/.exec(mesh.name);
          if (!match || !mesh.isEnabled() || !mesh.thinInstanceCount) continue;
          const data = mesh._thinInstanceDataStorage.matrixData;
          for (let i = 0; i < mesh.thinInstanceCount; i++) {
            const k = i * 16;
            (out[match[1]] ??= []).push({
              x: data[k + 12],
              y: data[k + 13],
              z: data[k + 14],
              // The body's forward axis: heading, and how upright it stands.
              headingRad: Math.atan2(data[k + 8], data[k + 10]),
              upright: data[k + 9] / Math.hypot(data[k + 8], data[k + 9], data[k + 10]),
              level: /^\d$/.test(match[2]) ? Number(match[2]) : match[2],
              ground: control.elevationAt(data[k + 12], data[k + 14]),
            });
          }
        }
        return out;
      },
      camera() {
        const p = scene.activeCamera.globalPosition;
        return { x: p.x, y: p.y, z: p.z };
      },
      /** Renders one frame from the lab camera's position, aimed at a point, and returns it as PNG. */
      shot(target, fovRad, eyeY) {
        const rig = scene.activeCamera;
        lens ??= rig.clone('wildlife-lens');
        lens.target.set(target.x, target.y, target.z);
        const eye = rig.globalPosition.clone();
        // From the deck: the same bearing, the eye brought down to a height above the sea.
        if (eyeY !== null) eye.y = eyeY;
        lens.setPosition(eye);
        lens.fov = fovRad;
        lens.minZ = 1;
        lens.maxZ = rig.maxZ;
        scene.activeCamera = lens;
        scene.render();
        const png = scene.getEngine().getRenderingCanvas().toDataURL('image/png');
        scene.activeCamera = rig;
        return png;
      },
    };
  });
  const positions = () => page.evaluate(() => window.__species.positions());

  /** Puts the ship at a point, turns the lab camera to look past her at `target`, and lets it settle. */
  async function station(ship, headingDeg, target, clearDeg = 35) {
    headingDeg = ((headingDeg % 360) + 360) % 360;
    const hold = () => lab('setPose', { x: ship.x, z: ship.z, headingDeg, speedKn: 0 });
    await hold();
    const bearing = (Math.atan2(target.x - ship.x, target.z - ship.z) * 180) / Math.PI;
    // Looking straight at the animals would put the ship's rig in front of them: stand off to one side.
    let orbit = -(bearing - headingDeg) + clearDeg;
    orbit = ((((orbit + 180) % 360) + 360) % 360) - 180;
    await lab('setOrbit', orbit);
    // The camera eases round over simulated time; the ship drifts a little meanwhile.
    for (let i = 0; i < 4; i++) {
      await lab('step', 1.5);
      await hold();
    }
    await lab('nextFrames', 3);
  }

  /**
   * One spyglass still of `target`, framed to show `radiusM` around it, with what was drawn.
   * `eyeY` brings the eye down from the lab camera to that height above the sea. With REFERENCE set
   * to a folder of earlier stills, the aim and the lens of the still of the same name are used
   * again, so a before and an after are taken through the same camera.
   */
  async function still(name, target, radiusM, notes = {}, eyeY = null) {
    const eye = await page.evaluate(() => window.__species.camera());
    if (eyeY !== null) eye.y = eyeY;
    let fovRad;
    const earlier = process.env.REFERENCE && path.join(path.resolve(process.env.REFERENCE), `${name}.json`);
    if (earlier && existsSync(earlier)) {
      const reference = JSON.parse(await readFile(earlier, 'utf8'));
      target = reference.target;
      fovRad = reference.lensFovRad;
      notes = { ...notes, sameCameraAs: process.env.REFERENCE };
    }
    const distance = Math.hypot(target.x - eye.x, target.y - eye.y, target.z - eye.z);
    fovRad ??= Math.min(0.8, Math.max(0.02, 2 * Math.atan((1.7 * radiusM) / distance)));
    const shoot = async (file) => {
      const png = await page.evaluate(([t, f, y]) => window.__species.shot(t, f, y), [target, fovRad, eyeY]);
      await writeFile(path.join(OUT, `${file}.png`), Buffer.from(png.split(',')[1], 'base64'));
    };
    await shoot(name);
    // The same animals through the same lens under other light: the paused lab changes at once.
    for (const [sea, hour] of SCENES) {
      await lab('setEnvironment', { sea, hour });
      await lab('nextFrames', 2);
      await shoot(`${name}@${sea}-${hour}`);
    }
    if (SCENES.length) {
      await lab('setEnvironment', { sea: start.sea, hour: start.hour });
      await lab('nextFrames', 2);
    }
    const seen = await page.evaluate(() => window.__aosLab.control.inspect().wildlife);
    const record = {
      name,
      cameraDistanceM: Math.round(distance),
      eye: { x: Number(eye.x.toFixed(2)), y: Number(eye.y.toFixed(2)), z: Number(eye.z.toFixed(2)) },
      lensFovRad: Number(fovRad.toFixed(4)),
      labFovRad: 0.8,
      target,
      ...notes,
      wildlife: { ...seen, events: undefined },
    };
    await writeFile(path.join(OUT, `${name}.json`), JSON.stringify(record, null, 2));
    console.log(name, `${record.cameraDistanceM} m`, `fov ${record.lensFovRad}`, JSON.stringify(notes));
  }
  const centre = (list) => ({
    x: list.reduce((sum, p) => sum + p.x, 0) / list.length,
    y: list.reduce((sum, p) => sum + p.y, 0) / list.length,
    z: list.reduce((sum, p) => sum + p.z, 0) / list.length,
  });
  const spread = (list, c) => Math.max(...list.map((p) => Math.hypot(p.x - c.x, p.z - c.z)));
  const levels = (list) => [...new Set(list.map((p) => p.level))].sort();

  // The renderer brings a whale up every 20 s for 7 s, offset by its slot (renderer.ts OFFSET and
  // the fin whale's `blow` in visuals.ts). The fixture's whales are the second batch, slots 0 and 1.
  const PERIOD = 20,
    SURFACING = 7,
    WHALE_MS = 2.6;
  const slotOffset = (slot) => (Math.imul(((slot + 17) & 63) + 3, 0x85ebca6b) >>> 0) / 2 ** 32;
  /** Seconds from `timeSec` until the whale in `slot` is `breath` (0–1) of the way through a surfacing. */
  const untilBreath = (slot, timeSec, breath) => {
    const now = (timeSec / PERIOD + slotOffset(slot)) % 1;
    return (((((breath * SURFACING) / PERIOD - now) % 1) + 1) % 1) * PERIOD;
  };

  // --- The passing fin whale, before the ship leaves the stage: one surfacing in five stills.
  if (only('whale')) {
    let whale = (await positions())['fin-whale']?.[0];
    if (!whale) console.log('no fin whale drawn from the start position');
    else {
      for (const [n, breath] of [0.12, 0.3, 0.45, 0.62, 0.85].entries()) {
        // Turning the camera takes six simulated seconds, and the whale swims on meanwhile: lie
        // abeam of where it will be when the moment comes, 75 m off and on the same course.
        const wait = untilBreath(0, (await lab('pose')).simTimeSec + 6, breath);
        const run = WHALE_MS * (6 + wait);
        const then = { x: whale.x + run * Math.sin(whale.headingRad), z: whale.z + run * Math.cos(whale.headingRad) };
        const ship = { x: then.x + 75 * Math.cos(whale.headingRad), z: then.z - 75 * Math.sin(whale.headingRad) };
        await station(ship, (whale.headingRad * 180) / Math.PI, then, 28);
        if (wait > 0.05) await lab('step', wait);
        await lab('nextFrames', 3);
        whale = (await positions())['fin-whale']?.[0] ?? whale;
        const ahead = {
          x: whale.x + 3 * Math.sin(whale.headingRad),
          y: 1.5,
          z: whale.z + 3 * Math.cos(whale.headingRad),
        };
        await still(`fin-whale-${n}-breath-${breath}`, ahead, 13, {
          surfacing: breath,
          level: whale.level,
          originY: Number(whale.y.toFixed(2)),
        });
        if (n === 2) await page.screenshot({ path: path.join(OUT, 'fin-whale-lab-view.png') });
      }
    }
  }
  if (only('far-blow')) {
    // The second whale is posed 1.5 km to port and 2.3 km or more ahead of the stage (fixtures.ts),
    // beyond every preset's last level: only its blow is drawn, and only within 3 km (the fin
    // whale's `blow.rangeM`), which is the first 115 s of each 400 s passage. The stage is wherever
    // the ship was when she last got 400 m from the one before, so take her somewhere new with open
    // water all the way to the whale's track and look where the whale must be.
    const AHEAD_M = 2300,
      PORT_M = 1500,
      PASSAGE_SEC = 400,
      IN_RANGE_SEC = 100;
    const track = (stage, time) => {
      const a = AHEAD_M + WHALE_MS * (time % PASSAGE_SEC),
        sin = Math.sin((stage.headingDeg * Math.PI) / 180),
        cos = Math.cos((stage.headingDeg * Math.PI) / 180);
      return { x: stage.x + a * sin - PORT_M * cos, y: 3, z: stage.z + a * cos + PORT_M * sin };
    };
    const from = await lab('pose');
    const candidates = [];
    for (let ring = 1; ring <= 6; ring++)
      for (let around = 0; around < 8; around++)
        for (let turn = 0; turn < 12; turn++) {
          const stage = {
            x: Math.round(from.x + ring * 1000 * Math.sin((around * Math.PI) / 4)),
            z: Math.round(from.z + ring * 1000 * Math.cos((around * Math.PI) / 4)),
            headingDeg: turn * 30,
          };
          // The nearer whale starts 260 m astern and 230 m to port. If it were left out for want of
          // water the distant one would take its slot, and with it another surfacing time.
          const sin = Math.sin((turn * Math.PI) / 6),
            cos = Math.cos((turn * Math.PI) / 6);
          const near = [-260, 800].map((a) => ({ x: stage.x + a * sin - 230 * cos, z: stage.z + a * cos + 230 * sin }));
          candidates.push({ stage, near, ends: [track(stage, 0), track(stage, IN_RANGE_SEC)] });
        }
    const stage = await page.evaluate((list) => {
      const { control } = window.__aosLab;
      // Deep water under the ship and along the whale's track, and nothing dry on the way there.
      const open = (a, b, deepest) => {
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 50));
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          if (control.elevationAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > deepest) return false;
        }
        return true;
      };
      for (const { stage, near, ends } of list)
        if (
          open(stage, stage, -20) &&
          open(near[0], near[1], -10) &&
          open(ends[0], ends[1], -10) &&
          open(stage, ends[0], -2) &&
          open(stage, ends[1], -2)
        )
          return stage;
      return null;
    }, candidates);
    if (!stage) console.log('no open water for the distant whale within 6 km');
    else {
      await lab('setPose', { ...stage, speedKn: 0 });
      await lab('nextFrames', 3);
      const passage = (await lab('pose')).simTimeSec % PASSAGE_SEC;
      // Leave room for the camera to come round (6 s) and for one whole surfacing.
      if (passage > IN_RANGE_SEC - 30) {
        for (let left = PASSAGE_SEC - passage + 2; left > 0; left -= 20) {
          await lab('step', Math.min(20, left));
          await lab('setPose', { ...stage, speedKn: 0 });
        }
      }
      await station(stage, stage.headingDeg, track(stage, (await lab('pose')).simTimeSec + 12), 30);
      for (const breath of [0.32, 0.42, 0.52]) {
        const wait = untilBreath(1, (await lab('pose')).simTimeSec, breath);
        if (wait > 0.05) await lab('step', wait);
        await lab('setPose', { ...stage, speedKn: 0 });
        await lab('nextFrames', 3);
        const time = (await lab('pose')).simTimeSec;
        const target = track(stage, time);
        const drawn = (await positions())['fin-whale']?.length ?? 0;
        await still(`fin-whale-far-blow-${breath}`, target, 45, {
          surfacing: breath,
          passageSec: Number((time % PASSAGE_SEC).toFixed(1)),
          whaleDistanceM: Math.round(Math.hypot(target.x - stage.x, target.z - stage.z)),
          whalesDrawn: drawn,
          // The puffs are held at a least size on the lab's screen, so the long lens magnifies them.
          lens: 'magnified',
        });
        if (breath === 0.42) await page.screenshot({ path: path.join(OUT, 'fin-whale-far-blow-lab-view.png') });
      }
    }
  }

  // --- The shore. Lie off it, bows to seaward, close enough for full detail.
  if (!filter || filter.split(',').some((part) => /shore|shag|heron|goat|seal|gull|dolphin/.test(part))) {
    const depthOk = (d) =>
      page.evaluate(
        ([s, d]) => {
          const { control } = window.__aosLab;
          for (const along of [-20, 0, 20])
            for (const out of [-15, 0, 15])
              if (
                control.elevationAt(s.x - s.inX * (d + out) + s.inZ * along, s.z - s.inZ * (d + out) - s.inX * along) >
                -7
              )
                return false;
          return true;
        },
        [shore, d],
      );
    let off = 30;
    while (off < 400 && !(await depthOk(off))) off += 5;
    const ship = { x: shore.x - shore.inX * off, z: shore.z - shore.inZ * off };
    const seawardDeg = (Math.atan2(-shore.inX, -shore.inZ) * 180) / Math.PI;
    console.log('lying', off, 'm off the shore');
    await station(ship, seawardDeg, { x: shore.x, z: shore.z });
    const seen = await positions();
    await writeFile(path.join(OUT, 'shore-positions.json'), JSON.stringify({ shore, ship, seen }, null, 2));
    await page.screenshot({ path: path.join(OUT, 'shore-lab-view.png') });

    // Each group: name, animals, margin round them (metres) and, for a view from the deck, the
    // eye's height above the sea. The lab camera is high above the deck and looks down on a shore.
    const DECK_EYE_M = 6;
    const groups = [];
    /** A close still from the lab camera, the same from the deck, and a wider one of its surroundings. */
    const portrait = (name, animal, margin) => {
      groups.push([name, [animal], margin]);
      groups.push([`${name}-deck`, [animal], margin, DECK_EYE_M]);
      groups.push([`${name}-medium`, [animal], 5 * margin]);
      groups.push([`${name}-medium-deck`, [animal], 5 * margin, DECK_EYE_M]);
    };
    const shags = seen['mediterranean-shag'] ?? [];
    // Perched: on land and within a bird's height of it. Floating: over water, at the surface.
    const perched = shags.filter((p) => p.ground > 0.2 && p.y - p.ground < 1.5);
    const floating = shags.filter((p) => p.ground < 0 && p.y < 0.6);
    if (perched.length) {
      groups.push(['shag-perched', perched, 1.2]);
      portrait('shag-perched-close', perched[0], 1.1);
    }
    if (floating.length) groups.push(['shag-floating', floating, 1.5]);
    const herons = (seen['grey-heron'] ?? []).filter((p) => p.y - p.ground < 1.2);
    if (herons.length) {
      groups.push(['heron-shallows', herons, 2]);
      for (const [i, heron] of herons.entries()) groups.push([`heron-${i}`, [heron], 1.6]);
      groups.push(['heron-0-deck', [herons[0]], 1.6, DECK_EYE_M]);
    }
    const goats = seen.goat ?? [];
    if (goats.length) {
      groups.push(['goat-herd', goats, 3]);
      portrait('goat-close', goats[0], 1.8);
      if (goats[1]) {
        groups.push(['goat-walking', [goats[1]], 1.8]);
        groups.push(['goat-walking-deck', [goats[1]], 1.8, DECK_EYE_M]);
      }
    }
    const seals = seen['monk-seal'] ?? [];
    const hauled = seals.filter((p) => p.ground > 0.2),
      swimming = seals.filter((p) => p.ground <= 0.2);
    if (hauled.length) portrait('seal-hauled-out', hauled[0], 2.6);
    if (swimming.length) groups.push(['seal-swimming', swimming, 3]);
    // The ship's own company: the gull nearest the lab camera, and the dolphin highest out of the water.
    const eye = await page.evaluate(() => window.__species.camera());
    const gulls = [...(seen['yellow-legged-gull'] ?? [])].sort(
      (p, q) => Math.hypot(p.x - eye.x, p.z - eye.z) - Math.hypot(q.x - eye.x, q.z - eye.z),
    );
    if (gulls.length) groups.push(['gull-nearest', [gulls[0]], 1.4]);
    const dolphins = [...(seen['bottlenose-dolphin'] ?? [])].sort((p, q) => q.y - p.y);
    if (dolphins.length) groups.push(['dolphin-highest', [dolphins[0]], 2.4]);

    for (const [name, list, margin, eyeY = null] of groups) {
      if (!only(name) && !only('shore')) continue;
      const c = centre(list);
      await station(ship, seawardDeg, c);
      // Animals that move are read again where they are now.
      const now =
        (await positions())[
          name.startsWith('shag')
            ? 'mediterranean-shag'
            : name.startsWith('heron')
              ? 'grey-heron'
              : name.startsWith('goat')
                ? 'goat'
                : name.startsWith('gull')
                  ? 'yellow-legged-gull'
                  : name.startsWith('dolphin')
                    ? 'bottlenose-dolphin'
                    : 'monk-seal'
        ] ?? [];
      const moved = list.map((p) =>
        now.reduce(
          (best, q) => (Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z) ? q : best),
          now[0] ?? p,
        ),
      );
      const at = centre(moved.length ? moved : list);
      await still(
        name,
        { x: at.x, y: at.y + 0.2, z: at.z },
        spread(moved, at) + margin,
        { animals: list.length, levels: levels(moved), groundM: moved.map((p) => Number(p.ground.toFixed(2))) },
        eyeY,
      );
    }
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
        await openLab(
          labParams({ wildlife, quality, sea: 'breeze', hour: 13.5, zoom: 0.2, orbit: -140, ...atStation }),
        );
        if (SHIP) await lab('step', 4);
        else await underWay(4);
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
    await writeFile(path.join(OUT, `budget-${quality}${tag}.json`), JSON.stringify(row, null, 2));
  }
}

if (mode === 'draws') {
  // What the engine counts, against what inspect() reports. The lab is paused, so the animals stay
  // where they are; a layer mask hides the wildlife meshes without the renderer noticing.
  await mkdir(OUT, { recursive: true });
  await openLab(
    labParams({
      wildlife: 'fixture',
      quality: 'high',
      sea: 'breeze',
      hour: 13.5,
      zoom: 0.2,
      orbit: -140,
      ...atStation,
    }),
  );
  if (SHIP) await lab('step', 4);
  else await underWay();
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
      // The lab resets Babylon's draw-call counter before each frame (lab.ts), so after a frame
      // frameStats().window.drawCalls is that frame's count.
      const perFrame = async (mask) => {
        for (const m of meshes) m.layerMask = mask;
        await control.nextFrames(3);
        return control.frameStats().window.drawCalls;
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
  await writeFile(path.join(OUT, `draws${tag}.json`), JSON.stringify(rows, null, 2));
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
