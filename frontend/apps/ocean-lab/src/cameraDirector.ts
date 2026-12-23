import { angleDelta, clamp } from '@aos/contracts';

/** The controls a move turns: the captain's own, so letting go leaves the view exactly where it is. */
export interface Steerable {
  readonly alpha: number;
  readonly orbitOffset: number;
  readonly zoom: number;
  readonly tilt: number;
  readonly reducedMotion: boolean;
  /** Turn, zoom and tilt by these amounts, now. */
  nudge(yawRad: number, zoom: number, tiltRad: number): void;
}

/** Where a move ends. What it leaves out stays as the captain has it. */
export interface Shot {
  /** The world bearing to look along, or the orbit round the ship. */
  bearing?: number;
  orbit?: number;
  zoom?: number;
  tilt?: number;
  seconds: number;
}

const smoother = (t: number) => t * t * t * (t * (6 * t - 15) + 10);

/**
 * Gentle camera moves for the moments that call for one: a port ahead, a berth, a haul of nets.
 * Each scene moves the view once. Any touch of the view by the captain ends the move where it is,
 * and nothing moves again until the scene changes. Reduced motion has no moves.
 */
export class CameraDirector {
  /** The scene now, '' for plain sailing. */
  scene = '';
  private shot: Shot | undefined;
  private elapsed = 0;
  /** The view before the first move, to go back to when the scenes end. */
  private home: { orbit: number; zoom: number; tilt: number } | undefined;

  constructor(private readonly rig: Steerable) {}

  get moving(): boolean {
    return !!this.shot;
  }
  /** The view stands where a scene put it, and the captain has not touched it since. */
  get framing(): boolean {
    return !!this.scene && !!this.home;
  }

  /** Enter a scene, or '' to go home. `compose` is asked for a shot only when the scene changes. */
  direct(scene: string, compose?: () => Shot | undefined, homeSeconds = 2.6): void {
    if (scene === this.scene) return;
    this.scene = scene;
    this.elapsed = 0;
    const { rig } = this;
    if (rig.reducedMotion) return;
    if (scene) {
      this.shot = compose?.();
      if (this.shot) this.home ??= { orbit: rig.orbitOffset, zoom: rig.zoom, tilt: rig.tilt };
      return;
    }
    this.shot = this.home && { ...this.home, seconds: homeSeconds };
    this.home = undefined;
  }

  /** One move the captain asked for. Under reduced motion the view is simply there. */
  play(shot: Shot): void {
    this.home = undefined;
    this.elapsed = 0;
    this.shot = this.rig.reducedMotion ? { ...shot, seconds: Number.MIN_VALUE } : shot;
  }

  /** The captain took the view. */
  yield(): void {
    this.shot = undefined;
    this.home = undefined;
  }

  /** Ease along the shot. The path depends on time alone, whatever the frame rate. */
  step(dtSec: number): void {
    const { shot, rig } = this;
    if (!shot || dtSec <= 0) return;
    const before = smoother(clamp(this.elapsed / shot.seconds, 0, 1));
    this.elapsed += dtSec;
    const after = smoother(clamp(this.elapsed / shot.seconds, 0, 1));
    // The share of what is left, so a target that drifts with the ship is still met at the end.
    const share = before < 1 ? (after - before) / (1 - before) : 1;
    let yaw = 0;
    if (shot.bearing !== undefined) yaw = angleDelta(rig.alpha, -Math.PI / 2 - shot.bearing);
    else if (shot.orbit !== undefined) yaw = angleDelta(rig.orbitOffset, shot.orbit);
    rig.nudge(
      yaw * share,
      shot.zoom === undefined ? 0 : (shot.zoom - rig.zoom) * share,
      shot.tilt === undefined ? 0 : (shot.tilt - rig.tilt) * share,
    );
    if (this.elapsed >= shot.seconds) this.shot = undefined;
  }
}
