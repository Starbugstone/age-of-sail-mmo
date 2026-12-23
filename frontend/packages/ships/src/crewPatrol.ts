import { clamp, ramp, type SailPlan } from '@aos/contracts';
import type { DeckStation } from './crew';
import { createStance, type Stance } from './figure';
import { createTread, tread, type Tread } from './gait';

// Endpoints sampled from hull.py's crowned deck in ship metres. Keep the stern
// crossing abaft the bales and the foredeck walk on the clear side of the mast.
const rounds: Record<string, DeckStation[]> = {
  'hero-merchant': [
    { job: 'watch', x: -2.14, z: -13.52, y: 4.47646, slopeX: 0.0451, slopeZ: -0.17229, yaw: -142 },
    { job: 'capstan', x: 1.45, z: 5.25, y: 2.91911, slopeX: -0.02747, slopeZ: 0.04057, yaw: 80 },
  ],
  'three-mast-trader': [
    { job: 'watch', x: -1.23, z: -12.1, y: 4.0422, slopeX: 0.02947, slopeZ: -0.17376, yaw: -145 },
    { job: 'capstan', x: -1.24, z: 9.28, y: 2.89613, slopeX: 0.04736, slopeZ: 0.07313, yaw: -68 },
  ],
  'lateen-coaster': [{ job: 'capstan', x: 1.46, z: 1.67, y: 1.68894, slopeX: -0.04428, slopeZ: 0.02678, yaw: 103 }],
};

const rad = Math.PI / 180;
/** Seconds a walking hand spends on each step. */
const PACE_SEC = 0.56;

/** One passage from station to station: turn out, walk, turn to face the work. */
function passage(from: DeckStation, to: DeckStation, pace: number) {
  const dx = to.x - from.x,
    dz = to.z - from.z;
  const distance = Math.hypot(dx, dz);
  const bearing = Math.atan2(dx, dz) / rad;
  const turn = (a: number, b: number) => ((b - a + 540) % 360) - 180;
  const away = turn(from.yaw, bearing),
    settle = turn(bearing, to.yaw);
  const turnSec = (angle: number) => pace * (0.8 + Math.abs(angle) / 42);
  const first = turnSec(away),
    last = turnSec(settle);
  // Step off before the turn is finished, and begin the next one on the closing pace.
  const setOff = 0.55 * first,
    walkSec = (pace * distance) / 0.54,
    sec = setOff + walkSec + 0.55 * last;
  const pose = { ...from };
  // Cubic Hermite height from the plank tangents at each end.
  const climb = to.y - from.y;
  const a = from.slopeX * dx + from.slopeZ * dz,
    b = to.slopeX * dx + to.slopeZ * dz;
  const spool = Math.min(0.3, (1.3 * pace) / walkSec);
  function route(clock: number) {
    // Even speed between gentle ramps, about one step at each end.
    const t = clamp((clock - setOff) / walkSec, 0, 1);
    const run =
      t < spool ? (t * t) / (2 * spool) : t > 1 - spool ? 1 - spool - (1 - t) ** 2 / (2 * spool) : t - spool / 2;
    const u = run / (1 - spool);
    pose.x = from.x + u * dx;
    pose.z = from.z + u * dz;
    pose.y = from.y + u * climb + u * (1 - u) * ((1 - u) * (a - climb) + u * (climb - b));
    pose.slopeX = from.slopeX + u * (to.slopeX - from.slopeX);
    pose.slopeZ = from.slopeZ + u * (to.slopeZ - from.slopeZ);
    pose.yaw = from.yaw + away * ramp(0, first, clock) + settle * ramp(sec - last, sec, clock);
    return pose;
  }
  return { route, sec, steps: Math.max(2, Math.round(sec / pace)) };
}

export type PatrolPose = DeckStation & Tread & { feet: Stance['feet'] };

/** A passage, a pause to take a bearing and a return. Each hand has a separate
 * clock and reuses the same output across detail levels. */
export function createPatrol(hull: string, home: DeckStation, phase: number) {
  const end = rounds[hull]?.find((p) => p.job === home.job);
  if (!end || (home.job === 'watch' ? home.x < 0 : home.x * end.x < 0)) return;
  const pace = PACE_SEC + 0.035 * Math.sin(phase);
  const out = passage(home, end, pace),
    back = passage(end, home, pace);
  const stopSec = 5.4 + 1.2 * Math.cos(phase);
  const period = out.sec + stopSec + back.sec + 6.2 + 1.5 * Math.sin(phase);
  const delay = (home.job === 'watch' ? 1.4 : 3.6) + 0.4 * Math.cos(phase);
  const pose: PatrolPose = { ...home, ...createTread(), feet: createStance().feet };
  return (elapsed: number, furledAt = Infinity) => {
    // When the sails come in, finish the current round without starting another.
    const round = Math.floor((Math.min(elapsed, furledAt) - delay) / period);
    const time = round < 0 ? 0 : elapsed - delay - round * period;
    if (time >= period || (furledAt !== Infinity && time > out.sec + stopSec + back.sec)) return;
    const returning = time > out.sec + stopSec / 2;
    const leg = returning ? back : out;
    const clock = clamp(returning ? time - out.sec - stopSec : time, 0, leg.sec);
    Object.assign(pose, leg.route(clock));
    Object.assign(pose, tread(pose.feet, leg.route, clock, 0, leg.sec, leg.steps));
    return pose;
  };
}

/** Share one clock per working hand across camera detail levels. A brief furl
 * can end one hand's round while a crewmate is still on the way back. */
export function createSailingWatch(hull: string, hands: readonly DeckStation[], phases: readonly number[]) {
  const routes = hands.flatMap((home, index) => {
    const sample = createPatrol(hull, home, phases[index]!);
    return sample ? [{ index, sample, start: Infinity, furledAt: Infinity }] : [];
  });
  const poses = new Array<PatrolPose | undefined>(hands.length);
  return (time: number, sails: SailPlan, recalled: boolean, visible: boolean) => {
    for (const route of routes) {
      if (recalled || time < route.start) route.start = Infinity;
      if (!recalled && sails !== 'furled') {
        // Preserve the clock if the old round still has time to run. Check
        // even on a large time step that skipped past the return to station.
        if (
          route.start === Infinity ||
          (route.furledAt !== Infinity && !route.sample(time - route.start, route.furledAt))
        ) {
          route.start = time;
        }
        route.furledAt = Infinity;
      } else if (route.start !== Infinity) {
        route.furledAt = Math.min(route.furledAt, time - route.start);
      }
      poses[route.index] =
        visible && route.start !== Infinity ? route.sample(time - route.start, route.furledAt) : undefined;
    }
    return poses;
  };
}
