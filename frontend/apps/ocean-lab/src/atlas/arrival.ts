import { angleDelta, knotsToMs, type SeaStateId, type Vec2 } from '@aos/contracts';
import { HULLS, passageTarget, polarFactor, sailingWindMs, VOYAGE_SCALE } from '@aos/sailing-model';
import { bestUpwindAngle } from '../autopilot';
import { galeWind } from '../windCues';

export interface Passage {
  pos: Vec2;
  headingRad: number;
  speed: number;
  windSpeedMs: number;
  windFromRad: number;
  seaState: SeaStateId;
  loadFraction: number;
}

const hull = HULLS['hero-merchant']!;
const closeHauled = bestUpwindAngle(hull);

/** Cumulative real sailing seconds. Hold the current weather for the forecast.
 * A tacking vessel only makes the windward component of its speed upwind.
 * This is a timing estimate, never a clearance test or an order to the helm. */
export function arrivalTimes(ship: Passage, stops: readonly Vec2[]) {
  const wind = { speedMs: ship.windSpeedMs, fromRad: ship.windFromRad };
  const conditions = { hull, wind, seaState: ship.seaState, loadFraction: ship.loadFraction };
  const rowing = Math.max(...hull.polar.speedFactor) * sailingWindMs(wind.speedMs) < 0.8 * hull.rowingSpeedMs;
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
    const angle = Math.abs(angleDelta(course, wind.fromRad));
    const polar = polarFactor(hull, Math.max(angle, closeHauled));
    const progress = angle < closeHauled ? Math.cos(closeHauled) / Math.cos(angle) : 1;
    const cruise = rowing
      ? hull.rowingSpeedMs / Math.pow(mass, 0.22)
      : passageTarget(conditions, galeWind(wind.speedMs, false) ? 'reefed' : 'full', polar) * progress;
    let seconds = metres / (VOYAGE_SCALE * cruise);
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
        const covered = cruise * t + (initial - cruise) * tau * -Math.expm1(-t / tau);
        if (covered < metres / VOYAGE_SCALE) lo = t;
        else hi = t;
      }
      seconds = hi;
    }
    elapsed += seconds;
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
