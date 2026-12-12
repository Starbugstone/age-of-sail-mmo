import { clamp, hullSeparation, type Vec2 } from '@aos/contracts';
import { fleet, type HullId } from './shipyard';
import type { ShipReading } from './rules';
import { patrol as p } from './patrol';

const raider = fleet['three-mast-trader'];
export function hullContact(id: HullId, ship: ShipReading, pos: Vec2, heading: number, speed: number) {
  const hull = fleet[id],
    yaw = ship.headingRad ?? 0;
  const { penetration, nx, nz } = hullSeparation(
    { id: 'player', hull, state: { pos: ship.pos, headingRad: yaw } },
    { id: 'raider', hull: raider, state: { pos, headingRad: heading } },
  );
  const own = Math.sin(yaw) * nx + Math.cos(yaw) * nz;
  const foe = -Math.sin(heading) * nx - Math.cos(heading) * nz;
  const closing = ship.speedMs * own + speed * foe;
  const power = Math.min(p.impact.cap, Math.floor(9 * Math.max(0, closing - p.impact.threshold) ** 1.5));
  const mass = clamp((hull.massEmptyKg / raider.massEmptyKg) ** 0.25, 0.7, 1.3);
  const loss = (facing: number, other: number, ratio: number) =>
    Math.min(p.impact.cap, Math.round(power * ratio * (facing > 0.7 ? (other > 0.7 ? 0.7 : 0.4) : 1)));
  const gap = -penetration;
  const corrected = penetration > 0 ? { x: pos.x + nx * penetration, z: pos.z + nz * penetration } : pos;
  // Closest point on the striking end, or on the other ship's end in a beam strike.
  const end = (shipPos: Vec2, angle: number, length: number, beam: number, dot: number, sign: number) => {
    const along = (Math.sign(dot) * (length - beam)) / 2;
    return {
      x: shipPos.x + Math.sin(angle) * along + (sign * nx * beam) / 2,
      z: shipPos.z + Math.cos(angle) * along + (sign * nz * beam) / 2,
    };
  };
  const at =
    Math.abs(own) > Math.abs(foe)
      ? end(ship.pos, yaw, hull.lengthM, hull.beamM, own, 1)
      : end(corrected, heading, raider.lengthM, raider.beamM, foe, -1);
  return { gap, closing, corrected, at, power, dealt: loss(foe, own, mass), taken: loss(own, foe, 1 / mass) };
}
