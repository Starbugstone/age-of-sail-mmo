/**
 * Art inspection scene: every species in every state, side by side under daylight like the lab's,
 * with a camera that can come as close as a few metres. The lab's own camera never gets nearer than
 * a ship's length, which hides most of a model. Used by tools/capture.mjs; not part of the game.
 */
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Scene } from '@babylonjs/core/scene';
import type { FrameContext, QualityPreset } from '@aos/contracts';
import { POSE_STATES, POSE_STRIDE, REST_SURFACE, createPoseBatch, type PoseBatch, type PoseState } from '../pose';
import { SampleBudget } from './budget';
import { WildlifeRenderer } from './renderer';

/** Metres between neighbours on the sheet, and between one species' row and the next. */
const SPACING_M = 3.2;
const ROW_M = 80;

const BIRD_STATES: readonly PoseState[] = ['glide', 'fly', 'fly', 'plunge', 'rest'];
const SWIMMER_STATES: readonly PoseState[] = ['swim', 'surface', 'leap', 'dive', 'rest'];

export interface TurntableView {
  /** Row on the sheet: the species' index in the renderer's catalogue. */
  readonly row: number;
  /** Camera distance from the middle of the row, metres, and its angles (degrees). */
  readonly distanceM: number;
  /** 0 looks from the animals' right side; 90 from ahead. */
  readonly aroundDeg: number;
  /** 0 is level with the animals; 90 looks straight down; negative looks up from below. */
  readonly aboveDeg: number;
  readonly timeSec: number;
  readonly quality?: QualityPreset;
  /** Look at one column instead of the middle of the row. */
  readonly column?: number;
  /** Aim at the waterline instead of flying height. */
  readonly low?: boolean;
}

export function createTurntable(canvas: HTMLCanvasElement) {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: false }, false);
  const scene = new Scene(engine);
  // The lab's clear-day light and haze (sky.ts at about 15 h, 12 km visibility).
  scene.clearColor.set(0.56, 0.7, 0.84, 1);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 1.53 / 12000;
  scene.fogColor.set(0.63, 0.74, 0.81);
  const sky = new HemisphericLight('skylight', Vector3.Up(), scene);
  sky.diffuse.set(0.9, 0.9, 0.91);
  sky.groundColor.set(0.13, 0.21, 0.23);
  sky.intensity = 0.8;
  const sun = new DirectionalLight('sun', new Vector3(-0.55, -0.72, 0.42), scene);
  sun.diffuse.set(1, 0.98, 0.9);
  sun.intensity = 1.52;
  const sea = CreateGround('sea', { width: 400, height: 400 }, scene);
  const water = new StandardMaterial('sea', scene);
  water.diffuseColor = new Color3(0.07, 0.2, 0.3);
  water.specularColor = new Color3(0.2, 0.2, 0.2);
  sea.material = water;
  const camera = new ArcRotateCamera('turntable', 0, 1, 10, Vector3.Zero(), scene);
  camera.fov = 0.8;
  camera.minZ = 0.1;
  camera.maxZ = 4000;
  scene.activeCamera = camera;

  const renderer = new WildlifeRenderer(scene, 'high');
  const batches: PoseBatch[] = renderer.species.map((visual) => createPoseBatch(visual.id, 8));
  const samples = new SampleBudget(64);
  const focus = new Vector3();

  function pose(timeSec: number): void {
    renderer.species.forEach((visual, row) => {
      const states = visual.kind === 'bird' ? BIRD_STATES : SWIMMER_STATES;
      const batch = batches[row]!;
      batch.count = states.length;
      states.forEach((state, column) => {
        const progress = (timeSec * 0.5 + column * 0.13) % 1;
        const bird = visual.kind === 'bird';
        let y = bird ? 2.2 : -0.25,
          pitch = 0,
          roll = 0;
        if (state === 'rest') y = bird ? 0 : -0.12;
        else if (state === 'plunge') {
          y = 2.6 - 1.6 * progress;
          pitch = -0.9;
        } else if (state === 'leap') {
          y = -0.3 + 4.8 * progress * (1 - progress);
          pitch = Math.atan(1.15 * (1 - 2 * progress));
        } else if (state === 'surface') {
          y = -0.58 + 0.5 * Math.sin(Math.PI * progress);
          pitch = 0.22 * Math.cos(Math.PI * progress);
        } else if (state === 'dive') {
          y = -0.3 - 0.6 * progress;
          pitch = -0.5 * (1 - progress);
        } else if (state === 'fly' && column === 2) roll = 0.5;
        batch.restSurface[column] = bird && state === 'rest' ? REST_SURFACE.floating : REST_SURFACE.none;
        batch.data.set(
          [column * SPACING_M, y, row * ROW_M, Math.PI / 2, pitch, roll, progress, POSE_STATES.indexOf(state)],
          column * POSE_STRIDE,
        );
      });
    });
  }

  return {
    scene,
    species: renderer.species.map((s) => s.id),
    /** Renders one frame of the sheet from `view` and returns what the renderer drew. */
    async shot(view: TurntableView) {
      renderer.setQuality(view.quality ?? 'high');
      pose(view.timeSec);
      const column = view.column ?? (BIRD_STATES.length - 1) / 2;
      const swimmer = renderer.species[view.row]?.kind === 'swimmer';
      camera.target.set(column * SPACING_M, swimmer || view.low ? 0.15 : 2.2, view.row * ROW_M);
      // The row runs east and the animals face east, so a camera to the south sees them in profile.
      // ArcRotate: alpha -90° is south of the target; beta is measured from straight up.
      camera.alpha = ((view.aroundDeg - 90) * Math.PI) / 180;
      camera.beta = ((90 - view.aboveDeg) * Math.PI) / 180;
      camera.radius = view.distanceM;
      // Place the camera now: the renderer picks levels of detail from where it stands.
      camera.getViewMatrix(true);
      focus.copyFrom(camera.target);
      const ctx: FrameContext = { dtSec: 1 / 30, timeSec: view.timeSec, camera, focus };
      samples.begin(64);
      renderer.draw(ctx, batches, samples, () => 0);
      // Shaders compile asynchronously and a mesh is skipped until its own is ready.
      scene.render();
      // A shader that fails to compile never becomes ready; its error is on the console.
      await Promise.race([scene.whenReadyAsync(), new Promise((done) => setTimeout(done, 20_000))]);
      scene.render();
      return { ...renderer.stats };
    },
    dispose() {
      renderer.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
