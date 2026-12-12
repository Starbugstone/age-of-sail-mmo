import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Ray } from '@babylonjs/core/Culling/ray';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type Vec2 } from '@aos/contracts';
import { berth } from './paths';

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

  constructor(
    private readonly scene: Scene,
    private readonly canvas: HTMLCanvasElement,
  ) {
    this.camera = new FreeCamera('Quay camera', new Vector3(0, 3, -7.3), scene);
    this.camera.minZ = 0.045;
    this.camera.maxZ = 30000;
    scene.activeCamera = this.camera;
  }

  orbit(dx: number, dy: number) {
    this.yaw += dx * 0.006;
    this.pitch = clamp(this.pitch + dy * 0.005, -0.07, 1.1);
  }

  adjust(delta: number) {
    this.zoom = clamp(this.zoom + delta, 2.4, 8);
  }

  pick(x: number, y: number): Vec2 | null {
    const ray = this.scene.createPickingRay(x, y, null, this.camera);
    const distance = ray.intersectsPlane(this.ground);
    if (distance === null || distance > 60) return null;
    return { x: ray.origin.x + distance * ray.direction.x, z: ray.origin.z + distance * ray.direction.z };
  }

  follow(p: Vec2, editing: boolean, dt: number, reducedMotion: boolean) {
    const { camera, ray } = this;
    if (editing) {
      const phone = this.canvas.clientWidth <= 680;
      camera.fov = 0.78;
      const distance = phone ? 5.1 : 3.1;
      const x = phone
        ? 0
        : (distance * 0.3 * Math.tan(camera.fov / 2) * this.canvas.clientWidth) / this.canvas.clientHeight;
      const y = phone ? 0.035 : 0.94;
      camera.position.set(x, y + (phone ? 1.82 : 0.22), berth.z - distance);
      camera.setTarget(this.eye.set(x, y, berth.z));
      this.changed = true;
      return;
    }
    camera.fov = 0.9;
    const c = Math.cos(this.pitch);
    const direction = this.eye.set(-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c);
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
      const hit = this.scene.pickWithRay(ray, (mesh) => mesh.name === 'Velastra • old town');
      const clearance = hit?.hit ? hit.distance - 0.18 : this.zoom;
      const seaLimit = direction.z < 0 ? (-8.7 - p.z) / direction.z : this.zoom;
      this.reach = clamp(Math.min(clearance, seaLimit), 0.32, this.zoom);
      this.changed = false;
    }
    const previous = Vector3.Distance(ray.origin, camera.position);
    const distance =
      reducedMotion || previous >= this.reach ? this.reach : this.reach - (this.reach - previous) * Math.exp(-dt * 8);
    direction.scaleAndAddToRef(distance, camera.position.copyFrom(ray.origin));
    camera.setTarget(ray.origin);
    return distance;
  }
}
