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
import { boilHash } from './boil';
import {
  CRUISE_MAX_M,
  GROUND_FISH,
  GROUND_FISH_RANGE_M,
  SCHOOL_GLINTS,
  createGlint,
  createGroundFishPose,
  createReefSchool,
  createWander,
  groundClock,
  groundFishVisibility,
  groundSeed,
  groundSpreadM,
  podFish,
  reefSchool,
  schoolGlint,
  wander,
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
  /** Single fish drawn (a shoal ground's; a reef school is one quad). */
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
/** Fish keep this far from the ship's centre, metres. */
const HULL_SHY_M = 9;
const POD_MS = 1.6;

export interface GroundFishFrame {
  readonly quality: QualityPreset;
  readonly utcSec: number;
  readonly environment: EnvironmentState;
  readonly ship: Vec2;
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
  private readonly seeds: number[];
  private readonly lead = createWander();
  private readonly fish = createGroundFishPose();
  private readonly school = createReefSchool();
  private readonly glint = createGlint();

  constructor(
    private readonly scene: Scene,
    private readonly grounds: readonly FishGround[],
  ) {
    this.layer = new GroundFishLayer(scene);
    this.seeds = grounds.map((g) => groundSeed(g.id));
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
    let left = frame.drawAllowed ? Math.max(0, frame.animalsLeft) : 0;
    this.animals = 0;
    layer.begin();
    for (let n = 0; n < grounds.length; n++) {
      const ground = grounds[n]!,
        state = this.states[n]!,
        seed = this.seeds[n]!;
      state.schools = state.fish = state.glints = state.ripples = 0;
      state.visibility = visibility;
      state.nearestM = Infinity;
      const { x: gx, z: gz } = ground.centre;
      if (left <= 0 || Math.hypot(eye.x - gx, eye.z - gz) - ground.radiusM > GROUND_FISH_RANGE_M) continue;
      const spread = groundSpreadM(ground.radiusM);
      if (ground.form === 'pelagic') {
        // A feeding bout on the ground draws the pods in under the birds and up towards the surface.
        let gather = 0,
          bx = 0,
          bz = 0;
        const boils = frame.boils;
        if (boils)
          for (let b = 0; b < boils.length; b++) {
            const boil = boils[b]!;
            if (boil.strength <= gather || Math.hypot(boil.x - gx, boil.z - gz) > ground.radiusM) continue;
            gather = boil.strength;
            bx = boil.x;
            bz = boil.z;
          }
        gather *= 0.8;
        for (let p = 0; p < plan.pods && left > 0; p++) {
          wander(seed, p, groundClock(utc, reduced), ground.radiusM, POD_MS, this.lead);
          // Towards the boil, stopping short of it: each pod keeps its own side of the patch.
          const px = gx + this.lead.dx,
            pz = gz + this.lead.dz;
          const offX = gather * (bx - px) * (1 - 14 / Math.max(14, Math.hypot(bx - px, bz - pz))),
            offZ = gather * (bz - pz) * (1 - 14 / Math.max(14, Math.hypot(bx - px, bz - pz)));
          const cx = px + offX,
            cz = pz + offZ;
          const away = Math.hypot(eye.x - cx, eye.z - cz);
          if (away > GROUND_FISH_RANGE_M + spread) continue;
          const top = samples.take() ? surfaceAt(cx, cz) : 0;
          let shown = 0;
          for (let i = 0; i < plan.perPod && left > 0; i++) {
            const fish = podFish(seed, p, i, utc, ground.radiusM, reduced, this.fish);
            const x = gx + fish.dx + offX,
              z = gz + fish.dz + offZ;
            if (groundAt(x, z) > -(CRUISE_MAX_M + 1.5)) continue;
            if (Math.hypot(x - frame.ship.x, z - frame.ship.z) < HULL_SHY_M) continue;
            const far = Math.hypot(eye.x - x, eye.z - z);
            if (far > GROUND_FISH_RANGE_M) continue;
            const depth = fish.depthM * (1 - 0.5 * gather);
            const lengthM = 2 + 0.9 * boilHash(seed, p * 64 + i, 27);
            if (!layer.fish(x, top, z, fish.headingRad, lengthM, (depth - 0.35) / (CRUISE_MAX_M + 0.5), fish.flash))
              break;
            // From further off the flank is a point of light, not a shape.
            if (fish.flash > 0.2 && far > 40 && layer.glint(x, top, z, 0.3, fish.flash)) state.glints++;
            shown++;
            left--;
          }
          if (shown === 0) continue;
          state.schools++;
          state.fish += shown;
          state.nearestM = Math.min(state.nearestM, away);
        }
      } else {
        for (let s = 0; s < plan.schools && left > 0; s++) {
          const school = reefSchool(seed, s, utc, ground.radiusM, reduced, this.school);
          const x = gx + school.dx,
            z = gz + school.dz;
          if (groundAt(x, z) > -1.5) continue;
          const far = Math.hypot(eye.x - x, eye.z - z);
          if (far > GROUND_FISH_RANGE_M) continue;
          const top = samples.take() ? surfaceAt(x, z) : 0;
          if (!layer.school(x, top, z, school.radiusM, 1 + 97 * boilHash(seed, s, 34))) break;
          left--;
          state.schools++;
          state.nearestM = Math.min(state.nearestM, far);
          for (let k = 0; k < SCHOOL_GLINTS; k++) {
            const glint = schoolGlint(seed, s, k, utc, school.radiusM, school.touch, reduced, this.glint);
            if (layer.glint(x + glint.dx, top, z + glint.dz, 0.16, glint.brightness)) state.glints++;
          }
          if (
            school.touch > 0 &&
            layer.ripple(x, top, z, school.radiusM * (0.3 + 0.7 * school.touch), Math.sin(Math.PI * school.touch))
          )
            state.ripples++;
        }
      }
      this.animals += state.fish + (ground.form === 'school' ? state.schools : 0);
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
      groundClock(utc, reduced),
      frame.drawAllowed,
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
