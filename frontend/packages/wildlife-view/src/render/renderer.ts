/**
 * Draws pose batches: one thin-instance batch per species and level of detail, one shared impostor
 * batch and one spray pool. Every buffer is allocated at construction for the largest preset, so a
 * frame only writes numbers and a quality change only swaps the budget.
 *
 * A species starts with its procedural meshes. When its Blender-built file arrives (`adoptAsset`,
 * docs/wildlife.md §9.7) the file's levels take their places and the species gains a close level.
 * That allocates once, when the file loads, never in a frame.
 */
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import {
  MAX_WILDLIFE_ANIMALS,
  WILDLIFE_BUDGETS,
  type WildlifeBudget,
  type FrameContext,
  type QualityPreset,
} from '@aos/contracts';
import { POSE_STATES, POSE_STRIDE, REST_SURFACE, type PoseBatch, type PoseState } from '../pose';
import {
  ANIM_KIND,
  PERCH_KIND,
  PERCH_NORMAL_KIND,
  POSE_KIND,
  REST_KIND,
  REST_NORMAL_KIND,
  WildlifeMotionPlugin,
  packGround,
} from './animation';
import { ASSET_LEVELS, readSpeciesAsset, tintFromAtlas } from './asset';
import {
  CLOSE_RANGE_M,
  DrawPlan,
  LEVEL_CLOSE,
  LEVEL_IMPOSTOR,
  MESH_LEVELS,
  levelFor,
  type SampleBudget,
} from './budget';
import { ATLAS_COLUMNS, ATLAS_ROWS, CELL_PX, cardGeometry, paintAtlas, type AtlasCell } from './impostors';
import type { ModelData } from './model';
import { BURST_BLOW, BURST_SPLASH, BURST_SPOUT, SprayPool } from './spray';
import { writePoseMatrix } from './transform';
import { PAINT_GAIN, buildCatalogue, type Blow, type SpeciesVisual } from './visuals';

const state = (name: PoseState): number => POSE_STATES.indexOf(name);
const SWIM = state('swim'),
  SURFACE = state('surface'),
  LEAP = state('leap'),
  DIVE = state('dive'),
  FLY = state('fly'),
  GLIDE = state('glide'),
  PLUNGE = state('plunge'),
  REST = state('rest'),
  WALK = state('walk'),
  GRAZE = state('graze');

/** More candidates than any preset draws, so the cap chooses among them rather than by arrival. */
const CANDIDATES = 1024;
/** Swimmers farther than this from the camera raise no spray. */
const SPRAY_RANGE_M = 450;
const HALF_PI = Math.PI / 2;
/** Whales too far to draw whose blow still shows: x, y, z, heading, slot offset each. */
const FAR_BLOWS = 8;
/** Beyond this an animal's contact shadow is too small to see, and none is drawn. */
const SHADOW_RANGE_M = 260;
/** Ground this near the sea's level is awash: nothing casts a shadow on it. */
const SHADOW_DRY_M = 0.15;
const SHADOW_DARKNESS = 0.42;
const fract = (x: number): number => x - Math.floor(x);

/** Each animal's place in its wing or tail cycle, from the slot alone, so a flock is never in step. */
const OFFSET = Float32Array.from({ length: 64 }, (_, i) => (Math.imul(i + 3, 0x85ebca6b) >>> 0) / 2 ** 32);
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
    p3: number,
  ): void {
    const i = this.count++;
    writePoseMatrix(this.matrices, i * 16, x, y, z, heading, pitch, roll, scale);
    const q = i * 4;
    this.poses[q] = p0;
    this.poses[q + 1] = p1;
    this.poses[q + 2] = p2;
    this.poses[q + 3] = p3;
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

function modelMesh(scene: Scene, name: string, model: ModelData, withPerch: boolean): Mesh {
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = model.positions;
  data.normals = model.normals;
  // A model from a file is painted by the atlas under its UVs; a procedural one by its vertex colours.
  if (model.uvs) data.uvs = model.uvs;
  else data.colors = model.colors;
  data.indices = model.indices;
  data.applyToMesh(mesh);
  mesh.setVerticesData(ANIM_KIND, model.anim, false, 4);
  mesh.setVerticesData(REST_KIND, model.rest, false, 3);
  mesh.setVerticesData(REST_NORMAL_KIND, model.restNormals, false, 3);
  if (withPerch) {
    mesh.setVerticesData(PERCH_KIND, model.perch, false, 3);
    mesh.setVerticesData(PERCH_NORMAL_KIND, model.perchNormals, false, 3);
  }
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
  /** Animals drawn with a close model this frame. */
  close: number;
}

/** Which Blender-built files have loaded, and why any was refused. */
export interface AssetStatus {
  readonly loaded: string[];
  readonly failed: string[];
}

export class WildlifeRenderer {
  readonly stats: RenderStats = {
    animals: 0,
    drawCalls: 0,
    impostors: 0,
    bursts: 0,
    unknown: 0,
    culled: 0,
    close: 0,
  };
  readonly assets: AssetStatus = { loaded: [], failed: [] };
  readonly species: readonly SpeciesVisual[];
  private budget: WildlifeBudget;
  private close: (typeof CLOSE_RANGE_M)[QualityPreset];
  private readonly plan: DrawPlan;
  /** Species × mesh level. The close level of a species is empty until its file has loaded. */
  private readonly batches: (Batch | undefined)[] = [];
  /** 1 for a species whose close model has loaded. */
  private readonly closeReady: Uint8Array;
  /** The painted atlas the files' UVs point into, and its pixels for tinting impostor cards. */
  private paint: RawTexture | undefined;
  private paintPixels: ArrayLike<number> = [];
  private paintWidth = 0;
  private paintHeight = 0;
  private readonly painted: (StandardMaterial | undefined)[] = [];
  private readonly cells: AtlasCell[];
  /** Where each species' blow leaves the head, metres ahead of the origin. */
  private readonly blowAheadM: Float32Array;
  private disposed = false;
  private readonly impostors: Batch;
  private readonly impostorPlugin: WildlifeMotionPlugin;
  private readonly spray: SprayPool;
  private readonly materials: StandardMaterial[] = [];
  private readonly atlas: RawTexture;
  private readonly index = new Map<string, number>();
  private readonly farBlows = new Float32Array(FAR_BLOWS * 5);

  constructor(
    private readonly scene: Scene,
    quality: QualityPreset,
  ) {
    this.budget = WILDLIFE_BUDGETS[quality];
    this.close = CLOSE_RANGE_M[quality];
    const catalogue = buildCatalogue();
    this.species = catalogue.species;
    this.cells = [...catalogue.cells];
    this.plan = new DrawPlan(CANDIDATES, this.species.length);
    this.closeReady = new Uint8Array(this.species.length);
    this.blowAheadM = Float32Array.from(this.species, (visual) => visual.blow?.aheadM ?? 0);
    this.species.forEach((visual, s) => {
      this.index.set(visual.id, s);
      const material = new StandardMaterial(`wildlife ${visual.id}`, scene);
      material.specularColor = Color3.Black();
      new WildlifeMotionPlugin(material, visual.motion, visual.params).sheen = visual.sheen;
      this.materials.push(material);
      this.batches.push(undefined);
      visual.lods.forEach((model, level) => {
        const mesh = modelMesh(scene, `wildlife ${visual.id} ${level}`, model, visual.motion === 'bird');
        mesh.material = material;
        this.batches.push(new Batch(mesh, MAX_WILDLIFE_ANIMALS));
      });
    });

    this.atlas = RawTexture.CreateRGBATexture(
      paintAtlas(this.cells),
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
    this.impostors = new Batch(cardMesh, MAX_WILDLIFE_ANIMALS);
    this.spray = new SprayPool(scene);
  }

  setQuality(quality: QualityPreset): void {
    this.budget = WILDLIFE_BUDGETS[quality];
    this.close = CLOSE_RANGE_M[quality];
  }

  /**
   * The painted atlas every file's UVs point into: RGBA rows from the top, as an image decodes.
   * It must arrive before the first file.
   */
  adoptAtlas(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number): void {
    if (this.disposed) return;
    const texture = RawTexture.CreateRGBATexture(
      new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
      width,
      height,
      this.scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    texture.name = 'wildlife painted atlas';
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    for (const material of this.painted) if (material) material.diffuseTexture = texture;
    this.paint?.dispose();
    this.paint = texture;
    this.paintPixels = pixels;
    this.paintWidth = width;
    this.paintHeight = height;
  }

  /**
   * Takes one species' file. Its levels replace the procedural meshes, the close level comes into
   * use within the near band, and the species' impostor cards are repainted from the close model.
   * A file that breaks the contract changes nothing: the reason is returned and kept in `assets`.
   */
  adoptAsset(id: string, bytes: ArrayBuffer | Uint8Array): string | undefined {
    if (this.disposed) return undefined;
    const v = this.index.get(id);
    const visual = v === undefined ? undefined : this.species[v];
    if (v === undefined || !visual) return this.refuse(id, 'no such species');
    if (!this.paint) return this.refuse(id, 'the painted atlas has not loaded');
    if (this.closeReady[v]) return this.refuse(id, 'already loaded');
    let asset;
    try {
      asset = readSpeciesAsset(bytes, visual.asset, visual.params.shape);
    } catch (error) {
      return this.refuse(id, error instanceof Error ? error.message : String(error));
    }
    const material = new StandardMaterial(`wildlife ${id} painted`, this.scene);
    material.specularColor = Color3.Black();
    material.diffuseTexture = this.paint;
    const gain = PAINT_GAIN[id] ?? 1;
    material.diffuseColor.setAll(gain);
    new WildlifeMotionPlugin(material, visual.motion, { shape: asset.shape, motion: visual.params.motion }).sheen =
      visual.sheen;
    this.painted[v] = material;
    asset.levels.forEach((model, level) => {
      if (!model) return;
      tintFromAtlas(model, this.paintPixels, this.paintWidth, this.paintHeight, gain);
      const mesh = modelMesh(this.scene, `wildlife ${id} ${ASSET_LEVELS[level]!}`, model, visual.motion === 'bird');
      mesh.material = material;
      const b = v * MESH_LEVELS + level;
      this.batches[b]?.mesh.dispose();
      this.batches[b] = new Batch(mesh, MAX_WILDLIFE_ANIMALS);
    });
    this.closeReady[v] = 1;
    // The cards at range are painted from the model that is seen up close.
    const close = asset.levels[0];
    for (const cell of [visual.cell, visual.restCell, visual.perch?.cell])
      if (cell !== undefined) this.cells[cell] = { ...this.cells[cell]!, model: close };
    this.atlas.update(paintAtlas(this.cells));
    const blowhole = asset.joints.blowhole;
    if (blowhole) this.blowAheadM[v] = blowhole[2];
    if (!this.assets.loaded.includes(id)) this.assets.loaded.push(id);
    return undefined;
  }

  /** Records a file that could not be used; the species keeps the meshes it has. */
  refuse(id: string, reason: string): string {
    const text = reason.startsWith(`${id}:`) ? reason : `${id}: ${reason}`;
    this.assets.failed.push(text);
    return text;
  }

  /**
   * `surfaceAt` is the wave sampler at the frame's time; every call is paid for from `samples`.
   * Wing beats and tail strokes run on the renderer's own clocks from `ctx.timeSec`, so motion only
   * says which state an animal is in. Reduced motion halves those rates and lowers the beat.
   *
   * `groundAt` is the terrain height. With it, an animal drawn as a mesh that stands, walks or lies
   * on land is set on the ground under it: a seal lies along the slope, a goat leans half as far
   * and sets each hoof down where the ground is. Without it the pose's height is taken as the ground
   * and the animal stands level.
   */
  draw(
    ctx: FrameContext,
    sources: readonly PoseBatch[],
    samples: SampleBudget,
    surfaceAt: (x: number, z: number) => number,
    groundAt?: (x: number, z: number) => number,
  ): void {
    const { plan, budget, species, stats } = this;
    const eye = ctx.camera.globalPosition;
    const reduced = !!ctx.reducedMotion;
    plan.reset();
    stats.unknown = 0;
    let sprayWanted = false,
      far = 0;
    for (let s = 0; s < sources.length; s++) {
      const source = sources[s]!;
      const count = Math.min(source.count, source.capacity);
      if (count === 0) continue;
      const v = this.index.get(source.speciesId);
      if (v === undefined) {
        stats.unknown += count;
        continue;
      }
      const visual = species[v]!;
      const data = source.data;
      for (let i = 0; i < count; i++) {
        const k = i * POSE_STRIDE;
        const distance = Math.hypot(data[k]! - eye.x, data[k + 1]! - eye.y, data[k + 2]! - eye.z);
        const level = levelFor(budget, visual.kind, distance, this.closeReady[v] ? this.close[visual.kind] : 0);
        const blow = visual.blow;
        if (level < 0) {
          // A whale beyond the last level is not drawn, but its blow is what a lookout sees.
          if (blow && distance < blow.rangeM && far < FAR_BLOWS) {
            const f = far++ * 5;
            this.farBlows[f] = data[k]!;
            this.farBlows[f + 1] = data[k + 1]!;
            this.farBlows[f + 2] = data[k + 2]!;
            this.farBlows[f + 3] = data[k + 3]!;
            this.farBlows[f + 4] = v * 64 + ((i + s * 17) & 63);
          }
          continue;
        }
        plan.add(v, s, i, distance, visual.priority, level);
        if (blow ? distance < blow.rangeM : visual.splashes && distance < SPRAY_RANGE_M) sprayWanted = true;
        // The spray draw also carries the contact shadows of animals on the ground.
        else if (level !== LEVEL_IMPOSTOR && distance < SHADOW_RANGE_M) {
          const pose = data[k + 7]!;
          if (
            (pose === REST || pose === WALK || pose === GRAZE) &&
            (visual.footing || (visual.perch && source.restSurface[i] === REST_SURFACE.perched))
          )
            sprayWanted = true;
        }
      }
    }
    plan.resolve(budget, sprayWanted, far > 0);

    for (let b = 0; b < this.batches.length; b++) {
      const batch = this.batches[b];
      if (batch) batch.count = 0;
    }
    this.impostors.count = 0;
    let close = 0;
    this.spray.begin();
    const burstScale = reduced ? 0.5 : 1;
    const pace = reduced ? 0.5 : 1;
    for (let n = 0; n < plan.kept; n++) {
      const c = plan.order[n]!;
      const v = plan.species[c]!;
      const visual = species[v]!;
      const slot = plan.slot[c]!;
      const source = sources[plan.source[c]!]!;
      const data = source.data;
      const k = slot * POSE_STRIDE;
      const x = data[k]!,
        y = data[k + 1]!,
        z = data[k + 2]!,
        heading = data[k + 3]!,
        pitch = data[k + 4]!,
        roll = data[k + 5]!,
        phase = data[k + 6]!,
        pose = data[k + 7]!;
      const own = (slot + plan.source[c]! * 17) & 63;
      const size = SIZE[own]!;
      const level = plan.level[c]!;
      const { motion, footing, blow } = visual;
      const fx = Math.sin(heading),
        fz = Math.cos(heading);
      // Animation inputs: cycle, amount, the pose (birds), arch (swimmers) or graze (walkers), and a
      // fourth: a wading bird's stride, a seal hauled out, the ground under a goat. `height` and
      // `tilt` are the pose's, changed only for an animal on the ground, a bird on a rock and a
      // whale's surfacing.
      let cycle = ctx.timeSec * visual.cycleHz * pace + OFFSET[own]!,
        amount = 0,
        blend = 0,
        fourth = 0,
        height = y,
        tilt = pitch,
        grounded = false,
        perched = false,
        breath = -1;
      const flying = motion === 'bird' && (pose === FLY || pose === GLIDE || pose === PLUNGE);
      if (motion === 'bird') {
        if (pose === FLY) amount = reduced ? 0.6 : 1;
        else if (pose === GLIDE) {
          // Wings held: only a slow trim remains.
          cycle = ctx.timeSec * 0.35 * pace + OFFSET[own]!;
          amount = 0.07;
        } else if (pose === PLUNGE) blend = 0.45 + 0.35 * phase;
        else {
          blend = 1;
          grounded = footing !== undefined;
          if (pose === WALK && footing) {
            cycle = ctx.timeSec * footing.strideHz * pace + OFFSET[own]!;
            fourth = 1;
          } else if (visual.perch && source.restSurface[slot] === REST_SURFACE.perched) {
            // The third pose: upright on the rock with the wings held out to dry, each bird's a
            // little more or less open. The pose stands the bird up; the instance stays level.
            blend = 2 - 0.12 * OFFSET[own]!;
            perched = true;
            height += visual.perch.liftM * size;
          }
        }
      } else if (motion === 'walker') {
        grounded = true;
        if (pose === WALK) {
          amount = 1;
          if (footing) cycle = ctx.timeSec * footing.strideHz * pace + OFFSET[own]!;
        } else if (pose === GRAZE) {
          // Muzzle down, working at the grass; the head comes up to look about a few seconds in twenty.
          const look = fract(ctx.timeSec / 19 + OFFSET[own]!);
          blend = 1 - Math.min(1, 1.5 * Math.max(0, Math.sin((Math.PI * look) / 0.2)) * (look < 0.2 ? 1 : 0));
          cycle = ctx.timeSec * 0.45 * pace + OFFSET[own]!;
        }
      } else if (blow && (pose === SWIM || pose === SURFACE)) {
        // A whale travels with its back just under, and comes up to blow on its own clock unless
        // motion times the surfacing. It rises level, blows, then rolls its back over and down.
        const turn = fract(ctx.timeSec / blow.periodSec + OFFSET[own]!) * (blow.periodSec / blow.surfaceSec);
        breath = pose === SURFACE ? phase : turn < 1 ? turn : -1;
        amount = 0.6;
        height -= blow.cruiseM * size;
        if (breath >= 0) {
          height += blow.riseM * size * Math.sin(Math.PI * breath);
          blend = breath > 0.35 ? Math.sin((Math.PI * (breath - 0.35)) / 0.65) : 0;
          tilt += 0.05 * Math.cos(Math.PI * breath);
        }
      } else if (footing && pose === REST) {
        // Hauled out: the second pose, lying along the rock with the head up, and now and then
        // lifting head and hind flippers farther off it.
        grounded = true;
        fourth = 1;
        const look = fract(ctx.timeSec / 23 + OFFSET[own]!);
        blend = look < 0.25 ? -0.6 * Math.sin((Math.PI * look) / 0.25) : 0;
      } else if (pose === SWIM) amount = 1;
      else if (pose === SURFACE) {
        amount = 0.5;
        blend = Math.sin(Math.PI * phase);
      } else if (pose === LEAP) {
        amount = 0.35;
        blend = 0.45;
      } else if (pose === DIVE) {
        amount = 0.8;
        blend = 0.3;
      } else amount = 0.12;
      cycle -= Math.floor(cycle);

      // The ground under the animal: its height, and how it rises ahead and to the animal's right.
      let ground = y,
        aheadRise = 0,
        rightRise = 0;
      if (grounded && footing) {
        if (groundAt && level !== LEVEL_IMPOSTOR) {
          const half = 0.5 * footing.spanM * size;
          if (half > 0) {
            const fore = groundAt(x + fx * half, z + fz * half),
              aft = groundAt(x - fx * half, z - fz * half);
            ground = 0.5 * (fore + aft);
            aheadRise = (fore - aft) / (2 * half);
            if (footing.legs) rightRise = (groundAt(x + fz * half, z - fx * half) - ground) / half;
            tilt = Math.max(-footing.maxLeanRad, Math.min(footing.maxLeanRad, footing.lean * Math.atan(aheadRise)));
          } else ground = groundAt(x, z);
        }
        if (footing.legs) {
          // The legs take up whatever of the slope the body does not.
          height = ground + footing.liftM * size;
          fourth = packGround(aheadRise, rightRise);
        } else height = ground + (footing.liftM * size) / Math.cos(tilt);
      }

      if (level === LEVEL_IMPOSTOR) {
        const card = visual.cardSizeM * size;
        if (flying) {
          const beat = visual.params.motion;
          const bend = amount * (beat[3] + beat[0] * Math.sin(2 * Math.PI * cycle)) + 0.06;
          this.impostors.add(x, height, z, heading, tilt, roll, card, bend, visual.cell, 0, 0);
        } else if (perched) {
          // The perched bird from in front, on a card that stands up and turns to the viewer.
          const toEye = Math.atan2(eye.x - x, eye.z - z);
          this.impostors.add(x, height, z, toEye, HALF_PI, 0, card, 0, visual.perch!.cell, 0, 0);
        } else {
          // A side view stands in the vertical plane through the heading.
          const cell = motion === 'bird' || grounded ? visual.restCell : visual.cell;
          this.impostors.add(x, height, z, heading, tilt, -HALF_PI, card, 0, cell, 0, 0);
        }
      } else {
        if (level === LEVEL_CLOSE) close++;
        this.batches[v * MESH_LEVELS + level]!.add(
          x,
          height,
          z,
          heading,
          tilt,
          roll,
          size,
          cycle,
          amount,
          blend,
          fourth,
        );
      }

      if (!plan.sprayAllowed) continue;
      if (level !== LEVEL_IMPOSTOR && plan.distance[c]! < SHADOW_RANGE_M && (perched || (grounded && footing))) {
        if (perched) this.spray.shadow(x, y, z, heading, 0.2 * size, 0.17 * size, 0, 0, SHADOW_DARKNESS);
        else if (footing && ground > SHADOW_DRY_M) {
          const [long, wide] = footing.shadowM;
          this.spray.shadow(x, ground, z, heading, long * size, wide * size, aheadRise, rightRise, SHADOW_DARKNESS);
        }
        continue;
      }
      const length = visual.lengthM * size;
      const seed = slot + plan.source[c]! * 31;
      if (blow) {
        if (breath >= 0)
          this.spout(
            blow,
            this.blowAheadM[v]!,
            x,
            y,
            z,
            fx,
            fz,
            size,
            breath,
            seed + Math.floor(ctx.timeSec / blow.periodSec),
          );
        continue;
      }
      if (!visual.splashes || plan.distance[c]! > SPRAY_RANGE_M) continue;
      if (pose === SURFACE) {
        // The breath as the blowhole clears, just behind the melon.
        if (phase > 0.28 && phase < 0.78) {
          const bx = x + fx * 0.3 * length,
            bz = z + fz * 0.3 * length;
          this.spray.add(bx, y + 0.3, bz, (phase - 0.28) / 0.5, 0.5 * burstScale, 0.8 * burstScale, BURST_BLOW, seed);
        }
        continue;
      }
      // Thrown water follows the body's height above the sea, not a clock: it opens as the animal
      // climbs out and again as the head goes back in, whatever cycle motion uses for the leap.
      if (pose !== LEAP && pose !== DIVE && !(pose === SWIM && Math.abs(pitch) > 0.15)) continue;
      if (!samples.take()) continue;
      const top = surfaceAt(x, z);
      const above = y - top;
      if (pitch > 0) {
        const progress = (above + 0.18 * length) / (0.55 * length);
        this.spray.add(
          x - fx * 0.25 * length,
          top,
          z - fz * 0.25 * length,
          progress,
          0.9 * burstScale,
          1.1 * burstScale,
          BURST_SPLASH,
          seed,
        );
      } else {
        const progress = (0.23 * length - above) / (0.6 * length);
        this.spray.add(
          x + fx * 0.3 * length,
          top,
          z + fz * 0.3 * length,
          progress,
          1.3 * burstScale,
          1.5 * burstScale,
          BURST_SPLASH,
          seed + 5,
        );
      }
    }

    // A blow on the horizon: the whale is not in the plan, and the plan keeps the spray draw for it.
    const sprayOn = plan.sprayAllowed;
    if (sprayOn) {
      for (let n = 0; n < far; n++) {
        const f = n * 5;
        const tag = this.farBlows[f + 4]!;
        const own = tag & 63;
        const whale = tag >> 6;
        const blow = species[whale]!.blow!;
        const turn = fract(ctx.timeSec / blow.periodSec + OFFSET[own]!) * (blow.periodSec / blow.surfaceSec);
        if (turn >= 1) continue;
        const heading = this.farBlows[f + 3]!;
        this.spout(
          blow,
          this.blowAheadM[whale]!,
          this.farBlows[f]!,
          this.farBlows[f + 1]!,
          this.farBlows[f + 2]!,
          Math.sin(heading),
          Math.cos(heading),
          SIZE[own]!,
          turn,
          own + Math.floor(ctx.timeSec / blow.periodSec),
        );
      }
    }

    let draws = 0;
    for (let b = 0; b < this.batches.length; b++) {
      const batch = this.batches[b];
      if (batch) draws += batch.apply();
    }
    const pixelAngle = (2 * Math.tan(ctx.camera.fov / 2)) / Math.max(1, this.scene.getEngine().getRenderHeight());
    if (this.impostors.count > 0) this.impostorPlugin.setView(eye.x, eye.y, eye.z, pixelAngle);
    draws += this.impostors.apply();
    if (this.spray.apply(this.scene, eye, this.light(), sprayOn, pixelAngle)) draws++;
    stats.animals = plan.kept;
    stats.impostors = this.impostors.count;
    stats.bursts = sprayOn ? this.spray.count : 0;
    stats.culled = plan.count - plan.kept + plan.overflow;
    stats.drawCalls = draws;
    stats.close = close;
  }

  /**
   * The blow stands for about a third of a surfacing, from just after the head clears. `y` is the
   * pose's height, which motion keeps at the waterline for a whale.
   */
  private spout(
    blow: Blow,
    aheadM: number,
    x: number,
    y: number,
    z: number,
    fx: number,
    fz: number,
    size: number,
    breath: number,
    seed: number,
  ): void {
    const ahead = aheadM * size;
    this.spray.add(
      x + fx * ahead,
      y + 0.2,
      z + fz * ahead,
      (breath - 0.2) / 0.36,
      blow.radiusM * size,
      blow.heightM * size,
      BURST_SPOUT,
      seed & 255,
    );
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
    this.disposed = true;
    for (const batch of this.batches) batch?.mesh.dispose();
    this.impostors.mesh.dispose();
    this.spray.dispose();
    for (const material of this.materials) material.dispose();
    for (const material of this.painted) material?.dispose();
    this.atlas.dispose();
    this.paint?.dispose();
  }
}
