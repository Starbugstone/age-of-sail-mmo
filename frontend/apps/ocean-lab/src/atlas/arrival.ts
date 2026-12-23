import { angleDelta, knotsToMs, type SeaStateId, type Vec2, type WorldQuery } from '@aos/contracts';
import { VOYAGE_SCALE } from '@aos/sailing-model';
import movement from '@shared/data/sailing/movement.json';
import { bestUpwindAngle, inChannel, passageSpeeds } from '../autopilot';
import { galeWind } from '../windCues';
import { workedHull } from './company/companyRules';
import { loadedCoast } from './geography';
import { fittedBrig, type Refit } from './shipyard';

export interface Passage {
  pos: Vec2;
  headingRad: number;
  speed: number;
  windSpeedMs: number;
  windFromRad: number;
  seaState: SeaStateId;
  loadFraction: number;
  refits?: readonly Refit[];
  hands?: number;
}

const closeHauled = bestUpwindAngle(fittedBrig([]));

/** Cumulative real sailing seconds. Hold the current weather for the forecast.
 * A tacking vessel only makes the windward component of its speed upwind.
 * This is a timing estimate, never a clearance test or an order to the helm. */
export function arrivalTimes(
  ship: Passage,
  stops: readonly Vec2[],
  world: Pick<WorldQuery, 'signedDistance'> | undefined = loadedCoast(),
) {
  const hull = workedHull(fittedBrig(ship.refits ?? []), ship.hands ?? 0);
  const wind = { speedMs: ship.windSpeedMs, fromRad: ship.windFromRad };
  const conditions = { hull, wind, seaState: ship.seaState, loadFraction: ship.loadFraction };
  const mass = 1 + (ship.loadFraction * hull.cargoCapacityKg) / hull.massEmptyKg;
  let from = ship.pos,
    elapsed = 0;
  return stops.map((to, index) => {
    const dx = to.x - from.x,
      dz = to.z - from.z;
    from = to;
    const metres = Math.hypot(dx, dz);
    if (!metres) return elapsed;
    const course = Math.atan2(dx, dz);
    const speeds = passageSpeeds(
      conditions,
      galeWind(wind.speedMs, false) ? 'reefed' : 'full',
      course,
      closeHauled,
      metres,
    );
    const cruise = Math.max(speeds.sailing, speeds.rowing);
    const channel = index === 0 && inChannel(world, ship.pos, to);
    const initialM = channel ? Math.min(metres, movement.channelLookAheadM) : metres;
    const target = channel ? speeds.rowing : cruise;
    let seconds = initialM / (VOYAGE_SCALE * target);
    // Blend in observed progress on the active leg for one acceleration time.
    // Departures from rest still get an estimate and never divide by zero.
    if (index === 0) {
      const initial = knotsToMs(ship.speed) * Math.max(0, Math.cos(angleDelta(course, ship.headingRad)));
      const tau = hull.accelTimeSec * (1 + 0.65 * (mass - 1));
      // Solve distance = integral of the exponential speed response.
      let lo = 0,
        hi = seconds + tau;
      for (let i = 0; i < 24; i++) {
        const t = (lo + hi) / 2;
        const covered = target * t + (initial - target) * tau * -Math.expm1(-t / tau);
        if (covered < initialM / VOYAGE_SCALE) lo = t;
        else hi = t;
      }
      seconds = hi;
    }
    elapsed += seconds + (metres - initialM) / (VOYAGE_SCALE * cruise);
    return elapsed;
  });
}
export function duration(seconds: number) {
  if (!Number.isFinite(seconds)) return 'unavailable';
  if (seconds < 60) return Math.ceil(seconds) + ' s';
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return minutes + ' min';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + ' h' + (minutes % 60 ? ' ' + (minutes % 60) + ' min' : '');
  return Math.floor(hours / 24) + ' d ' + (hours % 24) + ' h';
}
