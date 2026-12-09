import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { clamp } from '@aos/contracts';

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
  private dragging = false;
  private lastX = 0;
  private snapNext = true;

  constructor(scene: Scene, canvas: HTMLCanvasElement) {
    this.camera = new ArcRotateCamera('lab-camera', 0, 1.2, 120, Vector3.Zero(), scene);
    this.camera.minZ = 0.5;
    this.camera.maxZ = 30000;
    this.camera.fov = 0.8;
    // Inputs are handled here so the rig stays in control of follow behaviour.
    this.camera.inputs.clear();

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom = clamp(this.zoom + e.deltaY * 0.0008, 0, 1);
      },
      { passive: false },
    );
    canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointerup', (e) => {
      this.dragging = false;
      canvas.releasePointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.orbitOffset -= (e.clientX - this.lastX) * 0.005;
      this.lastX = e.clientX;
    });
  }

  update(dtSec: number, shipX: number, shipZ: number, headingRad: number, heaveM: number): void {
    const z = this.zoom;
    const radius = 38 * Math.pow(650 / 38, z); // 38 m … 650 m, exponential feels linear
    // Concept art keeps the horizon in the upper fifth at every zoom: elevation ≈ 12° close to ≈ 17° far.
    const beta = 1.36 - 0.08 * z;
    // Close in, aim nearer the deck so the stern and waterline sit above the helm bar (concept close zoom).
    const lift = 6.5 + 32.5 * z;

    this.heave += (heaveM - this.heave) * (1 - Math.exp(-dtSec / (this.reducedMotion ? 3 : 1.2)));
    const follow = 1 - Math.exp(-dtSec / 0.15);
    this.target.x += (shipX - this.target.x) * follow;
    this.target.z += (shipZ - this.target.z) * follow;
    this.target.y = lift + this.heave * (this.reducedMotion ? 0.1 : 0.35);
    if (this.snapNext || Math.abs(shipX - this.target.x) > 200 || Math.abs(shipZ - this.target.z) > 200) {
      this.target.set(shipX, this.target.y, shipZ); // first frame, teleport or reset: snap
    }

    // Behind the ship: camera offset = -forward. ArcRotate position = (cos α sin β, cos β, sin α sin β).
    const behind = Math.atan2(-Math.cos(headingRad), -Math.sin(headingRad));
    const desiredAlpha = behind + this.orbitOffset;
    const turn = this.snapNext ? 1 : 1 - Math.exp(-dtSec / (this.reducedMotion ? 2.5 : 1.1));
    this.snapNext = false;
    let d = desiredAlpha - this.camera.alpha;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.camera.alpha += d * turn;
    this.camera.beta = beta;
    this.camera.radius = radius;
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
