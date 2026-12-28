import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Ray } from '@babylonjs/core/Culling/ray';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { angleDelta, clamp, smooth, type Vec2 } from '@aos/contracts';
import type { Destination } from './meetings';
import { berth } from './paths';

const walkFov = 0.9;
const lowestArm = -0.07;
/** The first look at a town comes down from the height of the yards to the captain's shoulder. */
const landingSec = 3.2;

/** Wardrobe insets in CSS pixels, measured when the panel changes size. */
export interface CaptainPreview {
  portrait: boolean;
  right: number;
  bottom: number;
}

export class PortCamera {
  readonly camera: FreeCamera;
  yaw = 0;
  pitch = 0.14;
  zoom = 4.5;
  private reach = this.zoom;
  private readonly ground = new Plane(0, 1, 0, 0);
  private readonly ray = new Ray(new Vector3(), new Vector3());
  private readonly eye = new Vector3();
  private changed = true;
  private portraitProgress = 0;
  /** What is left of the landing: 1 aloft, 0 on the quay. */
  private aloft = 0;
  private hurried = false;
  private side = 1;
  private readonly flight = new Vector3();

  constructor(
    private readonly scene: Scene,
    private readonly canvas: Pick<HTMLCanvasElement, 'clientWidth' | 'clientHeight'>,
  ) {
    this.camera = new FreeCamera('Quay camera', new Vector3(0, 3, -7.3), scene);
    this.camera.minZ = 0.045;
    this.camera.maxZ = 30000;
    scene.activeCamera = this.camera;
  }

  /** Start aloft over the quay on one side of the gangway. */
  land(side: number) {
    this.aloft = 1;
    this.hurried = false;
    this.side = Math.sign(side) || 1;
  }

  /** The captain has somewhere to be: finish the landing at a run. */
  hurry() {
    this.hurried = true;
  }

  private descend(dt: number, aim: Vector3) {
    if (!this.aloft) return;
    this.aloft = Math.max(0, this.aloft - (dt * (this.hurried ? 5 : 1)) / landingSec);
    const t = this.aloft;
    // Level at both ends, so that it starts from rest and hands over without a jolt.
    const e = t * t * t * (t * (6 * t - 15) + 10);
    const { position } = this.camera;
    const low = 4 * e * (1 - e);
    // An arc along the edge of the quay, clear of the ship on one side and the houses on the other.
    this.flight.set(this.side * 17, 9.5, -7.4);
    Vector3.LerpToRef(position, this.flight, e, position);
    position.x += this.side * 2.4 * low;
    position.y -= 1.1 * low;
    this.flight.set(-this.side * 3, 4.6, 16);
    Vector3.LerpToRef(aim, this.flight, Math.min(1, 1.25 * e), aim);
  }

  orbit(dx: number, dy: number) {
    this.hurry();
    this.yaw += dx * 0.006;
    this.pitch = clamp(this.pitch + dy * 0.005, -0.48, 1.1);
  }

  adjust(delta: number) {
    this.zoom = clamp(this.zoom + delta, 2.4, 8);
  }

  trackingHeading(p: Vec2, heading: number, stop?: Destination) {
    if (!stop || stop.id === 'board' || stop.id === 'chapel') return heading;
    const distance = Math.hypot(stop.x - p.x, stop.z - p.z);
    if (distance >= 6) return heading;

    // All attendants stand to the right of their stop. Look across the counter,
    // turning in towards the attendant when a narrow or close view would crop them.
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    const halfWidth = this.zoom * Math.tan(walkFov / 2) * aspect;
    const side = stop.id === 'meeting' ? 0 : clamp(1.3 - halfWidth, -0.35, 0.56);
    const turn = clamp(angleDelta(heading, side), -1.3, 1.3);
    const t = Math.min(1, (6 - distance) / 4);
    const target = heading + turn * t * t * (3 - 2 * t);
    // A bend in the last street can coincide with the turn towards the counter.
    return this.yaw + clamp(angleDelta(this.yaw, target), -0.65, 0.65);
  }

  pick(x: number, y: number): Vec2 | null {
    const ray = this.scene.createPickingRay(x, y, null, this.camera);
    const distance = ray.intersectsPlane(this.ground);
    if (distance === null || distance > 60) return null;
    return { x: ray.origin.x + distance * ray.direction.x, z: ray.origin.z + distance * ray.direction.z };
  }

  private frameCaptain({ portrait, right, bottom }: CaptainPreview, dt: number, reducedMotion: boolean) {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    const step = dt / 0.32;
    const progress = reducedMotion ? Number(portrait) : clamp(this.portraitProgress + (portrait ? step : -step), 0, 1);
    this.portraitProgress = progress;
    const t = smooth(progress);
    const stacked = bottom > 0;
    const visibleHeight = Math.max(1, height - bottom);
    const fullDistance = stacked ? 5.1 : 3.1;
    // Reserve 2.25 m above a bottom sheet, including clearance for the turning boots.
    const fullHeight = stacked ? (2.25 * height) / visibleHeight : 2 * fullDistance * Math.tan(0.78 / 2);
    // Fit the turned brim and shoulders into the unobscured part of the canvas.
    // Hold the portrait lens back from the face to limit perspective distortion.
    const scale = Math.max(0.66 / visibleHeight, 0.68 / Math.max(1, width - right));
    const span = fullHeight * (1 - t) + height * scale * t;
    const distance = fullDistance * (1 - t) + 1.8 * t;
    this.camera.fov = 2 * Math.atan(span / (2 * distance));
    const fullOffset = stacked ? 0 : Math.max(0.15 * width, right / 2);
    const x = (fullOffset * span * (1 - t)) / height;
    const fullEye = stacked ? 1.855 : 1.16;
    const y = fullEye * (1 - t) + 1.62 * t;
    this.camera.position.set(x, y, berth.z - distance);
    // Aim halfway up the figure, shifting the lens as the portrait takes over.
    const shift = (0.5 * span) / height;
    const tilt = ((fullEye - 0.94) * span * (1 - t)) / fullHeight;
    this.camera.setTarget(this.eye.set(x + right * shift * t, y - tilt - bottom * shift, berth.z));
  }

  follow(p: Vec2, preview: CaptainPreview | null, dt: number, reducedMotion: boolean) {
    const { camera, ray } = this;
    if (preview) {
      this.aloft = 0;
      this.frameCaptain(preview, dt, reducedMotion);
      this.changed = true;
      return;
    }
    this.portraitProgress = 0;
    const reset = this.changed;
    camera.fov = walkFov;
    // Let a captain look up a tall tower. Once the arm is near the paving
    // tilt the lens, keeping the collision ray and the camera above ground.
    const arm = Math.max(lowestArm, this.pitch);
    const c = Math.cos(arm);
    const direction = this.eye.set(-Math.sin(this.yaw) * c, Math.sin(arm), -Math.cos(this.yaw) * c);
    const targetY = 1.27;
    if (
      this.changed ||
      ray.origin.x !== p.x ||
      ray.origin.z !== p.z ||
      ray.length !== this.zoom ||
      !direction.equals(ray.direction)
    ) {
      ray.origin.set(p.x, targetY, p.z);
      ray.direction.copyFrom(direction);
      ray.length = this.zoom;
      // Both edges of the picture need room beside a wall, not the middle alone.
      let clearance = this.zoom;
      for (const lean of [0, -0.09, 0.09]) {
        ray.direction.set(
          direction.x + lean * Math.cos(this.yaw),
          direction.y,
          direction.z - lean * Math.sin(this.yaw),
        );
        const hit = this.scene.pickWithRay(ray, (mesh) => mesh.name === 'Velastra • old town');
        if (hit?.hit) clearance = Math.min(clearance, hit.distance - 0.18);
      }
      ray.direction.copyFrom(direction);
      const seaLimit = direction.z < 0 ? (-8.7 - p.z) / direction.z : this.zoom;
      this.reach = clamp(Math.min(clearance, seaLimit), 0.32, this.zoom);
      this.changed = false;
    }
    const previous = this.aloft ? this.reach : Vector3.Distance(ray.origin, camera.position);
    const distance =
      reset || reducedMotion || previous >= this.reach
        ? this.reach
        : this.reach - (this.reach - previous) * Math.exp(-dt * 8);
    direction.scaleAndAddToRef(distance, camera.position.copyFrom(ray.origin));
    const aim = this.eye.copyFrom(ray.origin);
    if (this.pitch < arm) aim.y += distance * c * (Math.tan(arm) - Math.tan(this.pitch));
    this.descend(dt, aim);
    camera.setTarget(aim);
    return distance;
  }
}
