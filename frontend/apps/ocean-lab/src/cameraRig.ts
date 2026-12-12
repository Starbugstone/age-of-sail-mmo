import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { clamp } from '@aos/contracts';

const CLOSE_RADIUS_M = 38;
const FAR_RADIUS_M = 650;
const RADIUS_RATIO = FAR_RADIUS_M / CLOSE_RADIUS_M;

/**
 * One continuous zoom from close chase to elevated tactical view (concept art: close, medium, far
 * are one camera). Follows the logical horizontal position, ignores hull pitch/roll so the horizon
 * stays stable, and only lightly follows heave.
 */
export class CameraRig {
  readonly camera: ArcRotateCamera;
  /** 0 = close chase, 1 = far tactical. */
  zoom = 0.22;
  /** User orbit offset around the ship, radians. */
  orbitOffset = 0;
  reducedMotion = false;
  private readonly target = new Vector3();
  private heave = 0;
  private snapNext = true;
  private boardingFocus = 0;
  private rail = 1;
  private portraitTrack = 0;

  constructor(scene: Scene, canvas: HTMLCanvasElement) {
    this.camera = new ArcRotateCamera('lab-camera', 0, 1.2, 120, Vector3.Zero(), scene);
    this.camera.minZ = 2; // Retain centimetre-scale depth separation at the middle harbour LOD.
    this.camera.maxZ = 30000;
    this.camera.fov = 0.8;
    // Keep the lab's own follow and pointer controls.
    this.camera.inputs.clear();

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom = clamp(this.zoom + e.deltaY * 0.0008, 0, 1);
      },
      { passive: false },
    );
  }

  pinchZoom(factor: number): void {
    this.zoom = clamp(this.zoom + Math.log(factor) / Math.log(RADIUS_RATIO), 0, 1);
  }

  private get aspect() {
    return this.camera.getEngine().getAspectRatio(this.camera);
  }

  trackingBearing(dx: number, dz: number) {
    const range = Math.max(1, Math.hypot(dx, dz));
    const offset = Math.min(1.38, Math.atan2(39, range) + 0.22);
    if (this.aspect >= 1) return Math.atan2(dx, dz) - offset;
    // Allow room for the second hull within the narrower horizontal field of view.
    const span = Math.tan(this.camera.fov / 2) * this.aspect;
    const separation = 0.7 * span * (1 + this.camera.radius / range);
    return Math.atan2(dx, dz) - Math.min(offset, separation);
  }

  update(
    dtSec: number,
    shipX: number,
    shipZ: number,
    headingRad: number,
    heaveM: number,
    watchBearing?: number,
    boardSide?: number,
  ): void {
    const z = this.zoom;
    const radius = CLOSE_RADIUS_M * RADIUS_RATIO ** z;
    const chase = 1 - clamp(z / 0.32, 0, 1);
    const lowAngle = chase * chase * (3 - 2 * chase);
    const beta = 1.36 - 0.08 * z + 0.16 * lowAngle;
    const lift = 6.5 + 32.5 * z - (1.1 + 16 * z) * lowAngle;

    this.heave += (heaveM - this.heave) * (1 - Math.exp(-dtSec / (this.reducedMotion ? 3 : 1.2)));
    this.target.set(shipX, lift + this.heave * (this.reducedMotion ? 0.1 : 0.35), shipZ);

    // Behind the ship: camera offset = -forward. ArcRotate position = (cos α sin β, cos β, sin α sin β).
    const behind = Math.atan2(-Math.cos(headingRad), -Math.sin(headingRad));
    const desiredAlpha = watchBearing === undefined ? behind + this.orbitOffset : -Math.PI / 2 - watchBearing;
    const boarding = !!boardSide && !this.reducedMotion;
    if (boardSide) this.rail = boardSide;
    this.boardingFocus += (Number(boarding) - this.boardingFocus) * (this.snapNext ? 1 : 1 - Math.exp(-dtSec * 1.65));
    const focus = this.boardingFocus;
    const turn = this.snapNext ? 1 : 1 - Math.exp(-dtSec / (this.reducedMotion ? 2.5 : 0.75));
    const portrait = watchBearing !== undefined && this.aspect < 1;
    this.portraitTrack += (Number(portrait) - this.portraitTrack) * turn;
    this.snapNext = false;
    let d = desiredAlpha - this.camera.alpha;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.camera.alpha += d * turn;
    this.camera.beta = beta;
    this.camera.radius = radius;
    if (this.portraitTrack > 0.001) {
      // Pan to leave the player left of centre and the enemy colours below the phone HUD.
      const shift = this.portraitTrack * radius * Math.tan(this.camera.fov / 2) * this.aspect * 0.34;
      this.target.x -= Math.sin(this.camera.alpha) * shift;
      this.target.z += Math.cos(this.camera.alpha) * shift;
      this.target.y += this.portraitTrack * 6;
    }
    if (focus > 0.001) {
      // Stay in the sailing camera and ease above the joined rails. Preserve the helm and user zoom.
      const centre = behind - this.rail * 0.04;
      this.camera.alpha +=
        Math.atan2(Math.sin(centre - this.camera.alpha), Math.cos(centre - this.camera.alpha)) * focus;
      this.camera.beta += (0.65 - beta) * focus;
      this.camera.radius += (Math.min(radius, this.aspect < 1 ? 29 : 20) - radius) * focus;
      this.target.x += (shipX + this.rail * 5.45 * Math.cos(headingRad) - this.target.x) * focus;
      this.target.z += (shipZ - this.rail * 5.45 * Math.sin(headingRad) - this.target.z) * focus;
      this.target.y += ((this.aspect < 1 ? 5 : 3.7) - this.target.y) * focus;
    }
    this.camera.target.copyFrom(this.target);
  }

  /** Jump straight to the follow position on the next update (teleport, reset, test step). */
  snap(): void {
    this.snapNext = true;
  }

  get focus(): Vector3 {
    return this.target;
  }
}
