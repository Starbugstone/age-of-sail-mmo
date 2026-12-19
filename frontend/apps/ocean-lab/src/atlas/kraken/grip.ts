import { clamp, type ShipVisualSpec, type Vec2 } from '@aos/contracts';
import type { Hold } from './battle';

function ease(t: number) {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

/** Both the arm and the ship take the strain in sailing seconds. */
export function gripTug(age: number) {
  return ease(1 - Math.abs(age - 0.72) / 0.69) + 0.82 * ease(1 - Math.abs(age - 3.25) / 1.05);
}

/** The hook runs under the keel. Resolve its pull towards the mantle in
 * hull axes, even if the captain turns to bring the other battery to bear.
 * The wash is left at the catch as the ship gets under way again. */
export function hullPull(
  hold: Readonly<Hold>,
  now: number,
  mantle: Vec2,
  hull: Pick<ShipVisualSpec, 'beamM' | 'lengthM'>,
  origin: Vec2,
) {
  const age = now - hold.start;
  const released = Math.max(0, now - hold.until);
  if (age <= 0 || released >= 1.4) return;
  const { position, wrist } = hold;
  const bearing = Math.atan2(mantle.x - position.x, mantle.z - position.z);
  const side = Math.sin(bearing - hold.headingRad);
  const fore = Math.cos(bearing - hold.headingRad);
  // The brig's waterline narrows towards the bow and stern.
  const radius = 1 / Math.hypot(side / (0.5 * hull.beamM), fore / (0.44 * hull.lengthM));
  const x = position.x - origin.x + Math.sin(bearing) * radius;
  const z = position.z - origin.z + Math.cos(bearing) * radius;
  // Take the strain twice, then spring upright from whatever load was on
  // the rail at the instant a round landed or the hook slipped free.
  const t = age - released;
  const tug = gripTug(t);
  const load = ease(t / 0.55) * (0.66 + 0.39 * tug);
  const tension = load * (1 - ease(released / 0.68) - 0.18 * ease(1 - Math.abs(released - 0.89) / 0.51));
  return {
    roll: 0.21 * side * tension,
    pitch: -0.061 * fore * tension,
    heave: -0.63 * tension,
    age: t,
    released,
    froth: ease(t / 0.18) * (1 - ease(released / 1.4)) * (0.78 + 0.41 * tug),
    x,
    z,
    dx: wrist.x - origin.x - x,
    dz: wrist.z - origin.z - z,
  };
}

export type HullPull = ReturnType<typeof hullPull>;
