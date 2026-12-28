import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { angleDelta, clamp, type Vec3 } from '@aos/contracts';
import { OrbitAxis } from './orbitFeel';

const FOV = 1.05;
/** An upright phone widens the lens until this much of the deck fits across it, radians. */
const LEAST_ACROSS = 0.75;
const WIDEST = 1.4;
/** Close enough to keep the wheel under his hands, far enough for depth out to the coast. */
const NEAR_M = 0.16;
/** Almost straight overhead. */
const HIGHEST = 1.5;
const GLASS = 4;
/** His eyes stand this far before the middle of his head and turn about it. His own neck stays behind them, also when he leans. */
export const FACE_M = 0.14;
const EASE_SEC = 0.1;
/** The mast stands straight ahead of the wheel: he looks past it by this much, radians. */
const PAST_MAST = 0.28;
/** Turning back to the bow takes about three times this long. */
const TURN_SEC = 0.13;

/** The lens for this shape of screen, radians from top to bottom, before the glass is raised. */
export function captainLens(aspect: number): number {
  return clamp(2 * Math.atan(Math.tan(LEAST_ACROSS / 2) / Math.max(0.1, aspect)), FOV, WIDEST);
}

/**
 * The view from the captain's own eyes at the helm. It borrows the sailing camera for the frame,
 * after that camera has moved, and gives it back untouched. The eye rides the hull as drawn, so
 * the deck stays under it, while the horizon stays level: only the ship rolls.
 */
export class CaptainView {
  /** The captain asked for this view. A fight or a berth may still show another. */
  wanted = false;
  /** Where he looks, radians: from the bow towards starboard, and up from the horizon. */
  yaw = 0;
  pitch = 0;
  /** Where the wind comes from, radians from the bow to starboard. The boom swings to the other side. */
  windRad = 0;
  private turning = false;
  private readonly yawAxis = new OrbitAxis();
  private readonly pitchAxis = new OrbitAxis();
  private lens = FOV;
  private glass = 1;
  private glassGoal = 1;
  private lent: { alpha: number; minZ: number } | undefined;
  private readonly eye = new Vector3();

  constructor(private readonly camera: ArcRotateCamera) {}

  /** The last frame was drawn through his eyes. */
  get shown(): boolean {
    return !!this.lent;
  }

  /** Where the sailing camera itself looks from, also while he borrows it. */
  get outsideAlpha(): number {
    return this.lent?.alpha ?? this.camera.alpha;
  }

  toggle(): void {
    this.wanted = !this.wanted;
    this.grab();
    this.yaw = this.clear;
    this.pitch = this.yawAxis.lead = this.pitchAxis.lead = 0;
    this.glass = this.glassGoal = 1;
  }

  grab(): boolean {
    const running = this.turning || !!(this.yawAxis.velocity || this.pitchAxis.velocity);
    this.yawAxis.velocity = this.pitchAxis.velocity = 0;
    this.turning = false;
    return running;
  }

  /** A drag takes hold of the scene, so it turns less through the glass. */
  look(yawRad: number, pitchRad: number): void {
    this.turning = false;
    this.turn(yawRad / this.glass, pitchRad / this.glass);
  }

  fling(yawRadS: number, pitchRadS: number): void {
    this.yawAxis.velocity = yawRadS / this.glass;
    this.pitchAxis.velocity = pitchRadS / this.glass;
  }

  /** Raise the glass to his eye: 1 is the naked eye. */
  magnify(factor: number): void {
    if (Number.isFinite(factor) && factor > 0) this.glassGoal = clamp(this.glassGoal * factor, 1, GLASS);
  }

  /** Ahead past the mast, on the side the boom leaves open. */
  private get clear(): number {
    return Math.sign(this.windRad) * PAST_MAST;
  }

  /** Back to the view ahead. */
  ahead(): void {
    this.grab();
    // From where the picture stands, the short way round, however often he has turned about.
    this.yaw = this.clear + angleDelta(this.clear, this.yaw - this.yawAxis.lead);
    this.pitch -= this.pitchAxis.lead;
    this.yawAxis.lead = this.pitchAxis.lead = 0;
    this.turning = true;
    this.glassGoal = 1;
  }

  step(dtSec: number, reducedMotion: boolean): void {
    if (this.yawAxis.velocity || this.pitchAxis.velocity)
      this.turn(this.yawAxis.glide(dtSec), this.pitchAxis.glide(dtSec));
    if (this.turning) {
      const share = reducedMotion ? 1 : -Math.expm1(-dtSec / TURN_SEC);
      this.yaw += (this.clear - this.yaw) * share;
      this.pitch -= this.pitch * share;
      this.turning = Math.abs(this.clear - this.yaw) + Math.abs(this.pitch) > 1e-4;
    }
    this.yawAxis.step(dtSec);
    this.pitchAxis.step(dtSec);
    this.glass = reducedMotion
      ? this.glassGoal
      : this.glass + (this.glassGoal - this.glass) * -Math.expm1(-dtSec / EASE_SEC);
  }

  /** Stand the camera at the wheel, once the hull has its pose for the frame. */
  take(hull: TransformNode, head: Vec3, headingRad: number, aspect: number): void {
    const { camera } = this;
    this.lent ??= { alpha: camera.alpha, minZ: camera.minZ };
    const pitch = this.pitch - this.pitchAxis.lead;
    const yaw = this.yaw - this.yawAxis.lead;
    camera.alpha = -Math.PI / 2 - (headingRad + yaw);
    camera.beta = Math.PI / 2 + pitch;
    camera.radius = 1;
    camera.minZ = NEAR_M;
    this.lens = captainLens(aspect);
    camera.fov = 2 * Math.atan(Math.tan(this.lens / 2) / this.glass);
    this.eye.set(head.x + FACE_M * Math.sin(yaw), head.y, head.z + FACE_M * Math.cos(yaw));
    Vector3.TransformCoordinatesToRef(this.eye, hull.computeWorldMatrix(true), camera.target);
    // An orbit camera stands off its target: put the target one metre ahead of the eye.
    camera.target.x -= Math.cos(camera.alpha) * Math.sin(camera.beta);
    camera.target.y -= Math.cos(camera.beta);
    camera.target.z -= Math.sin(camera.alpha) * Math.sin(camera.beta);
  }

  /** Before the sailing camera moves again: hand it back as it was. It sets the rest each frame. */
  giveBack(): void {
    if (!this.lent) return;
    this.camera.alpha = this.lent.alpha;
    this.camera.minZ = this.lent.minZ;
    this.lent = undefined;
  }

  private turn(yawRad: number, pitchRad: number): void {
    this.yaw += yawRad;
    this.yawAxis.push(yawRad);
    // The picture ends straight below his eyes, however tall the screen: behind that is his own neck.
    const pitch = clamp(this.pitch + pitchRad, (this.lens - Math.PI) / 2, HIGHEST);
    this.pitchAxis.push(pitch - this.pitch);
    this.pitch = pitch;
  }
}
