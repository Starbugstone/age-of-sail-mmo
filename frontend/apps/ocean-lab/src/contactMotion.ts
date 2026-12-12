import type { ShipPose, Vec2 } from '@aos/contracts';
import type { ContactEvent } from './state';

/** Short, bounded damped oscillation after contact. Never fed back to the sailing model. */
export function contactMotion(
  pose: ShipPose,
  events: readonly ContactEvent[],
  now: number,
  reducedMotion: boolean,
): ShipPose {
  if (reducedMotion || !events.length) return pose;
  let pitch = 0,
    roll = 0,
    heave = 0;
  for (const event of events) {
    const age = now - event.timeSec;
    if (age < 0 || age >= 4 || event.kind === 'refloat') continue;
    const strength = (event.strength ?? 1) * (event.kind === 'scrape' ? 0.3 : 1);
    const envelope = strength * Math.exp(-1.65 * age) * (1 - age / 4);
    pitch += envelope * Math.sin(6 * age);
    roll += (event.side ?? 0) * envelope * Math.sin(5 * age);
    heave += envelope * Math.sin(7 * age);
  }
  if (!pitch && !roll && !heave) return pose;
  return {
    ...pose,
    pitchRad: pose.pitchRad + 0.055 * Math.tanh(pitch),
    rollRad: pose.rollRad + 0.085 * Math.tanh(roll),
    heaveM: pose.heaveM - 0.12 * Math.tanh(heave),
  };
}

export function contactSide(pos: Vec2, heading: number, other?: Vec2): number {
  if (!other) return 0;
  const dx = other.x - pos.x,
    dz = other.z - pos.z;
  return (dx * Math.cos(heading) - dz * Math.sin(heading)) / Math.max(1, Math.hypot(dx, dz));
}
