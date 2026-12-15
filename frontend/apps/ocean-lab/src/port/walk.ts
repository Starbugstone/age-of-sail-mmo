import streets from '@shared/data/captain/streets.json';
import { angleDelta, type Vec2 } from '@aos/contracts';
import { berth, manualStep, nearbyStop, validPortPosition, walkRoute, type Stop, type StreetPlan } from './paths';

const left = ['ArrowLeft', 'KeyA'],
  right = ['ArrowRight', 'KeyD'],
  up = ['ArrowUp', 'KeyW'],
  down = ['ArrowDown', 'KeyS'];
export const walkKeys = new Set([...left, ...right, ...up, ...down, 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyR']);

export class Walk {
  p: Vec2;
  heading = 0;
  route: Vec2[] = [];
  destination?: Stop;
  speed = 0;
  keys = new Set<string>();

  constructor(
    saved: Vec2 | null,
    private readonly streets?: StreetPlan,
  ) {
    this.p = validPortPosition(saved, streets) ? { x: saved.x, z: saved.z } : { x: berth.x, z: berth.z };
  }

  cancel() {
    this.route = [];
    this.destination = undefined;
    this.speed = 0;
    this.keys.clear();
  }

  walkTo(p: Vec2, stop?: Stop) {
    this.cancel();
    this.route = walkRoute(this.p, { x: p.x, z: p.z }, this.streets);
    if (this.route.length) this.destination = stop;
  }

  step(dt: number, yaw: number): Stop | undefined {
    const held = (keys: string[]) => Number(keys.some((key) => this.keys.has(key)));
    const f = held(up) - held(down),
      r = held(right) - held(left);
    const previous = this.p;
    let arrived: Stop | undefined;
    if (f || r) {
      this.route = [];
      this.destination = undefined;
      const speed = ((held(['ShiftLeft', 'ShiftRight']) ? streets.runSpeed : 2.35) * dt) / Math.hypot(f, r);
      this.p = manualStep(
        this.p,
        (Math.sin(yaw) * f + Math.cos(yaw) * r) * speed,
        (Math.cos(yaw) * f - Math.sin(yaw) * r) * speed,
        this.streets,
      );
    } else if (this.route.length) {
      const target = this.route[0]!;
      const dx = target.x - this.p.x,
        dz = target.z - this.p.z;
      const distance = Math.hypot(dx, dz),
        step = dt * 4.6;
      if (distance <= step) {
        this.p = target;
        this.route.shift();
        if (!this.route.length) {
          arrived = this.destination;
          this.destination = undefined;
        }
      } else {
        this.p = { x: this.p.x + (dx / distance) * step, z: this.p.z + (dz / distance) * step };
      }
    }
    const dx = this.p.x - previous.x,
      dz = this.p.z - previous.z;
    this.speed = dt > 0 ? Math.hypot(dx, dz) / dt : 0;
    if (this.speed > 0) this.heading += angleDelta(this.heading, Math.atan2(dx, dz)) * (1 - Math.exp(-dt * 18));
    return arrived && nearbyStop(this.p, this.streets)?.id === arrived.id ? arrived : undefined;
  }
}
