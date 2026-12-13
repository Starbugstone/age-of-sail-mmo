/**
 * Where to draw one remote ship. It follows the newest plan and hides the jump between two plans:
 * the gap between the drawn pose and the new plan is kept as an offset that decays to zero.
 */
import { angleDelta, wrapAngle } from './angles';
import { isNewerPlan, type MovementPlan } from './protocol';
import { evaluatePlan, type TrajectoryPose } from './trajectory';
import { resolveTuning, type NetSyncTuning } from './tuning';

export type PlanApplied = 'ignored' | 'snapped' | 'blended';

export class RemoteTrack {
  private readonly tuning: NetSyncTuning;
  private current: MovementPlan | null = null;
  private offsetX = 0;
  private offsetZ = 0;
  private offsetH = 0;
  private blendStartMs = 0;

  constructor(tuning?: Partial<NetSyncTuning>) {
    this.tuning = resolveTuning(tuning);
  }

  get plan(): MovementPlan | null {
    return this.current;
  }

  /**
   * Offer a plan received at server time `serverNow`. A plan that is not newer in (epoch, rev)
   * order is ignored. The first plan, a plan for another scene and a gap above `remoteSnapM` snap.
   */
  setPlan(plan: MovementPlan, serverNow: number): PlanApplied {
    const previous = this.current;
    if (previous !== null && !isNewerPlan(plan, previous)) return 'ignored';
    const drawn = previous !== null && previous.sceneId === plan.sceneId ? this.pose(serverNow) : null;
    this.current = plan;
    this.blendStartMs = serverNow;
    this.offsetX = 0;
    this.offsetZ = 0;
    this.offsetH = 0;
    if (drawn === null) return 'snapped';
    const target = evaluatePlan(plan, serverNow);
    const dx = drawn.x - target.x;
    const dz = drawn.z - target.z;
    if (Math.hypot(dx, dz) > this.tuning.remoteSnapM) return 'snapped';
    this.offsetX = dx;
    this.offsetZ = dz;
    this.offsetH = angleDelta(target.h, drawn.h);
    return 'blended';
  }

  /** Pose to draw at server time `serverNow`, or null before the first plan. */
  pose(serverNow: number): TrajectoryPose | null {
    if (this.current === null) return null;
    const target = evaluatePlan(this.current, serverNow);
    const k = this.blendWeight(serverNow);
    if (k === 0) return target;
    return {
      x: target.x + this.offsetX * k,
      z: target.z + this.offsetZ * k,
      h: wrapAngle(target.h + this.offsetH * k),
      v: target.v,
      moving: target.moving,
    };
  }

  /** Share of the offset still applied: 1 when the plan arrived, 0 from `remoteBlendSec` on. */
  private blendWeight(serverNow: number): number {
    const blendMs = this.tuning.remoteBlendSec * 1000;
    if (!(blendMs > 0)) return 0;
    const u = Math.min(Math.max((serverNow - this.blendStartMs) / blendMs, 0), 1);
    // Smoothstep: no step in position at either end, and none in velocity either.
    return 1 - u * u * (3 - 2 * u);
  }
}
