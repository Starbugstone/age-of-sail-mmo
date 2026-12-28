import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp, type Vec3 } from '@aos/contracts';
import { OrbitAxis } from './orbitFeel';

const FOV = 1.05;
/** An upright phone widens the lens until this much of the deck fits across it, radians. */
const LEAST_ACROSS = 0.75;
const WIDEST = 1.4;
/** Close enough to keep the wheel under his hands, far enough for depth out to the coast. */
const NEAR_M = 0.16;
/** From the planks at his feet to almost straight overhead. */
const LOWEST = -1.25;
const HIGHEST = 1.5;
const GLASS = 4;
/** The top of the bulwark stands about this far below his eye on every hull. */
const RAIL_BELOW_EYE_M = 0.7;
const EASE_SEC = 0.1;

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
  private readonly yawAxis = new OrbitAxis();
  private readonly pitchAxis = new OrbitAxis();
  private glass = 1;
  private glassGoal = 1;
  private lent: { alpha: number; minZ: number } | undefined;
  private readonly eye = new Vector3();

  constructor(private readonly camera: ArcRotateCamera) {}

  /** The last frame was drawn through his eyes. */
  get shown(): boolean {
    return !!this.lent;
  }

  toggle(): void {
    this.wanted = !this.wanted;
    this.grab();
    this.yaw = this.pitch = this.yawAxis.lead = this.pitchAxis.lead = 0;
    this.glass = this.glassGoal = 1;
  }

  grab(): boolean {
    const running = !!(this.yawAxis.velocity || this.pitchAxis.velocity);
    this.yawAxis.velocity = this.pitchAxis.velocity = 0;
    return running;
  }

  /** A drag takes hold of the scene, so it turns less through the glass. */
  look(yawRad: number, pitchRad: number): void {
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

  /** Straight ahead over the bow again. */
  ahead(): void {
    this.grab();
    // The short way round, however often he has turned about.
    this.turn(-Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw)), -this.pitch);
    this.glassGoal = 1;
  }

  step(dtSec: number, reducedMotion: boolean): void {
    if (this.yawAxis.velocity || this.pitchAxis.velocity)
      this.turn(this.yawAxis.glide(dtSec), this.pitchAxis.glide(dtSec));
    this.yawAxis.step(dtSec);
    this.pitchAxis.step(dtSec);
    this.glass = reducedMotion
      ? this.glassGoal
      : this.glass + (this.glassGoal - this.glass) * -Math.expm1(-dtSec / EASE_SEC);
  }

  /** Stand the camera at this point of the hull, once the hull has its pose for the frame. */
  take(hull: TransformNode, eye: Vec3, headingRad: number, aspect: number): void {
    const { camera } = this;
    this.lent ??= { alpha: camera.alpha, minZ: camera.minZ };
    const pitch = this.pitch - this.pitchAxis.lead;
    camera.alpha = -Math.PI / 2 - (headingRad + this.yaw - this.yawAxis.lead);
    camera.beta = Math.PI / 2 + pitch;
    camera.radius = 1;
    camera.minZ = NEAR_M;
    camera.fov = 2 * Math.atan(Math.tan(captainLens(aspect) / 2) / this.glass);
    this.eye.set(eye.x, eye.y, eye.z);
    Vector3.TransformCoordinatesToRef(this.eye, hull.computeWorldMatrix(true), camera.target);
    // An orbit camera stands off its target: put the target one metre ahead of the eye.
    camera.target.x -= Math.cos(camera.alpha) * Math.sin(camera.beta);
    camera.target.y -= Math.cos(camera.beta);
    camera.target.z -= Math.sin(camera.alpha) * Math.sin(camera.beta);
  }

  /**
   * Whether a ray from his eye meets his own ship before the water: it leaves the hull's outline
   * below the top of the rail. A tap on the deck is not a tap on the sea underneath.
   */
  aimsAboard(
    hull: TransformNode,
    eye: Vec3,
    direction: Vector3,
    { lengthM, beamM }: { lengthM: number; beamM: number },
  ): boolean {
    const way = Vector3.TransformNormalToRef(direction, hull.getWorldMatrix().clone().invert(), this.eye);
    const side = (beamM / 2 - Math.sign(way.x) * eye.x) / Math.max(1e-6, Math.abs(way.x));
    const end = (lengthM / 2 - Math.sign(way.z) * eye.z) / Math.max(1e-6, Math.abs(way.z));
    return Math.min(side, end) * way.y < -RAIL_BELOW_EYE_M;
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
    const pitch = clamp(this.pitch + pitchRad, LOWEST, HIGHEST);
    this.pitchAxis.push(pitch - this.pitch);
    this.pitch = pitch;
  }
}
