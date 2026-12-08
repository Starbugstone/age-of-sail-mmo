import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { WILDLIFE_BUDGETS, type FrameContext, type QualityPreset } from '@aos/contracts';
import { POSE_STATES, POSE_STRIDE, createPoseBatch, type PoseBatch, type PoseState } from '../pose';
import { POSE_KIND } from './animation';
import { writeSpeciesAsset } from './asset';
import { CLOSE_RANGE_M, SampleBudget } from './budget';
import { createFixtureMotion } from './fixtures';
import { CELL_PX, paintAtlas } from './impostors';
import { WildlifeRenderer } from './renderer';
import { WHALE_BLOWHOLE_Z } from './swimmers';
import { buildCatalogue, type SpeciesVisual } from './visuals';

const PRESETS: QualityPreset[] = ['low', 'medium', 'high'];
const catalogue = buildCatalogue();
const visual = (id: string): SpeciesVisual => catalogue.species.find((s) => s.id === id)!;
/** A file in the contract's form, made from the procedural models: the full mesh stands in for the close one. */
const file = (id: string, everyLevel = false): Uint8Array => {
  const s = visual(id);
  const levels = everyLevel ? [s.lods[0], s.lods[0], s.lods[1]] : [s.lods[0]];
  return writeSpeciesAsset(s.asset, s.params.shape, levels, [0, 0, WHALE_BLOWHOLE_Z]);
};
/** A small atlas of one flat colour: UVs are fractions, so its size does not matter here. */
const ATLAS_PX = 64;
const paint = (r: number, g: number, b: number): Uint8Array => {
  const pixels = new Uint8Array(ATLAS_PX * ATLAS_PX * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([r, g, b, 255], i);
  return pixels;
};

let engine: NullEngine | undefined;
afterEach(() => {
  engine?.dispose();
  engine = undefined;
});

const EYE = new Vector3(0, 10, 0);
function stage(quality: QualityPreset) {
  engine = new NullEngine({
    renderWidth: 1600,
    renderHeight: 900,
    textureSize: 512,
    deterministicLockstep: false,
    lockstepMaxSteps: 1,
  });
  const scene = new Scene(engine);
  const camera = new FreeCamera('camera', EYE.clone(), scene);
  camera.setTarget(new Vector3(0, 10, 100));
  camera.computeWorldMatrix();
  const before = resources(scene);
  const renderer = new WildlifeRenderer(scene, quality);
  const samples = new SampleBudget(WILDLIFE_BUDGETS[quality].waveSamples);
  const frame = (timeSec: number, reducedMotion = false): FrameContext => ({
    dtSec: 1 / 60,
    timeSec,
    camera,
    focus: new Vector3(0, 0, 0),
    reducedMotion,
  });
  const draw = (batches: readonly PoseBatch[], timeSec = 0, reducedMotion = false): void => {
    samples.begin(WILDLIFE_BUDGETS[quality].waveSamples);
    renderer.draw(
      frame(timeSec, reducedMotion),
      batches,
      samples,
      () => 0,
      () => -60,
    );
  };
  return { scene, renderer, draw, frame, before };
}

const resources = (scene: Scene) => [
  scene.meshes.length,
  scene.materials.length,
  scene.textures.length,
  scene.geometries.length,
];
const count = (scene: Scene, name: string): number =>
  (scene.getMeshByName(name) as Mesh | null)?.thinInstanceCount ?? -1;
const drawing = (scene: Scene): number =>
  scene.meshes.filter((m) => m.name.startsWith('wildlife') && m.isEnabled()).length;

/** One animal per distance, dead ahead of the camera at its height. */
function ahead(id: string, state: PoseState, distances: readonly number[]): PoseBatch {
  const batch = createPoseBatch(id, distances.length);
  distances.forEach((distance, i) =>
    batch.data.set([0, EYE.y, distance, 0, 0, 0, 0, POSE_STATES.indexOf(state)], i * POSE_STRIDE),
  );
  batch.count = distances.length;
  return batch;
}

describe('wildlife assets in the renderer', () => {
  const GULL = 'yellow-legged-gull';
  const DISTANCES = [20, 50, 100, 400, 700];

  it('draws the procedural meshes until a file arrives, then the close model inside the near band', () => {
    for (const quality of PRESETS) {
      const { scene, renderer, draw } = stage(quality);
      const gulls = [ahead(GULL, 'fly', DISTANCES)];
      draw(gulls);
      expect(renderer.stats.close).toBe(0);
      expect(scene.getMeshByName(`wildlife ${GULL} lod0c`)).toBeNull();
      const procedural = [count(scene, `wildlife ${GULL} 0`), count(scene, `wildlife ${GULL} 1`)];

      renderer.adoptAtlas(paint(128, 128, 128), ATLAS_PX, ATLAS_PX);
      expect(renderer.adoptAsset(GULL, file(GULL))).toBeUndefined();
      expect(renderer.assets).toEqual({ loaded: [GULL], failed: [] });
      draw(gulls);
      const near = DISTANCES.filter((d) => d <= CLOSE_RANGE_M[quality].bird).length;
      expect(near, quality).toBe(quality === 'low' ? 0 : 2);
      expect(renderer.stats.close, quality).toBe(near);
      expect(count(scene, `wildlife ${GULL} lod0c`), quality).toBe(near);
      // The close model takes its animals from the full mesh; the levels beyond are as they were.
      expect(count(scene, `wildlife ${GULL} 0`), quality).toBe(procedural[0]! - near);
      expect(count(scene, `wildlife ${GULL} 1`), quality).toBe(procedural[1]);
      expect(renderer.stats.animals, quality).toBe(DISTANCES.length);
      expect(renderer.stats.drawCalls, quality).toBe(drawing(scene));
      expect(renderer.stats.drawCalls, quality).toBeLessThanOrEqual(WILDLIFE_BUDGETS[quality].drawCalls);
      renderer.dispose();
      engine?.dispose();
    }
  });

  it('paints a loaded model from the atlas under its UVs, not from vertex colours', () => {
    const { scene, renderer } = stage('high');
    renderer.adoptAtlas(paint(90, 100, 110), ATLAS_PX, ATLAS_PX);
    renderer.adoptAsset(GULL, file(GULL));
    const mesh = scene.getMeshByName(`wildlife ${GULL} lod0c`) as Mesh;
    expect(mesh.isVerticesDataPresent('uv')).toBe(true);
    expect(mesh.isVerticesDataPresent('color')).toBe(false);
    expect(mesh.getTotalIndices() / 3).toBe(visual(GULL).lods[0].triangles);
    const material = mesh.material as StandardMaterial;
    expect(material.diffuseTexture?.name).toBe('wildlife painted atlas');
    expect((scene.getMeshByName(`wildlife ${GULL} 0`) as Mesh).isVerticesDataPresent('color')).toBe(true);
    renderer.dispose();
  });

  it('lets a file’s full and simplified levels take the procedural meshes’ places', () => {
    const { scene, renderer, draw } = stage('high');
    renderer.adoptAtlas(paint(128, 128, 128), ATLAS_PX, ATLAS_PX);
    const meshes = scene.meshes.length;
    expect(renderer.adoptAsset(GULL, file(GULL, true))).toBeUndefined();
    // One mesh more: the close level. The other two replaced what was there.
    expect(scene.meshes.length).toBe(meshes + 1);
    expect(scene.getMeshByName(`wildlife ${GULL} 0`)).toBeNull();
    expect(scene.getMeshByName(`wildlife ${GULL} 1`)).toBeNull();
    draw([ahead(GULL, 'fly', DISTANCES)]);
    expect(count(scene, `wildlife ${GULL} lod0c`)).toBe(2);
    expect(count(scene, `wildlife ${GULL} lod0`)).toBe(1);
    expect(count(scene, `wildlife ${GULL} lod1`)).toBe(1);
    expect(count(scene, 'wildlife impostors')).toBe(1);
    expect(renderer.stats.drawCalls).toBe(4);
    renderer.dispose();
  });

  it('keeps the procedural meshes when a file breaks the contract, and says why', () => {
    const { scene, renderer, draw } = stage('high');
    const gull = visual(GULL);
    // Before the atlas there is nothing to paint a model with.
    expect(renderer.adoptAsset(GULL, file(GULL))).toBe(`${GULL}: the painted atlas has not loaded`);
    renderer.adoptAtlas(paint(128, 128, 128), ATLAS_PX, ATLAS_PX);
    const held = resources(scene);
    const long = writeSpeciesAsset({ ...gull.asset, lengthM: 0.58 }, gull.params.shape, [visual('grey-heron').lods[0]]);
    expect(renderer.adoptAsset(GULL, long)).toContain('lod0c: wingspan is');
    expect(renderer.adoptAsset(GULL, new Uint8Array(100))).toBe(`${GULL}: not a glb file`);
    expect(renderer.adoptAsset('sea-serpent', file(GULL))).toBe('sea-serpent: no such species');
    expect(resources(scene)).toEqual(held);
    expect(renderer.assets.loaded).toEqual([]);
    expect(renderer.assets.failed).toHaveLength(4);
    draw([ahead(GULL, 'fly', DISTANCES)]);
    expect(renderer.stats.close).toBe(0);
    expect(count(scene, `wildlife ${GULL} 0`)).toBe(3);
    // A good file still loads afterwards, once.
    expect(renderer.adoptAsset(GULL, file(GULL))).toBeUndefined();
    expect(renderer.adoptAsset(GULL, file(GULL))).toBe(`${GULL}: already loaded`);
    renderer.dispose();
  });

  it('still slows and lowers the beat of a close model under reduced motion', () => {
    const { scene, renderer, draw } = stage('high');
    renderer.adoptAtlas(paint(128, 128, 128), ATLAS_PX, ATLAS_PX);
    renderer.adoptAsset(GULL, file(GULL));
    const gulls = [ahead(GULL, 'fly', [20])];
    const pose = (): number[] => {
      const mesh = scene.getMeshByName(`wildlife ${GULL} lod0c`) as Mesh;
      const kind = mesh._userThinInstanceBuffersStorage.data[POSE_KIND]!;
      return [...kind.subarray(0, 4)];
    };
    draw(gulls, 0.1);
    const full = pose();
    draw(gulls, 0.1, true);
    const reduced = pose();
    expect(full[1]).toBe(1);
    expect(reduced[1]).toBeCloseTo(0.6, 6);
    // Half the wing-beat rate: the cycle has advanced half as far from the animal's own offset.
    draw(gulls, 0);
    const start = pose()[0]!;
    const advance = (value: number): number => (value - start + 1) % 1;
    expect(advance(reduced[0]!)).toBeCloseTo(advance(full[0]!) / 2, 5);
    renderer.dispose();
  });

  for (const quality of PRESETS) {
    it(`holds the ${quality} caps with a file loaded for every species`, () => {
      const { scene, renderer, frame } = stage(quality);
      renderer.adoptAtlas(paint(128, 128, 128), ATLAS_PX, ATLAS_PX);
      for (const s of catalogue.species) expect(renderer.adoptAsset(s.id, file(s.id)), s.id).toBeUndefined();
      const island = (x: number, z: number): number => Math.max(-60, 75 - 0.25 * Math.hypot(x - 720, z));
      const motion = createFixtureMotion({
        world: { bounds: { minX: -1e4, minZ: -1e4, maxX: 1e4, maxZ: 1e4 }, elevationAt: island },
        sampler: { sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) },
        quality,
        ship: () => ({ pos: { x: 0, z: 0 }, headingRad: 0.7, speedMs: 2.5 }),
      });
      const budget = WILDLIFE_BUDGETS[quality];
      const samples = new SampleBudget(budget.waveSamples);
      const held = resources(scene);
      let close = 0;
      for (let t = 0; t < 40; t += 0.37) {
        const ctx = frame(t);
        motion.update(ctx);
        samples.begin(budget.waveSamples, motion.samplesUsed);
        renderer.draw(ctx, motion.batches, samples, () => 0, island);
        expect(renderer.stats.animals).toBeLessThanOrEqual(budget.animals);
        expect(renderer.stats.drawCalls).toBeLessThanOrEqual(budget.drawCalls);
        expect(drawing(scene)).toBe(renderer.stats.drawCalls);
        close = Math.max(close, renderer.stats.close);
      }
      // Low has no near band; the others show close models around the ship.
      if (quality === 'low') expect(close).toBe(0);
      else expect(close).toBeGreaterThan(0);
      // Frames make nothing new: the scene holds what it held once the files were in.
      expect(resources(scene)).toEqual(held);
      renderer.dispose();
    });
  }

  it('adopts what has arrived one step a frame: the atlas, a read and a build for each species, then the cards once', () => {
    const { scene, renderer, draw } = stage('high');
    const SHAG = 'mediterranean-shag',
      DOLPHIN = 'bottlenose-dolphin',
      HERON = 'grey-heron';
    const gulls = [ahead(GULL, 'fly', DISTANCES)];
    draw(gulls);
    expect(renderer.adoption).toEqual({
      steps: 0,
      worstMs: 0,
      totalMs: 0,
      worstStep: '',
      readWorstMs: 0,
      readTotalMs: 0,
    });
    // Everything arrives between two frames, as it does from a warm cache. Arriving costs nothing:
    // no file is read until a frame takes it.
    renderer.queueAtlas(paint(128, 128, 128), ATLAS_PX, ATLAS_PX);
    for (const id of [GULL, SHAG, DOLPHIN]) renderer.queueAsset(id, file(id));
    renderer.queueAsset(HERON, new Uint8Array(64));
    // A file for no species, and a second file for one that is waiting, are turned away at the door.
    renderer.queueAsset('sea-serpent', file(GULL));
    renderer.queueAsset(GULL, file(GULL));
    expect(renderer.assets.failed).toEqual(['sea-serpent: no such species', `${GULL}: already loaded`]);
    expect(renderer.adoption.steps).toBe(0);
    expect(renderer.settled).toBe(false);
    const cards = scene.getTextureByName('wildlife impostor atlas') as RawTexture;
    const update = cards.update.bind(cards);
    let repaints = 0;
    cards.update = (data) => {
      repaints++;
      update(data);
    };
    const loadedAfter: number[] = [];
    for (let frame = 0; frame < 12; frame++) {
      draw(gulls, frame / 60);
      loadedAfter.push(renderer.assets.loaded.length);
      // Every frame on the way is a whole frame: all five gulls, within the cap.
      expect(renderer.stats.animals).toBe(DISTANCES.length);
      expect(renderer.stats.drawCalls).toBe(drawing(scene));
    }
    // Frame 0 takes the atlas. Each species then takes two frames, one to read its file and one to
    // make its meshes. Frame 7 reads the heron's broken file and refuses it; frame 8 sends the cards.
    expect(loadedAfter).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 3, 3, 3, 3]);
    expect(renderer.assets.loaded).toEqual([GULL, SHAG, DOLPHIN]);
    expect(renderer.assets.failed).toHaveLength(3);
    expect(renderer.assets.failed[2]).toMatch(new RegExp(`^${HERON}: `));
    expect(renderer.adoption.steps).toBe(9);
    expect(renderer.adoption.readWorstMs).toBeGreaterThan(0);
    expect(renderer.adoption.totalMs).toBeGreaterThanOrEqual(renderer.adoption.readTotalMs);
    expect(renderer.settled).toBe(true);
    expect(repaints).toBe(1);
    expect(renderer.adoption.worstMs).toBeGreaterThan(0);
    expect(renderer.adoption.worstStep).toMatch(
      new RegExp(`^(atlas|cards|(read )?(${[GULL, SHAG, DOLPHIN, HERON].join('|')}))$`),
    );
    expect(renderer.adoption.totalMs).toBeGreaterThanOrEqual(renderer.adoption.worstMs);
    // A refused file gives its species back: a good file for the heron is taken afterwards.
    renderer.queueAsset(HERON, file(HERON));
    for (let frame = 12; frame < 16; frame++) draw(gulls, frame / 60);
    expect(renderer.assets.loaded).toEqual([GULL, SHAG, DOLPHIN, HERON]);
    expect(renderer.adoption.steps).toBe(12);
    expect(repaints).toBe(2);
    // Nothing is left to do: later frames take no step.
    expect(renderer.adoptStep()).toBe(false);
    // The close model was in use from the frame after its own step.
    expect(count(scene, `wildlife ${GULL} lod0c`)).toBe(2);
    renderer.dispose();
  });

  it('drops what is still waiting when it is disposed', () => {
    const { scene, renderer, before } = stage('high');
    renderer.queueAtlas(paint(128, 128, 128), ATLAS_PX, ATLAS_PX);
    renderer.queueAsset(GULL, file(GULL));
    renderer.dispose();
    expect(renderer.adoptStep()).toBe(false);
    renderer.queueAsset(GULL, file(GULL));
    expect(renderer.adoptStep()).toBe(false);
    expect(resources(scene)).toEqual(before);
  });

  it('leaves nothing behind when it is disposed with files loaded', () => {
    const { scene, renderer, before } = stage('high');
    renderer.adoptAtlas(paint(128, 128, 128), ATLAS_PX, ATLAS_PX);
    for (const s of catalogue.species) renderer.adoptAsset(s.id, file(s.id, true));
    renderer.dispose();
    expect(resources(scene)).toEqual(before);
    // A file that arrives after that is dropped.
    expect(renderer.adoptAsset(GULL, file(GULL))).toBeUndefined();
    renderer.adoptAtlas(paint(1, 2, 3), ATLAS_PX, ATLAS_PX);
    expect(resources(scene)).toEqual(before);
  });

  it('paints a loaded species’ impostor card with the model’s own paint', () => {
    // What the renderer does on adoption, step by step: read, tint from the atlas, paint the cell.
    const { renderer, scene } = stage('high');
    renderer.adoptAtlas(paint(10, 200, 30), ATLAS_PX, ATLAS_PX);
    renderer.adoptAsset(GULL, file(GULL));
    const mesh = scene.getMeshByName(`wildlife ${GULL} lod0c`) as Mesh;
    expect(mesh).not.toBeNull();
    const gull = visual(GULL);
    const model = { ...gull.lods[0], colors: new Float32Array(gull.lods[0].colors.length) };
    for (let i = 0; i < model.colors.length; i += 4) model.colors.set([10 / 255, 200 / 255, 30 / 255, 1], i);
    const pixels = paintAtlas([{ model, view: 'top', sizeM: gull.cardSizeM }]);
    const middle = ((CELL_PX / 2) * 8 * CELL_PX + CELL_PX / 2) * 4;
    expect([...pixels.subarray(middle, middle + 4)]).toEqual([10, 200, 30, 255]);
    renderer.dispose();
  });
});
