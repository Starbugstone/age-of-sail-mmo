import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { angleDelta, clamp, type Vec3 } from '@aos/contracts';
import { OrbitAxis } from './orbitFeel';

const FOV = 1.05;
/** An upright phone widens the lens until this much of the deck fits across it, radians. */
const LEAST_ACROSS = 0.75;
const WIDEST = 1.4;
/** A very wide screen narrows it again: more than this across would cut into the wheel, radians. */
const MOST_ACROSS = 1.9;
/** Close enough to keep the wheel whole when she pitches in a storm, far enough for depth out to the coast. */
const NEAR_M = 0.08;
/** Almost straight overhead. */
const HIGHEST = 1.5;
const GLASS = 4;
/** His eyes stand this far before the middle of his head and turn about it. His own neck stays behind them, also when he leans. */
export const FACE_M = 0.14;
/** His neck leans with her masts. He puts his face out by this share of their slope, to keep looking past it. */
const LEAN_OUT_M = 0.3;
/** With less than this left of a turn the picture stands still to the eye, radians. */
const TURNED = 0.02;
const EASE_SEC = 0.1;
/** The mast stands straight ahead of the wheel: he looks past it by this much, radians. */
const PAST_MAST = 0.28;
/** Turning back to the bow takes about three times this long. */
const TURN_SEC = 0.13;

/** The lens for this shape of screen, radians from top to bottom, before the glass is raised. */
export function captainLens(aspect: number): number {
  const upright = (across: number) => 2 * Math.atan(Math.tan(across / 2) / Math.max(0.1, aspect));
  return Math.min(clamp(upright(LEAST_ACROSS), FOV, WIDEST), upright(MOST_ACROSS));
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
    const running = (this.turning && this.astray > TURNED) || !!(this.yawAxis.velocity || this.pitchAxis.velocity);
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

  /** The picture ends straight below his eyes, however tall the screen: behind that is his own neck. */
  private get lowest(): number {
    return (this.lens - Math.PI) / 2;
  }

  /** Ahead past the mast, on the side the boom leaves open. */
  private get clear(): number {
    return Math.sign(this.windRad) * PAST_MAST;
  }

  /** How far he looks from the view ahead. */
  private get astray(): number {
    return Math.abs(this.clear - this.yaw) + Math.abs(this.pitch);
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
      this.turning = this.astray > 1e-4;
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
    this.lens = captainLens(aspect);
    // A phone turned upright sees further down than it did a moment ago.
    this.pitch = Math.max(this.pitch, this.lowest);
    const pitch = Math.max(this.pitch - this.pitchAxis.lead, this.lowest);
    const yaw = this.yaw - this.yawAxis.lead;
    const bearing = headingRad + yaw;
    camera.alpha = -Math.PI / 2 - bearing;
    camera.beta = Math.PI / 2 + pitch;
    camera.radius = 1;
    camera.minZ = NEAR_M;
    camera.fov = 2 * Math.atan(Math.tan(this.lens / 2) / this.glass);
    const world = hull.computeWorldMatrix(true);
    const { m } = world;
    const away = -(m[4]! * Math.sin(bearing) + m[6]! * Math.cos(bearing));
    const face = FACE_M + LEAN_OUT_M * Math.max(0, away);
    this.eye.set(head.x + face * Math.sin(yaw), head.y, head.z + face * Math.cos(yaw));
    Vector3.TransformCoordinatesToRef(this.eye, world, camera.target);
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
    const pitch = clamp(this.pitch + pitchRad, this.lowest, HIGHEST);
    this.pitchAxis.push(pitch - this.pitch);
    this.pitch = pitch;
  }
}
