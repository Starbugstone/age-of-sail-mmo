import { clamp } from '@aos/contracts';

// One hour in 90 simulation seconds. Supplying an hour in the lab URL
// fixes the sky for repeatable lighting and wildlife fixtures.
export function sailingHour(hour: number, elapsedSec: number) {
  return (hour + elapsedSec / 90) % 24;
}

function ramp(a: number, b: number, x: number) {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

export function daylight(sunHeight: number) {
  return ramp(-0.18, 0.065, sunHeight);
}

export function lampBrightness(sunHeight: number, overcast: number) {
  const darkness = 1 - ramp(-0.086, 0.092, sunHeight);
  return darkness + (1 - darkness) * ramp(0.68, 0.95, overcast) * 0.74;
}
