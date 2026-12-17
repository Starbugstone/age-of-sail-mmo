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

export function steerageSpeed(hull: HullDefinition): number {
  return 0.49 * hull.maxSpeedMs;
}

/** How much way the hull has between rowing speed and full rudder authority. */
export function steerageWeight(hull: HullDefinition, speed: number): number {
  return smoothWeight((speed - hull.rowingSpeedMs) / (steerageSpeed(hull) - hull.rowingSpeedMs));
}

/** Keep the tight turning scale only at low speed. At cruising speed drag alone costs way. */
export function travelScale(yawRate: number, cruisingYaw: number, touching: boolean, way: number): number {
  const turn = (1 - way) * smoothWeight(Math.abs(yawRate) / cruisingYaw);
  return touching ? 1 : voyage.groundScale + turn * (voyage.hardTurnScale - voyage.groundScale);
}
