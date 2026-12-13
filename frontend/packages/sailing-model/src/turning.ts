import { clamp, type HullDefinition } from '@aos/contracts';
import voyage from '@shared/data/sailing/voyage.json';

export function smoothWeight(value: number): number {
  const u = clamp(value, 0, 1);
  return u * u * (3 - 2 * u);
}

export function cruisingYawRate(hull: HullDefinition, load: number): number {
  return hull.maxYawRateRadS / (1 + 0.27 * load);
}

export function yawAcceleration(hull: HullDefinition, load: number): number {
  return hull.yawAccelRadS2 / (1 + 0.32 * load);
}

/** Ease back to manoeuvring distances as the hull swings or touches bottom. */
export function travelScale(yawRate: number, cruisingYaw: number, touching: boolean): number {
  const turn = smoothWeight(Math.abs(yawRate) / cruisingYaw);
  return touching ? 1 : voyage.groundScale + turn * (voyage.hardTurnScale - voyage.groundScale);
}
