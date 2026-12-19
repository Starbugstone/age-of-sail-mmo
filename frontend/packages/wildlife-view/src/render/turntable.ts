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
import { loadWildlifeAssets, type AssetSource } from './assetLoader';
import { SampleBudget } from './budget';
import { WildlifeRenderer } from './renderer';

/** Metres between neighbours on the sheet, and between one species' row and the next. */
const SPACING_M = 3.2;
const ROW_M = 80;

/** One column of a species' row: a state, and for some states what the animal rests on or how far through it is. */
interface Stance {
  readonly state: PoseState;
  readonly perched?: boolean;
  /** Fixed progress through the state, where the sheet should show its stages side by side. */
  readonly progress?: number;
}
const BIRD: readonly Stance[] = [
  { state: 'glide' },
  { state: 'fly' },
  { state: 'fly' },
  { state: 'plunge' },
  { state: 'rest' },
];
const SWIMMER: readonly Stance[] = [
  { state: 'swim' },
  { state: 'surface' },
  { state: 'leap' },
  { state: 'dive' },
  { state: 'rest' },
];
/** Rows that are not the plain bird or swimmer set. */
const STANCES: Readonly<Record<string, readonly Stance[]>> = {
  'mediterranean-shag': [
    { state: 'glide' },
    { state: 'fly' },
    { state: 'rest', perched: true },
    { state: 'rest', perched: true },
    { state: 'rest' },
  ],
  'grey-heron': [{ state: 'glide' }, { state: 'fly' }, { state: 'walk' }, { state: 'walk' }, { state: 'rest' }],
  goat: [{ state: 'walk' }, { state: 'walk' }, { state: 'graze' }, { state: 'graze' }, { state: 'rest' }],
  'monk-seal': [{ state: 'swim' }, { state: 'surface' }, { state: 'dive' }, { state: 'rest' }, { state: 'rest' }],
  // A surfacing from start to finish: under, rising, the blow, the roll, going down.
  'fin-whale': [
    { state: 'surface', progress: 0.02 },
    { state: 'surface', progress: 0.25 },
    { state: 'surface', progress: 0.45 },
    { state: 'surface', progress: 0.7 },
    { state: 'surface', progress: 0.9 },
  ],
};
const COLUMNS = 5;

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
  /** Scale the distance to the row's spacing, so a whale fills the frame as a gull does. */
  readonly fit?: boolean;
  /** Aim at the height the animal in `column` is posed at, wherever its state puts it. */
  readonly aim?: boolean;
}

/** With `assets`, the Blender-built models load as they do in the lab; without, the sheet is procedural. */
export function createTurntable(canvas: HTMLCanvasElement, assets?: AssetSource) {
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
  const sea = CreateGround('sea', { width: 4000, height: 4000 }, scene);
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
  const loading = assets ? loadWildlifeAssets(renderer, assets) : undefined;
  const batches: PoseBatch[] = renderer.species.map((visual) => createPoseBatch(visual.id, 8));
  const samples = new SampleBudget(64);
  const focus = new Vector3();
  const flat = (): number => 0;
  /** Metres between neighbours in a row: room for the animal's own length or span. */
  const spacing = (row: number): number => {
    const species = renderer.species[row];
    return Math.max(SPACING_M, 1.15 * (species?.cardSizeM ?? 0) * (species?.adultScale ?? 1));
  };

  /** Poses the one row a view looks at: the others would stand in its background. */
  function pose(timeSec: number, shown: number): void {
    renderer.species.forEach((visual, row) => {
      const bird = visual.motion === 'bird';
      const stances = STANCES[visual.id] ?? (bird ? BIRD : SWIMMER);
      const batch = batches[row]!;
      batch.count = row === shown ? stances.length : 0;
      stances.forEach(({ state, perched, progress: fixed }, column) => {
        const progress = fixed ?? (timeSec * 0.5 + column * 0.13) % 1;
        // The sheet's sea and ground are both at height 0. A whale's pose is its waterline.
        let y = bird ? 2.2 : visual.blow ? -0.12 : visual.motion === 'walker' ? 0 : -0.25,
          pitch = 0,
          roll = 0;
        if (state === 'rest') y = bird || visual.footing ? 0 : -0.12;
        else if (state === 'walk' || state === 'graze') y = 0;
        else if (state === 'plunge') {
          y = 2.6 - 1.6 * progress;
          pitch = -0.9;
        } else if (state === 'leap') {
          y = -0.3 + 4.8 * progress * (1 - progress);
          pitch = Math.atan(1.15 * (1 - 2 * progress));
        } else if (state === 'surface' && !visual.blow) {
          y = -0.58 + 0.5 * Math.sin(Math.PI * progress);
          pitch = 0.22 * Math.cos(Math.PI * progress);
        } else if (state === 'dive') {
          y = -0.3 - 0.6 * progress;
          pitch = -0.5 * (1 - progress);
        } else if (state === 'fly' && column === 2) roll = 0.5;
        batch.restSurface[column] =
          bird && state === 'rest' ? (perched ? REST_SURFACE.perched : REST_SURFACE.floating) : REST_SURFACE.none;
        batch.data.set(
          [column * spacing(row), y, row * ROW_M, Math.PI / 2, pitch, roll, progress, POSE_STATES.indexOf(state)],
          column * POSE_STRIDE,
        );
      });
    });
  }

  return {
    scene,
    species: renderer.species.map((s) => s.id),
    /** Waits for the files, and says which species loaded and why any was refused. */
    async loaded() {
      await loading?.done;
      // The sheet draws no frames while it waits: take every step now.
      while (renderer.adoptStep());
      return { ...renderer.assets, adoption: renderer.adoption };
    },
    /** Renders one frame of the sheet from `view` and returns what the renderer drew. */
    async shot(view: TurntableView) {
      renderer.setQuality(view.quality ?? 'high');
      pose(view.timeSec, view.row);
      const column = view.column ?? (COLUMNS - 1) / 2;
      const low = renderer.species[view.row]?.motion !== 'bird' || view.low;
      const posed = batches[view.row]?.data[Math.round(column) * POSE_STRIDE + 1] ?? 0;
      camera.target.set(column * spacing(view.row), view.aim ? posed + 0.25 : low ? 0.15 : 2.2, view.row * ROW_M);
      // The row runs east and the animals face east, so a camera to the south sees them in profile.
      // ArcRotate: alpha -90° is south of the target; beta is measured from straight up.
      camera.alpha = ((view.aroundDeg - 90) * Math.PI) / 180;
      camera.beta = ((90 - view.aboveDeg) * Math.PI) / 180;
      camera.radius = view.distanceM * (view.fit ? spacing(view.row) / SPACING_M : 1);
      // Place the camera now: the renderer picks levels of detail from where it stands.
      camera.getViewMatrix(true);
      focus.copyFrom(camera.target);
      const ctx: FrameContext = { dtSec: 1 / 30, timeSec: view.timeSec, camera, focus };
      samples.begin(64);
      renderer.draw(ctx, batches, samples, flat, flat);
      // Shaders compile asynchronously and a mesh is skipped until its own is ready.
      scene.render();
      // A shader that fails to compile never becomes ready; its error is on the console.
      await Promise.race([scene.whenReadyAsync(), new Promise((done) => setTimeout(done, 20_000))]);
      scene.render();
      return { ...renderer.stats };
    },
    dispose() {
      loading?.cancel();
      renderer.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
