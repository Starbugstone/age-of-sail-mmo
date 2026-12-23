/**
 * Draws pose batches: one thin-instance batch per species and level of detail, one shared impostor
 * batch and one spray pool. Every buffer is allocated at construction for the largest preset, so a
 * frame only writes numbers and a quality change only swaps the budget.
 *
 * A species starts with its procedural meshes. When its Blender-built file arrives (`queueAsset`,
 * docs/wildlife.md §9.7) the file's levels take their places and the species gains a close level.
 * That allocates in the few frames that take a loading step, one step a frame, and in no frame
 * after them.
 */
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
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
import {
  BREAK_AIR,
  BREAK_RISE,
  FISH_LEAP,
  FISH_SLASH,
  LEAP_TRAVEL_M,
  PLUNGE_ENTRY,
  boilHash,
  breakHeightM,
} from '../boil';
import {
  POSE_STATES,
  POSE_STRIDE,
  REST_SURFACE,
  type BoilState,
  type BreathState,
  type PoseBatch,
  type PoseState,
} from '../pose';
import { SIZE_VARIATION } from '../pelagic';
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
import { ASSET_LEVELS, readSpeciesAsset, tintFromAtlas, type SpeciesAsset } from './asset';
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
import { keyShade } from './lighting';
import { WhaleSurface } from './whaleSurface';
import type { ModelData, Point } from './model';
import { BURST_BLOW, BURST_SPLASH, BURST_WAKE, BURST_WASH, BURST_ENTRY, SprayPool } from './spray';
import { SHARK_DORSAL_Y, SHARK_DORSAL_Z } from './swimmers';
import { writePoseMatrix } from './transform';
import { buildCatalogue, type SpeciesVisual } from './visuals';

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
/**
 * A boil farther off than this shows its white water as a few large splashes over the patch: the
 * fish's own splashes stop at `SPRAY_RANGE_M` and the foam on the water is edge-on from a deck.
 */
const BOIL_FLICKER_FROM_M = 250;
const BOIL_FLICKERS = 3;
const BOIL_FLICKER_SEC = 1.4;
/** Whales too far to draw whose blow still shows: x, y, z, heading, slot offset each. */
const FAR_BLOWS = 8;
/** A breath is heard as it begins: this much of the way through the spout. */
const FRESH_BREATH = 0.12;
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
  (_, i) => 1 + SIZE_VARIATION * (2 * ((Math.imul(i + 7, 0x9e3779b1) >>> 0) / 2 ** 32) - 1),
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
    // Draw the shallow swimmers before their transparent wakes and droplets.
    mesh.alphaIndex = -1;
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
  /** Exhalations alone, independent of shoulder wash or fluke runoff. */
  spouts: number;
  /** Positive height of a nearby shark's dorsal tip above the local water sample. */
  finClearanceM: number;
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

/**
 * What loading has cost the frames it was spread over: steps taken, the longest of them and their
 * sum, in milliseconds of this thread. GPU work a step causes later is not in it.
 */
export interface AdoptionCost {
  steps: number;
  worstMs: number;
  totalMs: number;
  /** Which step was the longest: `atlas`, `read <species id>`, a species id (its meshes) or `cards`. */
  worstStep: string;
  /** The steps that read and checked a file, which are the long ones: the longest and their sum. */
  readWorstMs: number;
  readTotalMs: number;
}

/** A file that has arrived, waiting for the frame that reads it. */
interface Arrived {
  /** The species' index in the catalogue. */
  readonly v: number;
  readonly bytes: ArrayBuffer | Uint8Array;
}

/** A file that has been read and checked, waiting for the frame that makes its meshes. */
interface Ready {
  readonly v: number;
  readonly asset: SpeciesAsset;
}

export class WildlifeRenderer {
  readonly stats: RenderStats = {
    animals: 0,
    drawCalls: 0,
    impostors: 0,
    bursts: 0,
    spouts: 0,
    finClearanceM: 0,
    unknown: 0,
    culled: 0,
    close: 0,
  };
  readonly breath: BreathState = { kind: 'whale', distanceM: Infinity, x: 0, z: 0, id: 0 };
  readonly assets: AssetStatus = { loaded: [], failed: [] };
  readonly adoption: AdoptionCost = {
    steps: 0,
    worstMs: 0,
    totalMs: 0,
    worstStep: '',
    readWorstMs: 0,
    readTotalMs: 0,
  };
  /** What has arrived and waits its turn: `draw` takes one a frame. */
  private readonly waiting: (Arrived | Ready | 'atlas')[] = [];
  /** A loaded model's impostor cards still show the procedural mesh. */
  private cardsStale = false;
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
  private paintPixels: Uint8Array | Uint8ClampedArray | undefined;
  private paintWidth = 0;
  private paintHeight = 0;
  /** The texture in `paint` was made from `paintPixels`. */
  private paintBound = false;
  /** Species with a file waiting or in use: a second file for one is refused. */
  private readonly claimed: Uint8Array;
  private readonly painted: (StandardMaterial | undefined)[] = [];
  private readonly cells: AtlasCell[];
  /** The impostor atlas as painted: a loaded species' cells are repainted in place. */
  private readonly cardPixels: Uint8Array;
  /** Local joint coordinates, replaced when a painted whale arrives. */
  private readonly blowholes: Point[];
  private disposed = false;
  private readonly impostors: Batch;
  private readonly impostorPlugin: WildlifeMotionPlugin;
  private readonly spray: SprayPool;
  private readonly whale: WhaleSurface;
  private readonly materials: StandardMaterial[] = [];
  private readonly atlas: RawTexture;
  private readonly index = new Map<string, number>();
  private readonly farBlows = new Float32Array(FAR_BLOWS * 5);
  /** The shader's `wildKey` for this frame, shared by every wildlife material. */
  private readonly key = new Float32Array([0, 1, 0, 0]);

  constructor(
    private readonly scene: Scene,
    quality: QualityPreset,
  ) {
    this.budget = WILDLIFE_BUDGETS[quality];
    this.close = CLOSE_RANGE_M[quality];
    const catalogue = buildCatalogue();
    this.species = catalogue.species;
    this.cells = [...catalogue.cells];
    this.cardPixels = paintAtlas(this.cells);
    this.plan = new DrawPlan(CANDIDATES, this.species.length);
    this.closeReady = new Uint8Array(this.species.length);
    this.claimed = new Uint8Array(this.species.length);
    this.blowholes = this.species.map(({ blow }) => [-(blow?.leftM ?? 0), blow?.upM ?? 0, blow?.aheadM ?? 0]);
    this.species.forEach((visual, s) => {
      this.index.set(visual.id, s);
      const material = new StandardMaterial(`wildlife ${visual.id}`, scene);
      material.specularColor = Color3.Black();
      const plugin = new WildlifeMotionPlugin(material, visual.motion, visual.params);
      plugin.sheen = visual.sheen;
      plugin.key = this.key;
      this.materials.push(material);
      this.batches.push(undefined);
      visual.lods.forEach((model, level) => {
        const mesh = modelMesh(scene, `wildlife ${visual.id} ${level}`, model, visual.motion === 'bird');
        mesh.material = material;
        this.batches.push(new Batch(mesh, MAX_WILDLIFE_ANIMALS));
      });
    });

    this.atlas = RawTexture.CreateRGBATexture(
      this.cardPixels,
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
    this.impostorPlugin.key = this.key;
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
    this.whale = new WhaleSurface(this.spray);
  }

  setQuality(quality: QualityPreset): void {
    this.budget = WILDLIFE_BUDGETS[quality];
    this.close = CLOSE_RANGE_M[quality];
  }

  /**
   * Hands over a file that has arrived, to be adopted by later frames. Reading and adopting all
   * eight models and the atlas at once is a visible hitch, and files from a warm cache do arrive at
   * once. So arriving costs nothing, and `draw` takes one step a frame: the atlas; then for each
   * species one frame to read its file and one to make its meshes; then one upload of the impostor
   * cards for all of them. Order is kept: the atlas goes first.
   */
  queueAtlas(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number): void {
    if (this.disposed) return;
    // The pixels are kept now, so files that follow can be read against them; the texture waits for a frame.
    this.keepPaint(pixels, width, height);
    this.waiting.push('atlas');
  }

  /**
   * Keeps a file for the frames that will read it and make its meshes. A file for no species, one
   * that comes before the atlas and a second file for a species are refused here; a file that breaks
   * the contract is refused by the frame that reads it.
   */
  queueAsset(id: string, bytes: ArrayBuffer | Uint8Array): void {
    if (this.disposed) return;
    const v = this.admit(id);
    if (typeof v === 'number') this.waiting.push({ v, bytes });
  }

  /** Nothing is waiting for a frame: every file handed over has been adopted or refused. */
  get settled(): boolean {
    return this.waiting.length === 0 && !this.cardsStale;
  }

  /**
   * Takes one step of loading, if any is waiting, and says whether it did. `draw` calls it once a
   * frame; a caller that draws no frames while it waits (the turntable, a test) calls it until it
   * returns false.
   */
  adoptStep(): boolean {
    const { waiting, adoption } = this;
    const next = waiting[0];
    if (!next && !this.cardsStale) return false;
    const started = performance.now();
    let step: string;
    if (!next) {
      step = 'cards';
      this.repaintCards();
    } else if (next === 'atlas') {
      step = 'atlas';
      waiting.shift();
      this.bindPaint();
    } else if ('bytes' in next) {
      // The file is read in this frame and takes the same place in the queue for the next one.
      step = `read ${this.species[next.v]?.id ?? ''}`;
      const ready = this.read(next.v, next.bytes);
      if (ready) waiting[0] = ready;
      else waiting.shift();
    } else {
      step = this.species[next.v]?.id ?? '';
      waiting.shift();
      this.build(next, false);
    }
    const took = performance.now() - started;
    adoption.steps++;
    adoption.totalMs += took;
    if (took > adoption.worstMs) {
      adoption.worstMs = took;
      adoption.worstStep = step;
    }
    if (next && next !== 'atlas' && 'bytes' in next) {
      adoption.readTotalMs += took;
      adoption.readWorstMs = Math.max(adoption.readWorstMs, took);
    }
    return true;
  }

  /** Sends the impostor cards as they are now painted. A loaded species' cells were repainted with its meshes. */
  private repaintCards(): void {
    this.cardsStale = false;
    if (!this.disposed) this.atlas.update(this.cardPixels);
  }

  /**
   * The painted atlas every file's UVs point into: RGBA rows from the top, as an image decodes.
   * It must arrive before the first file.
   */
  adoptAtlas(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number): void {
    if (this.disposed) return;
    this.keepPaint(pixels, width, height);
    this.bindPaint();
  }

  private keepPaint(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number): void {
    this.paintPixels = pixels;
    this.paintWidth = width;
    this.paintHeight = height;
    this.paintBound = false;
  }

  /** Makes the texture from the pixels last kept, if that has not been done. */
  private bindPaint(): void {
    if (this.disposed || this.paintBound || !this.paintPixels) return;
    const pixels = this.paintPixels;
    const texture = RawTexture.CreateRGBATexture(
      new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
      this.paintWidth,
      this.paintHeight,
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
    this.paintBound = true;
  }

  /**
   * Takes one species' file. Its levels replace the procedural meshes, the close level comes into
   * use within the near band, and the species' impostor cards are repainted from the close model.
   * A file that breaks the contract changes nothing: the reason is returned and kept in `assets`.
   */
  adoptAsset(id: string, bytes: ArrayBuffer | Uint8Array): string | undefined {
    if (this.disposed) return undefined;
    const before = this.assets.failed.length;
    const v = this.admit(id);
    const ready = typeof v === 'number' ? this.read(v, bytes) : undefined;
    if (!ready) return this.assets.failed[before];
    this.build(ready, true);
    return undefined;
  }

  /** Claims a species for a file that has arrived: its index, or the reason the file is refused. */
  private admit(id: string): number | string {
    const v = this.index.get(id);
    if (v === undefined) return this.refuse(id, 'no such species');
    if (!this.paintPixels) return this.refuse(id, 'the painted atlas has not loaded');
    if (this.claimed[v]) return this.refuse(id, 'already loaded');
    this.claimed[v] = 1;
    return v;
  }

  /**
   * Reads a file against its species' rules and paints its vertices from the atlas. A file that
   * breaks the contract is refused with the reason, and its species is free to take another.
   */
  private read(v: number, bytes: ArrayBuffer | Uint8Array): Ready | undefined {
    const visual = this.species[v];
    const pixels = this.paintPixels;
    if (!visual || !pixels) return undefined;
    let asset;
    try {
      asset = readSpeciesAsset(bytes, visual.asset, visual.params.shape);
    } catch (error) {
      this.claimed[v] = 0;
      this.refuse(visual.id, error instanceof Error ? error.message : String(error));
      return undefined;
    }
    for (const model of asset.levels) if (model) tintFromAtlas(model, pixels, this.paintWidth, this.paintHeight);
    return { v, asset };
  }

  /**
   * Makes a read file's material and meshes, brings its close level into use and repaints the
   * species' impostor cells from the close model. With `repaint` false the cards are not sent to
   * the GPU yet, so several files share one upload.
   */
  private build({ v, asset }: Ready, repaint: boolean): void {
    const visual = this.species[v];
    if (this.disposed || !visual) return;
    this.bindPaint();
    const { id } = visual;
    // The cards at range are painted from the model that is seen up close: this species' cells only.
    const close = asset.levels[0];
    const own: number[] = [];
    for (const cell of [visual.cell, visual.restCell, visual.perch?.cell])
      if (cell !== undefined) {
        this.cells[cell] = { ...this.cells[cell]!, model: close };
        own.push(cell);
      }
    paintAtlas(this.cells, this.cardPixels, own);
    const material = new StandardMaterial(`wildlife ${id} painted`, this.scene);
    material.specularColor = Color3.Black();
    material.diffuseTexture = this.paint ?? null;
    const plugin = new WildlifeMotionPlugin(material, visual.motion, {
      ...visual.params,
      shape: asset.shape,
    });
    plugin.sheen = visual.sheen;
    plugin.key = this.key;
    this.painted[v] = material;
    asset.levels.forEach((model, level) => {
      if (!model) return;
      const mesh = modelMesh(this.scene, `wildlife ${id} ${ASSET_LEVELS[level]!}`, model, visual.motion === 'bird');
      mesh.material = material;
      const b = v * MESH_LEVELS + level;
      this.batches[b]?.mesh.dispose();
      this.batches[b] = new Batch(mesh, MAX_WILDLIFE_ANIMALS);
    });
    this.closeReady[v] = 1;
    if (repaint) this.repaintCards();
    else this.cardsStale = true;
    const blowhole = asset.joints.blowhole;
    if (blowhole) this.blowholes[v] = blowhole;
    this.assets.loaded.push(id);
  }

  /** Records a file that could not be used; the species keeps the meshes it has. */
  refuse(id: string, reason: string): string {
    const text = reason.startsWith(`${id}:`) ? reason : `${id}: ${reason}`;
    this.assets.failed.push(text);
    return text;
  }

  private breathe(kind: BreathState['kind'], distanceM: number, x: number, z: number, id: number): void {
    const { breath } = this;
    if (distanceM >= breath.distanceM) return;
    breath.kind = kind;
    breath.distanceM = distanceM;
    breath.x = x;
    breath.z = z;
    breath.id = id;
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
    boils?: readonly Readonly<BoilState>[],
  ): void {
    const { plan, budget, species, stats } = this;
    // Loading: at most one step a frame, and nothing at all once the files are in.
    if (this.waiting.length > 0 || this.cardsStale) this.adoptStep();
    const eye = ctx.camera.globalPosition;
    const reduced = !!ctx.reducedMotion;
    this.breath.distanceM = Infinity;
    plan.reset();
    stats.unknown = 0;
    stats.finClearanceM = 0;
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
        // A bird that has dropped onto fish throws water as it goes in.
        else if (
          visual.motion === 'bird' &&
          data[k + 7] === PLUNGE &&
          data[k + 6]! >= PLUNGE_ENTRY &&
          distance < SPRAY_RANGE_M
        )
          sprayWanted = true;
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
    // A boil too far for its fish to throw spray still shows white water, unless motion is reduced.
    let flicker = false;
    if (boils && !reduced)
      for (let i = 0; i < boils.length; i++) {
        const boil = boils[i]!;
        if (boil.strength <= 0) continue;
        const distance = Math.hypot(boil.x - eye.x, boil.z - eye.z);
        if (distance > BOIL_FLICKER_FROM_M && distance < budget.impostor) flicker = true;
      }
    plan.resolve(budget, sprayWanted, far > 0 || flicker);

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
      const size = (visual.adultScale ?? 1) * SIZE[own]!;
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
        perched = false;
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
      } else if (blow) {
        const turn = fract(ctx.timeSec / blow.periodSec + OFFSET[own]!) * (blow.periodSec / blow.surfaceSec);
        this.whale.pose(
          blow,
          pose === SURFACE ? phase : turn,
          pose === DIVE ? 1 - phase : 1,
          y,
          pitch,
          size,
          visual.lengthM * size,
          reduced,
        );
        amount = 0.6;
        height = this.whale.height;
        tilt = this.whale.tilt;
        blend = this.whale.arch;
      } else if (visual.breaks) {
        // A fish of a boil thrashes whenever it shows, and bends a little over the top of a leap.
        amount = pose === SWIM ? 0.5 : 1;
        blend = pose === LEAP ? 0.35 * Math.sin(Math.PI * phase) : 0;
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
        // The spine and tail stroke join level swimming continuously at both ends.
        const arch = Math.sin(Math.PI * phase) ** 2;
        amount = 1 - 0.65 * arch;
        blend = 0.45 * arch;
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
          visual.params.shallows ? source.waterline[slot]! : fourth,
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
        if (pose === DIVE) continue;
        if (this.whale.breath >= 0) {
          if (this.whale.breath < FRESH_BREATH) this.breathe('whale', plan.distance[c]!, x, z, slot);
          this.whale.spout(
            blow,
            this.blowholes[v]!,
            x,
            height,
            z,
            fx,
            fz,
            size,
            this.whale.breath,
            seed + Math.floor(ctx.timeSec / blow.periodSec + OFFSET[own]!),
            tilt,
            (4 * blend * visual.params.motion[2]) / visual.lengthM,
          );
        }
        if (!reduced && plan.distance[c]! < 145) {
          this.whale.wash(
            x,
            z,
            fx,
            fz,
            length,
            source.waterline[slot]!,
            ctx.timeSec,
            source.diveTracks?.[slot],
            samples,
            surfaceAt,
          );
        }
        continue;
      }
      if (plan.distance[c]! > SPRAY_RANGE_M) continue;
      if (motion === 'bird') {
        // A plunge ends in the water: motion holds the bird at the surface from PLUNGE_ENTRY on.
        if (pose === PLUNGE && phase >= PLUNGE_ENTRY)
          this.spray.add(
            x,
            y,
            z,
            (phase - PLUNGE_ENTRY) / (1 - PLUNGE_ENTRY),
            0.7 * burstScale,
            0.9 * burstScale,
            BURST_SPLASH,
            seed,
          );
        continue;
      }
      if (!visual.splashes) continue;
      if (visual.id === 'blue-shark') {
        // A thin V at the dorsal fin, only while it actually pierces this wave.
        if (pose !== SWIM || reduced || !samples.take()) continue;
        const along = size * (SHARK_DORSAL_Z * Math.cos(pitch) - SHARK_DORSAL_Y * Math.cos(roll) * Math.sin(pitch));
        const right = size * SHARK_DORSAL_Y * Math.sin(roll);
        const finX = x + fx * along + fz * right;
        const finZ = z + fz * along - fx * right;
        const top = surfaceAt(finX, finZ);
        const tip =
          height + size * (SHARK_DORSAL_Y * Math.cos(roll) * Math.cos(pitch) + SHARK_DORSAL_Z * Math.sin(pitch));
        const breaks = Math.min(1, (tip - top) / 0.25);
        if (breaks <= 0) continue;
        stats.finClearanceM = Math.max(stats.finClearanceM, tip - top);
        this.spray.add(finX, top, finZ, 0.01 + 0.98 * cycle, breaks, Math.tan(pitch), BURST_WAKE, seed, fx, fz);
        continue;
      }
      if (visual.breaks) {
        // The water level comes back out of the break's own shape: no sample is spent on it.
        if (pose === LEAP) {
          const top = y - breakHeightM(FISH_LEAP, phase);
          const travel = LEAP_TRAVEL_M;
          // Thrown up where the fish came out, and again where the head goes back in.
          if (phase < 0.5) {
            const back = travel * (phase - BREAK_RISE);
            this.spray.add(
              x - fx * back,
              top,
              z - fz * back,
              phase / 0.5,
              1.3 * burstScale,
              1.5 * burstScale,
              BURST_SPLASH,
              seed,
            );
          } else if (phase > BREAK_AIR - 0.05) {
            const on = travel * (BREAK_AIR - phase);
            this.spray.add(
              x + fx * on,
              top,
              z + fz * on,
              (phase - BREAK_AIR + 0.05) / (1.05 - BREAK_AIR),
              1.8 * burstScale,
              1.9 * burstScale,
              BURST_SPLASH,
              seed + 5,
            );
          }
        } else if (pose === SURFACE) {
          // A slash tears a low sheet of water along its run.
          const top = y - breakHeightM(FISH_SLASH, phase);
          this.spray.add(
            x - fx * 0.6,
            top,
            z - fz * 0.6,
            phase,
            1.4 * burstScale,
            0.5 * burstScale,
            BURST_SPLASH,
            seed,
          );
          if (phase > 0.3)
            this.spray.add(
              x - fx * 1.8,
              top,
              z - fz * 1.8,
              (phase - 0.3) / 0.7,
              1.1 * burstScale,
              0.4 * burstScale,
              BURST_SPLASH,
              seed + 9,
            );
        }
        continue;
      }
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
      if (visual.params.shallows) {
        // Lead the entry with the rostrum, and leave the exit splash behind
        // the flukes. Emit only during the actual crossing of this wave.
        const rising = pitch > 0;
        if (rising && above > 0) this.breathe('dolphin', plan.distance[c]!, x, z, seed);
        const progress = rising ? (above + 0.46) / 1.17 : (0.46 - above) / 1.06;
        const contact = length * (rising ? 0.22 - 0.71 * progress : 0.36 - 0.65 * progress);
        const px = x + fx * contact,
          pz = z + fz * contact;
        if (progress > 0 && progress < 1) {
          this.spray.add(
            px,
            top,
            pz,
            progress,
            (rising ? 0.8 : 1.02) * burstScale,
            (rising ? 0.52 : 0.81) * burstScale,
            BURST_ENTRY,
            seed,
            fx,
            fz,
          );
          if (!reduced)
            this.spray.add(
              px,
              top,
              pz,
              0.93 * Math.sin(Math.PI * progress),
              0.38,
              0.85,
              BURST_WASH,
              seed + progress,
              fx,
              fz,
            );
        }
        continue;
      }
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
        if (turn < FRESH_BREATH) {
          const dx = this.farBlows[f]! - eye.x,
            dz = this.farBlows[f + 2]! - eye.z;
          this.breathe('whale', Math.hypot(dx, dz), this.farBlows[f]!, this.farBlows[f + 2]!, own);
        }
        const heading = this.farBlows[f + 3]!;
        this.whale.spout(
          blow,
          this.blowholes[whale]!,
          this.farBlows[f]!,
          this.farBlows[f + 1]!,
          this.farBlows[f + 2]!,
          Math.sin(heading),
          Math.cos(heading),
          (species[whale]!.adultScale ?? 1) * SIZE[own]!,
          turn,
          own + Math.floor(ctx.timeSec / blow.periodSec),
        );
      }
    }

    if (sprayOn && flicker && boils)
      for (let i = 0; i < boils.length; i++) {
        const boil = boils[i]!;
        if (boil.strength <= 0) continue;
        const distance = Math.hypot(boil.x - eye.x, boil.z - eye.z);
        if (distance <= BOIL_FLICKER_FROM_M || distance >= budget.impostor) continue;
        for (let k = 0; k < BOIL_FLICKERS; k++) {
          // Each goes up somewhere new in the patch, one after another.
          const clock = ctx.timeSec / BOIL_FLICKER_SEC + k / BOIL_FLICKERS + 0.37 * i;
          const turn = Math.floor(clock);
          const reach = 0.6 * boil.radiusM * Math.sqrt(boilHash(i + 1, k, 2 * turn)),
            bearing = 2 * Math.PI * boilHash(i + 1, k, 2 * turn + 1);
          this.spray.add(
            boil.x + reach * Math.sin(bearing),
            boil.y,
            boil.z + reach * Math.cos(bearing),
            clock - turn,
            0.45 * boil.radiusM * boil.strength,
            2.2,
            BURST_SPLASH,
            (k + 3 * i) & 255,
          );
        }
      }

    this.shadeKey();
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
    stats.spouts = sprayOn ? this.spray.spouts : 0;
    stats.culled = plan.count - plan.kept + plan.overflow;
    stats.drawCalls = draws;
    stats.close = close;
  }

  /** Counts from the enabled Babylon mesh batches. Range cards share a single batch. */
  activeMeshes(): Record<string, { close: number; total: number }> {
    const active: Record<string, { close: number; total: number }> = {};
    for (let v = 0; v < this.species.length; v++) {
      let total = 0,
        close = 0;
      for (let level = 0; level < MESH_LEVELS; level++) {
        const batch = this.batches[v * MESH_LEVELS + level];
        if (!batch?.mesh.isEnabled()) continue;
        total += batch.mesh.thinInstanceCount;
        if (level === LEVEL_CLOSE) close += batch.mesh.thinInstanceCount;
      }
      if (total) active[this.species[v]!.id] = { total, close };
    }
    return active;
  }

  /** Takes the scene's key light off the animals as it sets (lighting.ts). */
  private shadeKey(): void {
    const lights = this.scene.lights;
    for (let i = 0; i < lights.length; i++) {
      const light = lights[i]!;
      if (light.getClassName() !== 'DirectionalLight') continue;
      const travel = (light as DirectionalLight).direction;
      keyShade(travel.x, travel.y, travel.z, this.key);
      return;
    }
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
    this.waiting.length = 0;
    this.cardsStale = false;
    for (const batch of this.batches) batch?.mesh.dispose();
    this.impostors.mesh.dispose();
    this.spray.dispose();
    for (const material of this.materials) material.dispose();
    for (const material of this.painted) material?.dispose();
    this.atlas.dispose();
    this.paint?.dispose();
  }
}
