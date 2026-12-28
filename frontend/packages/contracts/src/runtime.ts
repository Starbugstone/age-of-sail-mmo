/**
 * Renderer-side contracts. Type-only Babylon imports; no runtime code.
 * Each package exports a factory that returns one of these systems; the app composes them.
 */
import type { AbstractMesh, BaseTexture, Camera, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import type {
  Bounds2,
  CrewInspection,
  BuoyancyLayout,
  ChartData,
  EnvironmentState,
  QualityPreset,
  RigState,
  ShipPose,
  ShipVisualSpec,
  Vec2,
  Vec3,
  WaveSampler,
  WindState,
  WorldQuery,
} from './model';
import type { WildlifeConditions, WildlifeEvent } from './wildlife';

export interface FrameContext {
  readonly reducedMotion?: boolean;
  /** Render-frame delta, seconds, already clamped by the app (max 0.1 s). */
  readonly dtSec: number;
  /** Continuous brightness of artificial lights in twilight and storm weather. */
  readonly lampLevel?: number;
  /** Colour of foam, spray and smoke in this light, as it is seen. */
  readonly whiteLight?: Vector3;
  readonly timeSec: number;
  readonly camera: Camera;
  /** World position the camera is following (the player ship). */
  readonly focus: Vector3;
  /**
   * The assisted sailing wind for visual effects, including any gust (see `WindState.gust`).
   * When absent, derive it from the environment’s steady wind.
   */
  readonly wind?: WindState;
}

export interface LabSystem {
  update(ctx: FrameContext): void;
  setQuality(quality: QualityPreset): void;
  dispose(): void;
}

/** Sky, sun/moon, fog, lighting, image processing. Owned by @aos/ocean. */
export interface EnvironmentSystem extends LabSystem {
  setEnvironment(env: EnvironmentState): void;
  readonly environment: EnvironmentState;
  /** Direction towards the sun (or moon at night), normalised. */
  readonly lightDirection: Vector3;
  /** Fraction of unobscured daytime sunlight, including blended weather. */
  readonly directDaylight?: number;
  /** Lanterns should be lit. */
  readonly isDark: boolean;
}

/**
 * Terrain elevation for shoreline shading (shallow colour, shore foam, depth fade).
 * Texture covers `bounds` in world x/z; red channel = elevation in metres (float texture).
 */
export interface ShoreInfo {
  /** Near coast batches, which High leaves out of its mirror of the ships. */
  readonly reflectionMeshes?: readonly AbstractMesh[];
  /** Region terrain posts use SW–NE triangles. A cell-centred fallback raster uses bilinear filtering. */
  readonly nodeAligned?: boolean;
  /** CPU twin of the elevation texture at world coordinates. */
  readonly elevationAt?: (x: number, z: number) => number;
  readonly elevationTexture: BaseTexture;
  readonly bounds: Bounds2;
  /** `PhaseAtlas.data` of this patch built beforehand. Without it the ocean builds the table itself, in one long frame. */
  readonly swellPhases?: Float32Array | undefined;
}

/** Something that leaves a wake on the water (player ship, AI traffic). */
export interface WakeSource {
  /** Rendered attitude and draft, for visual contact with the incident sea. */
  readonly pose?: ShipPose | undefined;
  /** False hides the waterline and lantern without erasing the trail. A stopped ship still floats. */
  afloat?(): boolean;
  position(): Vec2;
  headingRad(): number;
  speedMs(): number;
  readonly lengthM: number;
  readonly beamM: number;
}

/** Ocean surface, foam and wakes. Owned by @aos/ocean. */
export interface OceanSystem extends LabSystem {
  readonly sampler: WaveSampler;
  setEnvironment(env: EnvironmentState): void;
  setShore(shore: ShoreInfo | null): void;
  /** Returns an unregister function. */
  addWakeSource(source: WakeSource): () => void;
  /**
   * A patch of broken white water that is no ship's wake: a shoal feeding at the surface. `slot`
   * is 0–4; a strength of 0 clears it, 1 is full foam. Cosmetic: it changes no wave height.
   */
  setChurn?(slot: number, x: number, z: number, radiusM: number, strength: number): void;
  /**
   * Optional wind-lines assist drawn in the air around the focus ship.
   * 'static' is the reduced-motion form (no drift). Default 'off'.
   */
  setWindAssist?(mode: WindAssistMode): void;
}

export type WindAssistMode = 'off' | 'animated' | 'static';

/** Cosmetic buoyancy: logical horizontal pose in, rendered pose out. Owned by @aos/ocean. */
export interface BuoyancySolver {
  setLayout?(layout: BuoyancyLayout): void;
  setQuality?(quality: QualityPreset): void;
  /** Optional output in buoyancyPoints order, emptied for the tripod layout. */
  step(dtSec: number, timeSec: number, input: BuoyancyInput, waterHeightsM?: number[]): ShipPose;
  reset(): void;
}

export interface BuoyancyInput {
  /** Allow wave yaw on the visible hull only while under way. */
  readonly waveYaw?: boolean;
  readonly yawRateRadS?: number;
  readonly squatM?: number;
  readonly grounded?: boolean;
  readonly pos: Vec2;
  readonly headingRad: number;
  readonly speedMs: number;
  /** Heel from wind pressure, radians, starboard-down positive. */
  readonly windHeelRad: number;
  /** 0 = empty, 1 = full cargo. */
  readonly loadFraction: number;
}

/** Linear colour. */
export type Pigment = readonly [number, number, number];
/** Triangles in the coordinates of the ship, for joining to her hull. */
export interface CarvedPart {
  readonly positions: readonly number[];
  readonly normals: readonly number[];
  readonly uvs: readonly number[];
  readonly colors: readonly number[];
  readonly indices: readonly number[];
}
/** A figurehead and a name board. Each part is cut when the ship is ready for it. */
export interface ShipCarving {
  /** The same name means the same carving. */
  readonly name: string;
  readonly parts: readonly (() => CarvedPart)[];
}
/** What a captain hangs on the ship (docs/stories.md#on-the-ship). A name the shipwright does not know shows as nothing. */
export interface ShipDress {
  readonly carving?: ShipCarving | undefined;
  readonly mark?: { readonly pattern: string; readonly pigment: Pigment } | undefined;
  readonly lantern?: Pigment | undefined;
  readonly paint?: Pigment | undefined;
  readonly flag?: { readonly design: string; readonly colours: readonly [Pigment, Pigment, Pigment] } | undefined;
}

/** A loaded, renderable ship. Owned by @aos/ships. */
export interface ShipVisual {
  readonly root: TransformNode;
  readonly spec: ShipVisualSpec;
  /** The middle of the captain's head at the height of his eyes, in ship metres: x starboard, y up, z ahead. */
  readonly helmEye: Vec3;
  /** Last pose applied to the hull. Undefined before the first frame. */
  readonly pose?: ShipPose | undefined;
  readonly damageFraction: number;
  /** Render the mounted broadside. Returns true if the fitted meshes changed. */
  setGunPairs(pairs: number): boolean;
  /** The hull at the detail now drawn, to tell a tap on the ship from one on the sea. */
  drawnHull(): AbstractMesh | undefined;
  /** Turns the ship out as her captain chose, whole: what is left out is the yard's own. Carvings follow over the next frames. */
  setDress(dress: ShipDress): void;
  inspectCrew(): CrewInspection;
  applyPose(pose: ShipPose): void;
  /** After relocation, start the next rig update with fresh sail trim and waterline marks. */
  resetMotion(): void;
  updateRig(ctx: FrameContext, rig: RigState): void;
  setQuality(quality: QualityPreset): void;
  dispose(): void;
}

/** Terrain, coast, vegetation, rocks and landmarks for one region. Owned by @aos/world. */
export interface WorldSystem extends LabSystem {
  readonly query: WorldQuery;
  readonly chart: ChartData;
  readonly shore: ShoreInfo | null;
  /** Does the displaced terrain cross the segment from the camera to mean sea level? */
  terrainOccludes(from: Vec3, to: Vec3): boolean;
  /** Suggested spawn point and heading for the player ship. */
  readonly spawn: { readonly pos: Vec2; readonly headingRad: number };
}

/**
 * Scheduled and local wildlife around the focus ship. Owned by @aos/wildlife-view; the app feeds it
 * events from @aos/wildlife. Animals follow `OceanSystem.sampler` and never affect ship motion.
 */
export interface WildlifeSystem extends LabSystem {
  /** Replace the scheduled groups near the focus. Called at about 2 Hz, never per frame. */
  setEvents(events: readonly WildlifeEvent[], conditions: WildlifeConditions, utcSec: number): void;
}

export type SceneFactory<T, O = Record<string, never>> = (scene: Scene, options: O) => T;
