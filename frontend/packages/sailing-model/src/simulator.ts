import type { HelmInput, HullDefinition, ShipMotionSource, ShipMotionState, WorldQuery } from '@aos/contracts';
import { angleDelta, wrapAngle } from '@aos/contracts';
import { advanceSweeps } from './rowing';
import { orderAnchor } from './anchor';
import { stepShip, type SailingConditions } from './model';

export const FIXED_STEP_SEC = 1 / 30;
const MAX_STEPS_PER_ADVANCE = 10;

/**
 * Fixed-timestep local simulation with render interpolation. Frame-rate independent:
 * results depend only on the number of fixed steps taken, never on render dt.
 * The game will replace this with a follower of server-approved path segments.
 */
export class LocalShipSimulator implements ShipMotionSource {
  private prev: ShipMotionState;
  private curr: ShipMotionState;
  private accumulator = 0;
  private alpha = 0;

  constructor(initial: ShipMotionState) {
    this.prev = initial;
    this.curr = initial;
  }

  /** Advance by render dt; long frames catch up at most MAX_STEPS_PER_ADVANCE steps (the rest is dropped). */
  advance(dtSec: number, input: HelmInput, cond: SailingConditions, afterStep?: () => void): void {
    this.advanceTicks(dtSec, (state) => stepShip(state, input, cond, FIXED_STEP_SEC), afterStep);
  }

  /** Sample time-varying wind and helm at each physics tick, independently of render batching. */
  advanceTicks(dtSec: number, tick: (state: ShipMotionState) => ShipMotionState, afterStep?: () => void): void {
    this.accumulator = Math.min(this.accumulator + dtSec, FIXED_STEP_SEC * MAX_STEPS_PER_ADVANCE);
    while (this.accumulator >= FIXED_STEP_SEC) {
      this.prev = this.curr;
      this.curr = tick(this.curr);
      afterStep?.();
      this.accumulator -= FIXED_STEP_SEC;
    }
    this.alpha = this.accumulator / FIXED_STEP_SEC;
  }

  moor(id: string, berth: { x: number; z: number; headingDeg: number }): void {
    this.reset({
      mooredAt: id,
      pos: { x: berth.x, z: berth.z },
      headingRad: (berth.headingDeg * Math.PI) / 180,
      speedMs: 0,
      yawRateRadS: 0,
      grounded: false,
      sails: 'furled',
      sailFill: 0,
      rowing: advanceSweeps(this.curr.rowing, false),
    });
  }

  castOff(): void {
    if (this.curr.mooredAt) this.reset({ ...this.curr, mooredAt: undefined });
  }

  setRowing(on: boolean): void {
    this.curr = {
      ...this.curr,
      rowing: advanceSweeps(this.curr.rowing, on && !this.curr.anchor && !this.curr.mooredAt),
    };
  }

  setAnchor(down: boolean, hull: HullDefinition, world: WorldQuery) {
    const order = orderAnchor(this.curr, hull, world, down);
    this.curr = order.state;
    return order;
  }

  applyContact(state: ShipMotionState): void {
    this.curr = state;
  }

  get interpolation(): number {
    return this.alpha;
  }

  /** Latest fixed-step state (what a server would validate). */
  authoritative(): ShipMotionState {
    return this.curr;
  }

  /** Interpolated state for rendering. */
  current(a = this.alpha): ShipMotionState {
    const p = this.prev;
    const c = this.curr;
    return {
      ...c,
      pos: { x: p.pos.x + (c.pos.x - p.pos.x) * a, z: p.pos.z + (c.pos.z - p.pos.z) * a },
      headingRad: wrapAngle(p.headingRad + angleDelta(p.headingRad, c.headingRad) * a),
      speedMs: p.speedMs + (c.speedMs - p.speedMs) * a,
    };
  }

  reset(state: ShipMotionState): void {
    this.prev = state;
    this.curr = state;
    this.accumulator = 0;
    this.alpha = 0;
  }
}
