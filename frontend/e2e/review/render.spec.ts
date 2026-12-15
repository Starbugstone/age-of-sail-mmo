// Visual review, step 1 (`review.sh`, Playwright project `review`): renders the fixed shots of
// shots.json at each preset. Output (git-ignored), relative to frontend/:
//   lab-captures/review/<label>/<preset>/<id>.png    the capture, at the list's viewport
//   lab-captures/review/<label>/<preset>/<id>.json   the shot as rendered, what the page read back
//                                                    (ship, clock, weather, camera), cost counters, commit
// pair.spec.ts then pairs two labels. Headless Chromium renders in software: slow, and its timings
// are never performance evidence.
//
// Environment: REVIEW_LABEL (folder name), REVIEW_COMMIT (short SHA of the checkout being served),
// REVIEW_SHOTS=id,id · REVIEW_SUBJECT=ship,sea · REVIEW_SCENE=lab|game · REVIEW_PRESETS=high,medium
// (filters), REVIEW_REUSE=1 (keep a capture this commit already has of the same shot; `only` renders
// nothing and fails for each capture that is missing), REVIEW_HOOK=0 (the checkout predates the game
// capture hook: record that for its game shots without opening them).
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { CaptureControl } from '../../apps/ocean-lab/src/atlas/capture';
import type { LabControl } from '../../apps/ocean-lab/src/control';
import { expect, lab, labState, openLab, test } from '../support/lab';
import { HARNESS, sameRequest, type Capture, type Counters, type Sidecar, type Skipped } from './pairs';
import { loadShots, selectShots, shotQuery, type GameShot, type LabShot, type Preset } from './shots';

const ROOT = path.resolve(process.env.LAB_CAPTURE_DIR ?? 'lab-captures', 'review');
const LABEL = process.env.REVIEW_LABEL || 'work';
const COMMIT = process.env.REVIEW_COMMIT || process.env.LAB_GIT_SHA || 'unknown';
const REUSE = process.env.REVIEW_REUSE === '1' || process.env.REVIEW_REUSE === 'only';
const CHECK_ONLY = process.env.REVIEW_REUSE === 'only';
const NO_HOOK = process.env.REVIEW_HOOK === '0';
const list = loadShots();
const { shots, presets } = selectShots(list, {
  ids: process.env.REVIEW_SHOTS,
  subject: process.env.REVIEW_SUBJECT,
  scene: process.env.REVIEW_SCENE,
  presets: process.env.REVIEW_PRESETS,
});

type Maestrale = { capture?: CaptureControl };
type Rendered = { framing: unknown; counters: Counters; renderer: string; seconds: { load: number; settle: number } };
const seconds = (fromMs: number) => Math.round((Date.now() - fromMs) / 100) / 10;

test.describe.configure({ mode: 'default' });
test.use({ viewport: list.viewport, deviceScaleFactor: 1 });

for (const shot of shots)
  for (const preset of presets)
    test(`render ${shot.id} @ ${preset}`, async ({ page }, info) => {
      const dir = path.join(ROOT, LABEL, preset);
      const png = path.join(dir, `${shot.id}.png`);
      const json = path.join(dir, `${shot.id}.json`);
      const existing = await readFile(json, 'utf8').then(
        (text) => JSON.parse(text) as Sidecar,
        () => null,
      );
      if (REUSE && existing && sameRequest(existing, shot, preset, COMMIT, list.viewport)) {
        console.log(`[review] kept ${LABEL}/${preset}/${shot.id} (same shot, commit ${COMMIT})`);
        return;
      }
      const hookless = shot.scene === 'game' && NO_HOOK;
      expect(!CHECK_ONLY || hookless, `${LABEL}/${preset}/${shot.id} has not been rendered at ${COMMIT}`).toBe(true);
      await mkdir(dir, { recursive: true });
      // A failed render must not leave an older picture standing in for this one.
      await Promise.all([rm(png, { force: true }), rm(json, { force: true })]);
      const started = Date.now();
      const rendered = hookless
        ? null
        : shot.scene === 'game'
          ? await renderGame(page, shot, preset)
          : await renderLab(page, shot, preset);
      if (!rendered) {
        const skipped: Skipped = {
          harness: HARNESS,
          id: shot.id,
          preset,
          label: LABEL,
          commit: COMMIT,
          skipped: 'no-capture-hook',
          reason: `Commit ${COMMIT} predates the game capture hook: the Mediterranean game cannot be framed there.`,
        };
        await writeFile(json, JSON.stringify(skipped, null, 2) + '\n');
        info.annotations.push({ type: 'no capture hook', description: skipped.reason });
        test.skip(true, skipped.reason);
        return;
      }
      // The game's hook holds its last frame; the fixture keeps drawing the same paused one. Stop its
      // loop from here, on any commit, so the picture is of a frame and not between two.
      if (shot.scene === 'lab') await page.evaluate(() => void (window.requestAnimationFrame = () => 0));
      // At load average 30+ one software-rendered frame can outlast Playwright's 30 s default.
      const shooting = Date.now();
      await page.screenshot({ path: png, timeout: 180_000 });
      const shotSec = seconds(shooting);
      const capture: Capture = {
        harness: HARNESS,
        id: shot.id,
        preset,
        label: LABEL,
        commit: COMMIT,
        definition: shot,
        viewport: list.viewport,
        url: page.url(),
        framing: rendered.framing,
        counters: rendered.counters,
        renderer: rendered.renderer,
        capturedAtUtc: new Date().toISOString(),
        seconds: { ...rendered.seconds, screenshot: shotSec, total: seconds(started) },
      };
      await writeFile(json, JSON.stringify(capture, null, 2) + '\n');
      console.log(`[review] ${LABEL}/${preset}/${shot.id} in ${capture.seconds.total} s`);
    });

/** Null when this checkout's game has no capture hook. */
async function renderGame(page: Page, shot: GameShot, preset: Preset): Promise<Rendered | null> {
  const started = Date.now();
  // A refused shot (a position the brig cannot float at) is reported by the page as an error.
  let refuse: (error: Error) => void = () => undefined;
  const refused = new Promise<never>((_, reject) => (refuse = reject));
  page.on('pageerror', (e) => refuse(e));
  page.on('console', (m) => {
    if (m.type() === 'error') refuse(new Error(m.text()));
  });
  await page.goto('/?' + shotQuery(shot, preset));
  const hook = await Promise.race([
    refused,
    page
      .waitForFunction(
        () => {
          const game = (window as unknown as { __maestrale?: Maestrale }).__maestrale;
          return game ? (game.capture ? 'hook' : 'none') : false;
        },
        null,
        { timeout: 300_000 },
      )
      .then((handle) => handle.jsonValue()),
  ]);
  if (hook !== 'hook') return null;
  const load = seconds(started);
  const settling = Date.now();
  const state = await Promise.race([
    refused,
    page.evaluate(async (stepSec) => {
      const capture = (window as unknown as { __maestrale: Required<Maestrale> }).__maestrale.capture;
      if (stepSec) await capture.step(stepSec);
      return capture.settled();
    }, shot.step),
  ]);
  const { counters, frames: _frames, ...framing } = state;
  expect(state.grounded, 'the framing must not put the ship aground').toBe(false);
  expect(state.paused, 'a capture is a held frame').toBe(true);
  expect(state.hudHidden, 'the HUD is hidden exactly when the shot says hud=0').toBe(shot.params.hud === 0);
  expect([state.render.width, state.render.height], 'the frame is drawn at the capture size').toEqual([
    list.viewport.width,
    list.viewport.height,
  ]);
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return String((info && gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) ?? '');
  });
  return { framing, counters, renderer, seconds: { load, settle: seconds(settling) } };
}

async function renderLab(page: Page, shot: LabShot, preset: Preset): Promise<Rendered> {
  const started = Date.now();
  await openLab(page, { ...shot.params, quality: preset });
  // The fixture ignores a parameter it cannot read; a shot that lost one is another shot.
  expect((await labState(page)).paramWarnings, 'every parameter of the shot was accepted').toEqual([]);
  // One call, so no frame is drawn between the orders: a frame that slipped in between the speed and
  // the step left the sails, pennants and wake in a second state on some runs (2026-12-16).
  await page.evaluate(
    ({ waypoint, underWay }) => {
      const control = (window as unknown as { __aosLab: { control: LabControl } }).__aosLab.control;
      if (waypoint) control.setWaypoint(waypoint);
      if (!underWay) return;
      const p = control.pose();
      control.setPose({ x: p.x, z: p.z, headingDeg: p.headingDeg, speedKn: underWay.speedKn });
      control.step(underWay.seconds);
    },
    { waypoint: shot.waypoint ?? null, underWay: shot.underWay ?? null },
  );
  const load = seconds(started);
  const settling = Date.now();
  // Models and textures still arrive after `ready`: wait until the cost of a frame stops changing.
  const reading = async () => {
    await lab(page, 'nextFrames', 1);
    const frame = (await lab(page, 'frameStats')).window;
    const scene = await lab(page, 'sceneResources');
    const counters: Counters = {
      drawCalls: frame.drawCalls,
      activeMeshes: frame.meshes,
      meshes: scene.meshes,
      materials: scene.materials,
      textures: scene.textures,
    };
    return { counters, water: (await lab(page, 'inspect')).waterQuality };
  };
  let last = await reading();
  for (let same = 0, frames = 0; same < 3; frames++) {
    expect(frames, 'the island scene keeps changing after 80 frames').toBeLessThan(80);
    const next = await reading();
    same = next.water === preset && JSON.stringify(next.counters) === JSON.stringify(last.counters) ? same + 1 : 0;
    last = next;
  }
  const pose = await lab(page, 'pose');
  const state = await labState(page);
  expect(pose.grounded, 'the framing must not put the ship aground').toBe(false);
  expect(state.quality, 'the preset asked for').toBe(preset);
  const { reducedMotion: _motion, ...camera } = await lab(page, 'camera');
  const profile = await lab(page, 'profile');
  const framing = {
    pose,
    camera,
    environment: state.environment,
    quality: state.quality,
    waterQuality: last.water,
    hudVisible: state.ui.hudVisible,
    waypoint: state.ship.waypoint,
    paused: state.sim.paused,
  };
  return {
    framing,
    counters: last.counters,
    renderer: profile.gpu.renderer,
    seconds: { load, settle: seconds(settling) },
  };
}
