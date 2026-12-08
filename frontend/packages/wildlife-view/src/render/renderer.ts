/**
 * Draws pose batches: one thin-instance batch per species and level of detail, one shared impostor
 * batch and one spray pool. Every buffer is allocated at construction for the largest preset, so a
 * frame only writes numbers and a quality change only swaps the budget.
 */
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext, QualityPreset } from '@aos/contracts';
import { POSE_STATES, POSE_STRIDE, type PoseBatch, type PoseState } from '../pose';
import { ANIM_KIND, POSE_KIND, REST_KIND, WildlifeMotionPlugin } from './animation';
import {
  DrawPlan,
  LEVEL_IMPOSTOR,
  MAX_ANIMALS,
  WILDLIFE_BUDGETS,
  levelFor,
  type SampleBudget,
  type WildlifeBudget,
} from './budget';
import { ATLAS_COLUMNS, ATLAS_ROWS, CELL_PX, cardGeometry, paintAtlas } from './impostors';
import type { ModelData } from './model';
import { BURST_BLOW, BURST_SPLASH, SprayPool } from './spray';
import { writePoseMatrix } from './transform';
import { buildCatalogue, type SpeciesVisual } from './visuals';

const state = (name: PoseState): number => POSE_STATES.indexOf(name);
const SWIM = state('swim'),
  SURFACE = state('surface'),
  LEAP = state('leap'),
  DIVE = state('dive'),
  FLY = state('fly'),
  GLIDE = state('glide'),
  PLUNGE = state('plunge');

/** More candidates than any preset draws, so the cap chooses among them rather than by arrival. */
const CANDIDATES = 1024;
/** Swimmers farther than this from the camera raise no spray. */
const SPRAY_RANGE_M = 450;
/** Reduced motion keeps flocks out of the viewer's face (docs/wildlife.md §9.3). */
const REDUCED_BIRD_CLEARANCE_M = 15;
const HALF_PI = Math.PI / 2;

/** Individual size, 0.94–1.06, from the slot alone: stable across frames and presets. */
const SIZE = Float32Array.from(
  { length: 64 },
  (_, i) => 0.94 + 0.12 * ((Math.imul(i + 7, 0x9e3779b1) >>> 0) / 2 ** 32),
);

class Batch {
  readonly matrices: Float32Array;
  readonly poses: Float32Array;
  count = 0;

  constructor(
    readonly mesh: Mesh,
    capacity: number,
  ) {
    this.matrices = new Float32Array(capacity * 16);
    this.poses = new Float32Array(capacity * 4);
    mesh.doNotSyncBoundingInfo = true;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isPickable = false;
    mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    mesh.thinInstanceSetBuffer(POSE_KIND, this.poses, 4, false);
    mesh.thinInstanceCount = 0;
    mesh.setEnabled(false);
  }

  add(
    x: number,
    y: number,
    z: number,
    heading: number,
    pitch: number,
    roll: number,
    scale: number,
    p0: number,
    p1: number,
    p2: number,
  ): void {
    const i = this.count++;
    writePoseMatrix(this.matrices, i * 16, x, y, z, heading, pitch, roll, scale);
    const q = i * 4;
    this.poses[q] = p0;
    this.poses[q + 1] = p1;
    this.poses[q + 2] = p2;
  }

  /** Returns 1 when the batch draws this frame. */
  apply(): number {
    this.mesh.thinInstanceCount = this.count;
    this.mesh.setEnabled(this.count > 0);
    if (this.count === 0) return 0;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated(POSE_KIND);
    return 1;
  }
}

function modelMesh(scene: Scene, name: string, model: ModelData, withRest: boolean): Mesh {
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = model.positions;
  data.normals = model.normals;
  data.colors = model.colors;
  data.indices = model.indices;
  data.applyToMesh(mesh);
  mesh.setVerticesData(ANIM_KIND, model.anim, false, 4);
  if (withRest) mesh.setVerticesData(REST_KIND, model.rest, false, 3);
  return mesh;
}

export interface RenderStats {
  /** Animals drawn this frame, meshes and impostors together. */
  animals: number;
  drawCalls: number;
  impostors: number;
  bursts: number;
  /** Animals posed for a species this renderer has no model for. */
  unknown: number;
  /** Animals in range that the animal cap left out. */
  culled: number;
}

export class WildlifeRenderer {
  readonly stats: RenderStats = { animals: 0, drawCalls: 0, impostors: 0, bursts: 0, unknown: 0, culled: 0 };
  readonly species: readonly SpeciesVisual[];
  private budget: WildlifeBudget;
  private readonly plan: DrawPlan;
  /** Species × level, then the impostor batch last. */
  private readonly batches: Batch[] = [];
  private readonly impostors: Batch;
  private readonly impostorPlugin: WildlifeMotionPlugin;
  private readonly spray: SprayPool;
  private readonly materials: StandardMaterial[] = [];
  private readonly atlas: RawTexture;
  private readonly index = new Map<string, number>();
  private lastSurface = 0;

  constructor(
    private readonly scene: Scene,
    quality: QualityPreset,
  ) {
    this.budget = WILDLIFE_BUDGETS[quality];
    const catalogue = buildCatalogue();
    this.species = catalogue.species;
    this.plan = new DrawPlan(CANDIDATES, this.species.length);
    this.species.forEach((visual, s) => {
      this.index.set(visual.id, s);
      const material = new StandardMaterial(`wildlife ${visual.id}`, scene);
      material.specularColor = new Color3(visual.sheen, visual.sheen, visual.sheen * 1.05);
      material.specularPower = 56;
      new WildlifeMotionPlugin(material, visual.kind, visual.params);
      this.materials.push(material);
      visual.lods.forEach((model, level) => {
        const mesh = modelMesh(scene, `wildlife ${visual.id} ${level}`, model, visual.kind === 'bird');
        mesh.material = material;
        this.batches.push(new Batch(mesh, MAX_ANIMALS));
      });
    });

    this.atlas = RawTexture.CreateRGBATexture(
      paintAtlas(catalogue.cells),
      ATLAS_COLUMNS * CELL_PX,
      ATLAS_ROWS * CELL_PX,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    this.atlas.name = 'wildlife impostor atlas';
    this.atlas.wrapU = this.atlas.wrapV = Texture.CLAMP_ADDRESSMODE;
    const cardMaterial = new StandardMaterial('wildlife impostors', scene);
    cardMaterial.specularColor = Color3.Black();
    cardMaterial.backFaceCulling = false;
    this.impostorPlugin = new WildlifeMotionPlugin(
      cardMaterial,
      'impostor',
      { shape: [0, 0, 0, 0], motion: [0, 0, 0, 0] },
      this.atlas,
    );
    this.impostorPlugin.atlasColumns = ATLAS_COLUMNS;
    this.impostorPlugin.atlasRows = ATLAS_ROWS;
    this.materials.push(cardMaterial);
    const card = cardGeometry();
    const cardMesh = new Mesh('wildlife impostors', scene);
    const cardData = new VertexData();
    cardData.positions = card.positions;
    cardData.normals = card.normals;
    cardData.indices = card.indices;
    cardData.applyToMesh(cardMesh);
    cardMesh.setVerticesData(ANIM_KIND, card.anim, false, 4);
    cardMesh.material = cardMaterial;
    this.impostors = new Batch(cardMesh, MAX_ANIMALS);
    this.spray = new SprayPool(scene);
  }

  setQuality(quality: QualityPreset): void {
    this.budget = WILDLIFE_BUDGETS[quality];
  }

  /**
   * `surfaceAt` is the wave sampler at the frame's time; every call is paid for from `samples`.
   */
  draw(
    ctx: FrameContext,
    sources: readonly PoseBatch[],
    samples: SampleBudget,
    surfaceAt: (x: number, z: number) => number,
  ): void {
    const { plan, budget, species, stats } = this;
    const eye = ctx.camera.globalPosition;
    const reduced = !!ctx.reducedMotion;
    plan.reset();
    stats.unknown = 0;
    let sprayWanted = false;
    for (let s = 0; s < sources.length; s++) {
      const source = sources[s]!;
      const v = this.index.get(source.speciesId);
      const count = Math.min(source.count, source.capacity);
      if (v === undefined) {
        stats.unknown += count;
        continue;
      }
      const visual = species[v]!;
      const data = source.data;
      for (let i = 0; i < count; i++) {
        const k = i * POSE_STRIDE;
        const distance = Math.hypot(data[k]! - eye.x, data[k + 1]! - eye.y, data[k + 2]! - eye.z);
        const pose = data[k + 7]!;
        if (reduced && visual.kind === 'bird') {
          if (distance < REDUCED_BIRD_CLEARANCE_M) continue;
          // Halve the flock on the wing; birds at rest are still and stay.
          if ((i & 1) === 1 && (pose === FLY || pose === GLIDE)) continue;
        }
        const level = levelFor(budget, visual.kind, distance);
        if (level < 0) continue;
        plan.add(v, s, i, distance, visual.priority, level);
        if (
          visual.kind === 'swimmer' &&
          distance < SPRAY_RANGE_M &&
          (pose === SURFACE || pose === LEAP || pose === DIVE)
        )
          sprayWanted = true;
      }
    }
    plan.resolve(budget, sprayWanted);

    for (let b = 0; b < this.batches.length; b++) this.batches[b]!.count = 0;
    this.impostors.count = 0;
    this.spray.begin();
    const burstScale = reduced ? 0.5 : 1;
    for (let n = 0; n < plan.kept; n++) {
      const c = plan.order[n]!;
      const v = plan.species[c]!;
      const visual = species[v]!;
      const slot = plan.slot[c]!;
      const data = sources[plan.source[c]!]!.data;
      const k = slot * POSE_STRIDE;
      const x = data[k]!,
        z = data[k + 2]!,
        heading = data[k + 3]!,
        pitch = data[k + 4]!,
        roll = data[k + 5]!,
        phase = data[k + 6]!,
        pose = data[k + 7]!;
      let y = data[k + 1]!;
      const size = SIZE[(slot + plan.source[c]! * 17) & 63]!;
      const level = plan.level[c]!;
      // Animation inputs: cycle, amount, and fold (birds) or arch (swimmers).
      let amount = 0,
        blend = 0;
      if (visual.kind === 'bird') {
        if (pose === FLY) amount = reduced ? 0.6 : 1;
        else if (pose === GLIDE) amount = 0.08;
        else if (pose === PLUNGE) blend = 0.45 + 0.35 * phase;
        else {
          blend = 1;
          y += visual.restLiftM * size;
        }
      } else {
        if (pose === SWIM) amount = 1;
        else if (pose === SURFACE) {
          amount = 0.5;
          blend = Math.sin(Math.PI * phase);
        } else if (pose === LEAP) {
          amount = 0.7;
          blend = 0.55 * Math.sin(Math.PI * phase);
        } else if (pose === DIVE) {
          amount = 0.8;
          blend = 0.7 * (1 - phase);
        } else amount = 0.15;
      }

      if (level === LEVEL_IMPOSTOR) {
        const card = visual.cardSizeM * size;
        if (visual.kind === 'bird' && blend < 1) {
          const beat = visual.params.motion;
          const bend = amount * (beat[3] + beat[0] * Math.sin(2 * Math.PI * phase)) + 0.06;
          this.impostors.add(x, y, z, heading, pitch, roll, card, bend, visual.cell, 0);
        } else {
          // A side view stands in the vertical plane through the heading.
          const cell = visual.kind === 'bird' ? visual.restCell : visual.cell;
          this.impostors.add(x, y, z, heading, pitch, -HALF_PI, card, 0, cell, 0);
        }
      } else {
        this.batches[v * 2 + level]!.add(x, y, z, heading, pitch, roll, size, phase, amount, blend);
      }

      if (visual.kind !== 'swimmer' || !plan.sprayAllowed || plan.distance[c]! > SPRAY_RANGE_M) continue;
      if (pose !== SURFACE && pose !== LEAP && pose !== DIVE) continue;
      const fx = Math.sin(heading),
        fz = Math.cos(heading);
      const length = visual.cardSizeM * size;
      const seed = slot + plan.source[c]! * 31;
      if (pose === SURFACE) {
        // The breath as the blowhole clears, just behind the melon.
        if (phase > 0.28 && phase < 0.78) {
          const bx = x + fx * 0.3 * length,
            bz = z + fz * 0.3 * length;
          const top = this.surface(samples, surfaceAt, bx, bz, y + 0.2);
          this.spray.add(bx, top + 0.1, bz, (phase - 0.28) / 0.5, 0.5 * burstScale, 0.8 * burstScale, BURST_BLOW, seed);
        }
      } else if (pose === LEAP) {
        // Water thrown where the body left the sea, then where it goes back in. The leap covers
        // about a length and a half, so both places hold still while the animal passes over them.
        const reach = 1.5 * length;
        if (phase < 0.42) {
          const bx = x - fx * phase * reach,
            bz = z - fz * phase * reach;
          const top = this.surface(samples, surfaceAt, bx, bz, this.lastSurface);
          this.spray.add(bx, top, bz, phase / 0.42, 0.9 * burstScale, 1.1 * burstScale, BURST_SPLASH, seed);
        }
        if (phase > 0.8) {
          const bx = x + fx * (1 - phase) * reach,
            bz = z + fz * (1 - phase) * reach;
          const top = this.surface(samples, surfaceAt, bx, bz, this.lastSurface);
          this.spray.add(bx, top, bz, (phase - 0.8) / 0.6, 1.3 * burstScale, 1.5 * burstScale, BURST_SPLASH, seed + 5);
        }
      } else if (phase < 0.5) {
        const bx = x - fx * phase * length,
          bz = z - fz * phase * length;
        const top = this.surface(samples, surfaceAt, bx, bz, y + 0.3);
        this.spray.add(
          bx,
          top,
          bz,
          1 / 3 + (phase / 0.5) * (2 / 3),
          1.3 * burstScale,
          1.5 * burstScale,
          BURST_SPLASH,
          seed + 5,
        );
      }
    }

    let draws = 0;
    for (let b = 0; b < this.batches.length; b++) draws += this.batches[b]!.apply();
    if (this.impostors.count > 0) {
      const engine = this.scene.getEngine();
      const pixelAngle = (2 * Math.tan(ctx.camera.fov / 2)) / Math.max(1, engine.getRenderHeight());
      this.impostorPlugin.setView(eye.x, eye.y, eye.z, pixelAngle);
    }
    draws += this.impostors.apply();
    if (this.spray.apply(this.scene, eye, this.light(), plan.sprayAllowed)) draws++;
    stats.animals = plan.kept;
    stats.impostors = this.impostors.count;
    stats.bursts = plan.sprayAllowed ? this.spray.count : 0;
    stats.culled = plan.count - plan.kept + plan.overflow;
    stats.drawCalls = draws;
  }

  private surface(
    samples: SampleBudget,
    surfaceAt: (x: number, z: number) => number,
    x: number,
    z: number,
    fallback: number,
  ): number {
    if (!samples.take()) return fallback;
    this.lastSurface = surfaceAt(x, z);
    return this.lastSurface;
  }

  /** Spray brightness from the scene's sky light, like the bow spray's day and dark levels. */
  private light(): number {
    const lights = this.scene.lights;
    for (let i = 0; i < lights.length; i++) {
      const light = lights[i]!;
      if (light.getClassName() === 'HemisphericLight') return Math.min(1, Math.max(0.3, 0.2 + light.intensity));
    }
    return 1;
  }

  dispose(): void {
    for (const batch of this.batches) batch.mesh.dispose();
    this.impostors.mesh.dispose();
    this.spray.dispose();
    for (const material of this.materials) material.dispose();
    this.atlas.dispose();
  }
}
