/**
 * Poses the fish of the fishing grounds in sight into their layer each frame (docs/wildlife.md
 * §9.9). It spends what the scheduled wildlife left of the preset's caps: animals, one draw, and
 * one wave sample for each pod or school while the allowance lasts (the still-water level after
 * that). Allocation-free after construction.
 */
import type { Scene } from '@babylonjs/core/scene';
import {
  WILDLIFE_BUDGETS,
  type EnvironmentState,
  type FrameContext,
  type QualityPreset,
  type SeaStateId,
  type Vec2,
} from '@aos/contracts';
import {
  GROUND_FISH,
  GROUND_FISH_RANGE_M,
  NearbySchools,
  createGroundFishPose,
  groundFishVisibility,
  groundPatches,
  schoolFish,
  type FishGround,
  type GroundFishForm,
} from './groundFish';
import type { BoilState } from './pose';
import type { SampleBudget } from './render/budget';
import { GroundFishLayer } from './render/groundFishLayer';

/** A fishing ground whose fish are in sight, as drawn in the last frame. */
export interface GroundFishState {
  readonly groundId: string;
  readonly speciesId: string;
  readonly form: GroundFishForm;
  /** Pods or schools drawn. */
  schools: number;
  /** Individual fish drawn on either ground. */
  fish: number;
  glints: number;
  ripples: number;
  /** 0–1 for the light and the sea state, before distance and angle (groundFish.ts). */
  visibility: number;
  /** Metres from the camera to the nearest pod or school drawn. */
  nearestM: number;
}

/** How far the sea heaves through the fish's plane, metres: the layer's depth allowance. */
const LIFT_M: Readonly<Record<SeaStateId, number>> = { calm: 0.3, breeze: 0.8, rough: 1.2, storm: 1.8 };
/** Leave a soft margin along the waterline of the lab's 30 m brig. */
const HULL_HALF_LENGTH = 17;
const HULL_HALF_BEAM = 7;

export interface GroundFishFrame {
  readonly quality: QualityPreset;
  readonly utcSec: number;
  readonly environment: EnvironmentState;
  readonly ship: { readonly pos: Vec2; readonly headingRad: number };
  /** Animals and draws the scheduled wildlife left of the preset's caps. */
  readonly animalsLeft: number;
  readonly drawAllowed: boolean;
  readonly light: number;
  readonly boils?: readonly Readonly<BoilState>[] | undefined;
}

export class GroundFishView {
  readonly layer: GroundFishLayer;
  readonly states: GroundFishState[];
  /** Fish and schools drawn in the last frame, and whether the layer drew. */
  animals = 0;
  drew = false;
  private readonly schools: NearbySchools[];
  private readonly fish = createGroundFishPose();

  constructor(
    private readonly scene: Scene,
    private readonly grounds: readonly FishGround[],
  ) {
    this.layer = new GroundFishLayer(scene);
    this.schools = grounds.map((g) => new NearbySchools(groundPatches(g)));
    this.states = grounds.map((g) => ({
      groundId: g.id,
      speciesId: g.speciesId,
      form: g.form,
      schools: 0,
      fish: 0,
      glints: 0,
      ripples: 0,
      visibility: 0,
      nearestM: Infinity,
    }));
  }

  update(
    ctx: FrameContext,
    frame: GroundFishFrame,
    samples: SampleBudget,
    surfaceAt: (x: number, z: number) => number,
    groundAt: (x: number, z: number) => number,
  ): void {
    const { layer, grounds } = this;
    const eye = ctx.camera.globalPosition;
    const reduced = !!ctx.reducedMotion;
    const plan = GROUND_FISH[frame.quality];
    const visibility = groundFishVisibility(frame.environment.seaState, frame.environment.timeOfDayHours);
    const utc = frame.utcSec;
    const { pos, headingRad } = frame.ship;
    const sin = Math.sin(headingRad),
      cos = Math.cos(headingRad);
    let left = frame.drawAllowed ? Math.max(0, frame.animalsLeft) : 0;
    this.animals = 0;
    layer.begin();
    for (let n = 0; n < grounds.length; n++) {
      const ground = grounds[n]!,
        state = this.states[n]!,
        schools = this.schools[n]!;
      state.schools = state.fish = state.glints = state.ripples = 0;
      state.visibility = visibility;
      state.nearestM = Infinity;
      const { x: gx, z: gz } = ground.centre;
      if (left <= 0 || Math.hypot(eye.x - gx, eye.z - gz) - ground.radiusM > GROUND_FISH_RANGE_M) continue;
      const reef = ground.form === 'school';
      schools.select(pos.x, pos.z, plan.schools);
      for (let p = 0; p < schools.count && left > 0; p++) {
        const patch = schools.patch(p);
        // Only local schools gather. A second boil kilometres along a lane
        // must never pull these fish across the traveller's field of view.
        let gather = 0,
          boilRadius = 0,
          bx = 0,
          bz = 0;
        if (!reef && frame.boils)
          for (const boil of frame.boils) {
            if (boil.strength <= gather || Math.hypot(boil.x - gx, boil.z - gz) > ground.radiusM) continue;
            const distance = Math.hypot(boil.x - patch.x, boil.z - patch.z);
            const strength = boil.strength * (ground.patches ? Math.min(1, (240 - distance) / 120) : 1);
            if (strength <= gather) continue;
            gather = strength;
            boilRadius = boil.radiusM;
            bx = boil.x;
            bz = boil.z;
          }
        const shift = 0.8 * gather * (1 - 17 / Math.max(17, Math.hypot(bx - patch.x, bz - patch.z)));
        const cx = patch.x + shift * (bx - patch.x);
        const cz = patch.z + shift * (bz - patch.z);
        const away = Math.hypot(eye.x - cx, eye.z - cz);
        if (away > GROUND_FISH_RANGE_M + patch.reach) continue;
        const top = samples.take() ? surfaceAt(cx, cz) : 0;
        const fade = schools.fade(p);
        let shown = 0;
        for (let i = 0; i < plan.perSchool && left > 0; i++) {
          const fish = schoolFish(patch, reef, i, utc, reduced, this.fish);
          const x = cx + fish.dx,
            z = cz + fish.dz;
          if (groundAt(x, z) > -4 || Math.hypot(eye.x - x, eye.z - z) > GROUND_FISH_RANGE_M) continue;
          const dx = x - pos.x,
            dz = z - pos.z;
          const clearance =
            Math.hypot((dx * cos - dz * sin) / HULL_HALF_BEAM, (dx * sin + dz * cos) / HULL_HALF_LENGTH) - 1;
          if (clearance <= 0) continue;
          fish.depthM *= 1 - 0.5 * gather;
          // Use the same patch as the ocean's churn. Dense froth obscures the swimming fish
          // under the centre, leaving the actual leaping fish and their spray in front.
          const rim = boilRadius > 0 ? Math.hypot(x - bx, z - bz) / boilRadius : 2;
          const froth = gather * Math.max(0, Math.min(1, (1.25 - rim) / 0.8));
          layer.fish(x, top, z, fish, fade * Math.min(1, clearance / 0.32) * (1 - 0.87 * froth));
          if (fish.flash > 0.2) state.glints++;
          if (fish.flash > 0.5) state.ripples++;
          shown++;
          left--;
        }
        if (shown === 0) continue;
        state.schools++;
        state.fish += shown;
        state.nearestM = Math.min(state.nearestM, away);
      }
      this.animals += state.fish;
    }
    const camera = ctx.camera;
    const pixelAngle = (2 * Math.tan(camera.fov / 2)) / Math.max(1, this.scene.getEngine().getRenderHeight());
    this.drew = layer.apply(
      this.scene,
      eye,
      frame.light,
      visibility,
      LIFT_M[frame.environment.seaState],
      GROUND_FISH_RANGE_M,
      pixelAngle,
    );
    if (!this.drew) {
      this.animals = 0;
      for (let n = 0; n < this.states.length; n++) this.states[n]!.schools = this.states[n]!.fish = 0;
    }
  }

  /** The caps the fish must leave room in, for a caller that has the scheduled wildlife's counts. */
  static room(
    quality: QualityPreset,
    animals: number,
    drawCalls: number,
  ): { animalsLeft: number; drawAllowed: boolean } {
    const budget = WILDLIFE_BUDGETS[quality];
    return { animalsLeft: budget.animals - animals, drawAllowed: drawCalls < budget.drawCalls };
  }

  dispose(): void {
    this.layer.dispose();
  }
}
