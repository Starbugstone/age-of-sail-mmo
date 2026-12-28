import streets from '@shared/data/captain/streets.json';
import { angleDelta, type Vec2 } from '@aos/contracts';
import { berth, manualStep, nearbyStop, validPortPosition, walkRoute, type StreetPlan } from './paths';
import { nearMeeting, type Destination } from './meetings';

const left = ['ArrowLeft', 'KeyA'],
  right = ['ArrowRight', 'KeyD'],
  up = ['ArrowUp', 'KeyW'],
  down = ['ArrowDown', 'KeyS'];
export const walkKeys = new Set([...left, ...right, ...up, ...down, 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyR']);
export const walkSpeed = 1.5,
  routeSpeed = 4.6;
const acceleration = 17;

export class Walk {
  p: Vec2;
  heading = 0;
  route: Vec2[] = [];
  destination?: Destination;
  speed = 0;
  turning = 0;
  private velocity = 0;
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
    this.turning = 0;
    this.velocity = 0;
    this.keys.clear();
  }

  walkTo(p: Vec2, stop?: Destination) {
    this.cancel();
    this.route = walkRoute(this.p, { x: p.x, z: p.z }, this.streets);
    if (this.route.length) this.destination = stop;
  }

  /** Be there now: the captain has seen the walk before. */
  arrive(): Destination | undefined {
    const stop = this.destination;
    const end = this.route.at(-1);
    this.cancel();
    if (end) this.p = end;
    return this.reached(stop);
  }

  private reached(stop?: Destination) {
    if (stop?.id === 'meeting') return nearMeeting(this.p, [stop]);
    return stop && nearbyStop(this.p, this.streets)?.id === stop.id ? stop : undefined;
  }

  // Ease into a stride and turn towards a new lane before accelerating along it.
  // Never coast after a key release, interruption or arrival at a counter.
  private advance(dt: number, x: number, z: number, target: number, timeToStop = Infinity) {
    // Turn towards the attendant during the last braking step. The feet still
    // travel along the short remaining stretch of clear street to the counter.
    const stop = timeToStop <= 0.32 && this.destination?.id !== 'board' ? this.destination : undefined;
    let aim = Math.atan2(x, z);
    if (stop?.id === 'meeting') aim = Math.atan2(stop.at.x - stop.x, stop.at.z - stop.z);
    else if (stop) aim = stop.id === 'chapel' ? 0 : 1.04;
    const turn = angleDelta(this.heading, aim);
    const fraction = stop ? Math.min(1, (1.5 * dt) / timeToStop) : 1 - Math.exp(-dt * 16);
    const change = Math.sign(turn) * Math.min(Math.abs(turn) * fraction, 11 * dt);
    this.heading += change;
    const facing = stop ? 1 : Math.min(1, Math.max(0, 0.5 + Math.cos(turn - change)));
    const from = this.velocity;
    const ramp = Math.min(dt, Math.abs(target - from) / acceleration);
    this.velocity = from + Math.sign(target - from) * acceleration * ramp;
    return facing * (0.5 * (from + this.velocity) * ramp + target * (dt - ramp));
  }

  step(dt: number, yaw: number): Destination | undefined {
    if (dt <= 0) return;
    const held = (keys: string[]) => Number(keys.some((key) => this.keys.has(key)));
    const f = held(up) - held(down),
      r = held(right) - held(left);
    const length = Math.hypot(f, r);
    const heading = this.heading;
    let travelled = 0;
    let arrived: Destination | undefined;
    if (length) {
      this.route = [];
      this.destination = undefined;
      const x = (Math.sin(yaw) * f + Math.cos(yaw) * r) / length;
      const z = (Math.cos(yaw) * f - Math.sin(yaw) * r) / length;
      const distance = this.advance(dt, x, z, held(['ShiftLeft', 'ShiftRight']) ? streets.runSpeed : walkSpeed);
      const next = manualStep(this.p, x * distance, z * distance, this.streets);
      travelled = Math.hypot(next.x - this.p.x, next.z - this.p.z);
      this.p = next;
    } else {
      // A slow frame can cross a corner. Animate the distance along all legs,
      // including a short last leg, instead of extrapolating its speed.
      for (let remaining = dt; remaining > 1e-6 && this.route.length;) {
        const slice = Math.min(remaining, 1 / 30);
        remaining -= slice;
        const target = this.route[0]!;
        const dx = target.x - this.p.x,
          dz = target.z - this.p.z;
        const distance = Math.hypot(dx, dz);
        // v² = 2ad gives the speed at the start of braking. Aim for the
        // speed at the end of this slice, with enough to finish a tiny leg.
        const timeToStop = this.route.length === 1 ? Math.sqrt((2 * distance) / acceleration) : Infinity;
        const speed = Math.min(routeSpeed, acceleration * Math.max(slice / 2, timeToStop - slice));
        const step = this.advance(slice, dx, dz, speed, timeToStop);
        travelled += Math.min(step, distance);
        if (distance <= step) {
          this.p = target;
          this.route.shift();
          if (!this.route.length) {
            arrived = this.destination;
            this.destination = undefined;
          }
        } else if (step) {
          this.p = { x: this.p.x + (dx / distance) * step, z: this.p.z + (dz / distance) * step };
        }
      }
      if (!this.route.length) this.velocity = 0;
    }
    this.speed = travelled / dt;
    this.turning = Math.max(-1, Math.min(1, (this.heading - heading) / (dt * 5)));
    return this.reached(arrived);
  }
}
