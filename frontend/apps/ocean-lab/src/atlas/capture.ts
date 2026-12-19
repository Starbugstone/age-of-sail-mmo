import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Scene } from '@babylonjs/core/scene';
import type { QualityPreset, SailPlan, SeaStateId, Vec2 } from '@aos/contracts';
import { msToKnots } from '@aos/contracts';
import { FIXED_STEP_SEC } from '@aos/sailing-model';
import type { CameraRig } from '../cameraRig';
import type { CaptureShot } from './captureShot';

/**
 * Drives the solo game for review captures (`window.__maestrale.capture`, docs/client.md#visual-review).
 * Loaded only by a dev server showing a capture shot; see captureShot.ts for what a shot may change.
 */
export interface CaptureHost {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly rig: CameraRig;
  readonly shot: CaptureShot;
  /** One pass of the game loop: simulate `dtSec`, then draw unless told not to. */
  frame(now: number, dtSec: number, draw: boolean): void;
  /** The sea and the ship have drawn and the coast under the ship is built. */
  loaded(): boolean;
  /** Render scale of the graphics preset in use. */
  scaling(): number;
  /** Start the hull's wave response again from the sea as it now is. */
  resetMotion(): void;
  read(): {
    pos: Vec2;
    headingRad: number;
    speedMs: number;
    sails: SailPlan;
    grounded: boolean;
    timeSec: number;
    utcMs: number;
    seaState: SeaStateId;
    windFromRad: number;
    windSpeedMs: number;
    sunHour: number;
    heaveM: number;
    pitchRad: number;
    rollRad: number;
    quality: QualityPreset;
    hudHidden: boolean;
  };
}

/** What the page drew, for the capture's sidecar and the pair check. */
export interface CaptureState {
  pos: Vec2;
  headingDeg: number;
  speedKn: number;
  sails: SailPlan;
  grounded: boolean;
  timeSec: number;
  utcMs: number;
  paused: boolean;
  hudHidden: boolean;
  /** How the hull sits on the waves: it moves every rope and spar, so two views must agree on it. */
  attitude: { heaveM: number; pitchDeg: number; rollDeg: number };
  env: { seaState: SeaStateId; windFromDeg: number; windKn: number; sunHour: number };
  camera: {
    zoom: number;
    orbitDeg: number;
    alphaRad: number;
    betaRad: number;
    radiusM: number;
    fovRad: number;
    /** Scene coordinates: metres from the shot's start position. */
    target: [number, number, number];
    eye: [number, number, number];
  };
  quality: QualityPreset;
  render: { width: number; height: number; scaling: number };
  /** Cost counters of the last drawn frame. SwiftShader timings are never evidence; counts are. */
  counters: {
    drawCalls: number;
    activeMeshes: number;
    activeIndices: number;
    meshes: number;
    materials: number;
    textures: number;
    geometries: number;
  };
  /** Frames drawn since the page loaded (diagnosis only: it varies with loading). */
  frames: number;
}

export interface CaptureControl {
  /**
   * Advance the simulation in whole fixed steps without drawing; at most 600 s. It first waits
   * for everything the shot shows to load: waves shoal over the coast under the ship, so a ship
   * stepped before that coast arrived would ride a different sea.
   */
  step(seconds: number): Promise<CaptureState>;
  /**
   * Resolves once everything the shot shows has loaded and the frame on the canvas is the final
   * one at the preset's resolution. That frame then stays on the canvas, with nothing drawn over
   * it, until the next `step()` or `settled()`: a screenshot of a page that keeps drawing waits on
   * every software-rendered frame. Rejects when loading stalls.
   */
  settled(timeoutMs?: number): Promise<CaptureState>;
  state(): CaptureState;
}

/** Render scale until the shot has loaded: software WebGL spends its time on pixels, and loading needs none. */
const WARM_SCALING = 6;
/** The scene has settled when this many frames in a row cost the same (draw calls, meshes, textures). */
const STABLE_FRAMES = 4;
/**
 * Frames then drawn at the preset's resolution. The second is the capture; every frame costs
 * seconds in software, and the page's GPU work is queued, so a screenshot waits for all of them.
 */
const FINAL_FRAMES = 2;
/** Every throttle in the game loop (HUD, traffic, save) is shorter than one of these. */
const FRAME_MS = 60_000;
const deg = (rad: number) => (rad * 180) / Math.PI;

export function createCapture(host: CaptureHost) {
  const { engine, scene, rig, shot } = host;
  const paused = shot.paused;
  let drawn = 0;
  let clock = 0;
  let last = performance.now();
  let warm = true;
  let stable = 0;
  let final = 0;
  let signature = '';
  let busy = 0;
  let held = false;
  let rested = false;
  /** `picture`: wants the final frame on the canvas, not only a loaded scene. */
  let waiting: { picture: boolean; resolve(state: CaptureState): void }[] = [];
  // As in the island fixture: Babylon only resets this counter per frame when asked to.
  scene.onBeforeRenderObservable.add(() => engine._drawCalls?.fetchNewFrame());

  // Babylon reports its own loads (scene.isLoading). The rest of the game fetches its files, and
  // one still on its way is in no scene counter yet.
  const fetch0 = window.fetch.bind(window);
  window.fetch = (...args: Parameters<typeof fetch>) => {
    busy++;
    return fetch0(...args).finally(() => busy--);
  };

  const counters = (): CaptureState['counters'] => ({
    drawCalls: engine._drawCalls?.current ?? 0,
    activeMeshes: scene.getActiveMeshes().length,
    activeIndices: scene.getActiveIndices(),
    meshes: scene.meshes.length,
    materials: scene.materials.length,
    textures: scene.textures.length,
    geometries: scene.geometries.length,
  });

  function state(): CaptureState {
    const r = host.read();
    const camera = rig.camera;
    return {
      pos: { ...r.pos },
      headingDeg: ((deg(r.headingRad) % 360) + 360) % 360,
      speedKn: msToKnots(r.speedMs),
      sails: r.sails,
      grounded: r.grounded,
      timeSec: r.timeSec,
      utcMs: r.utcMs,
      paused,
      hudHidden: r.hudHidden,
      attitude: { heaveM: r.heaveM, pitchDeg: deg(r.pitchRad), rollDeg: deg(r.rollRad) },
      env: {
        seaState: r.seaState,
        windFromDeg: ((deg(r.windFromRad) % 360) + 360) % 360,
        windKn: msToKnots(r.windSpeedMs),
        sunHour: r.sunHour,
      },
      camera: {
        zoom: rig.zoom,
        orbitDeg: deg(rig.orbitOffset),
        alphaRad: camera.alpha,
        betaRad: camera.beta,
        radiusM: camera.radius,
        fovRad: camera.fov,
        target: camera.target.asArray(),
        eye: camera.globalPosition.asArray(),
      },
      quality: r.quality,
      render: {
        width: engine.getRenderWidth(),
        height: engine.getRenderHeight(),
        scaling: engine.getHardwareScalingLevel(),
      },
      counters: counters(),
      frames: drawn,
    };
  }

  function loaded() {
    return host.loaded() && busy === 0 && !scene.isLoading && scene.isReady(false);
  }

  /** The render loop calls this in place of the game's own frame. */
  function tick() {
    if (held) return;
    const real = performance.now();
    const dtSec = paused ? 0 : Math.min(0.2, (real - last) / 1000);
    last = real;
    const scaling = warm ? WARM_SCALING : host.scaling();
    if (engine.getHardwareScalingLevel() !== scaling) engine.setHardwareScalingLevel(scaling);
    const before = scene.getRenderId();
    host.frame((clock += FRAME_MS), dtSec, true);
    if (scene.getRenderId() === before) return; // Covered by a dialog or the tab is hidden.
    drawn++;
    if (!paused) {
      warm = false;
      return;
    }
    if (!loaded()) {
      // Later loads (a merchant coming into view after a step) only matter to a waiting capture.
      if (waiting.length) warm = true;
      stable = final = 0;
      return;
    }
    const now = JSON.stringify(counters());
    if (now !== signature) {
      // Count consecutive frames at the current resolution. Rounding the
      // smaller buffer can change the frustum enough to cull one extra mesh.
      // Switching back to warm-up here would alternate the two views forever.
      signature = now;
      stable = final = 0;
      return;
    }
    if (warm) {
      // Settle asset and shader loads cheaply before drawing the final size.
      if (++stable < STABLE_FRAMES && waiting.length) return;
      if (!rested) {
        // The hull took its first attitude from the sea of the first frame, drawn before or after
        // the coast's depths arrived: two histories, 0.2 mm of heave apart five seconds later
        // (2026-12-16). Take it again, once, from the loaded sea.
        rested = true;
        stable = 0;
        host.resetMotion();
        return;
      }
      answer(false);
      warm = false;
      return;
    }
    if (++final < FINAL_FRAMES || !waiting.length) return;
    held = true;
    answer(true);
  }
  function answer(picture: boolean) {
    const result = state();
    const ready = waiting.filter((w) => picture || !w.picture);
    waiting = waiting.filter((w) => !ready.includes(w));
    for (const w of ready) w.resolve(result);
  }
  function wait(picture: boolean, timeoutMs: number) {
    return new Promise<CaptureState>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Error(
              `capture: not settled after ${timeoutMs} ms ` +
                `(loaded ${host.loaded()}, requests ${busy}, scene loading ${scene.isLoading}, frames ${drawn})`,
            ),
          ),
        timeoutMs,
      );
      stable = final = 0;
      warm = true;
      held = false;
      waiting.push({
        picture,
        resolve(result) {
          clearTimeout(timer);
          resolve(result);
        },
      });
    });
  }
  // A resized canvas is cleared: draw it again.
  const release = () => {
    held = false;
    final = 0;
  };
  window.addEventListener('resize', release);

  const control: CaptureControl = {
    async step(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > 600)
        throw new RangeError(`capture.step(${seconds}): expected 0 to 600 seconds`);
      if (paused) await wait(false, 600_000);
      const steps = Math.round(seconds / FIXED_STEP_SEC);
      for (let i = 0; i < steps; i++) host.frame((clock += FRAME_MS), FIXED_STEP_SEC, false);
      // The camera eases on drawn frames only: put it where the ship now is.
      rig.snap();
      stable = final = 0;
      held = false;
      return state();
    },
    settled(timeoutMs = 600_000) {
      if (!paused) return Promise.reject(new Error('capture.settled() needs paused=1: a running sea never settles'));
      return wait(true, timeoutMs);
    },
    state,
  };
  return {
    tick,
    control,
    dispose() {
      window.removeEventListener('resize', release);
      window.fetch = fetch0;
    },
  };
}
