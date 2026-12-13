import { clamp, type SailPlan } from '@aos/contracts';
import type { DeckStation } from './crew';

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

// Resting shoe centres from the crew.py model, in ship space at a given bearing.
const rad = Math.PI / 180;
const shoeX = (a: number) => 0.153 * Math.cos(a * rad) + 0.078 * Math.sin(a * rad);
const shoeZ = (a: number) => -0.153 * Math.sin(a * rad) + 0.078 * Math.cos(a * rad);

// Three short steps around alternating planted soles. The middle pivot spans
// half the chord between the initial and final foot positions, so the hips
// finish back over the station even on a near half-turn.
function pivot(from: number, to: number) {
  const delta = ((to - from + 540) % 360) - 180;
  const mid = from + delta / 2;
  const half = Math.asin(0.5 * Math.sin((delta * rad) / 2)) / rad;
  const angles = [from, mid - half, mid + half, from + delta];
  let x = 0,
    z = 0;
  return angles.slice(1).map((end, i) => {
    const start = angles[i]!;
    const side = (i === 1 ? -1 : 1) * Math.sign(delta);
    const anchorX = x - side * shoeX(start);
    const anchorZ = z - side * shoeZ(start);
    x = anchorX + side * shoeX(end);
    z = anchorZ + side * shoeZ(end);
    return { start, end, side, anchorX, anchorZ };
  });
}

/** A straight passage, a pause to take a bearing and a return. Each hand
 * has a separate clock and reuses the same output across detail levels. */
export function createPatrol(hull: string, home: DeckStation, phase: number) {
  const end = rounds[hull]?.find((p) => p.job === home.job);
  if (!end || (home.job === 'watch' ? home.x < 0 : home.x * end.x < 0)) return;
  const dx = end.x - home.x,
    dz = end.z - home.z;
  const distance = Math.hypot(dx, dz);
  const bearing = (Math.atan2(dx, dz) * 180) / Math.PI;
  const back = bearing > 0 ? bearing - 180 : bearing + 180;
  const steps = 2 * Math.round(distance / 0.9);
  const walkSec = steps * (0.46 + 0.035 * Math.sin(phase));
  const stopSec = 3.8 + 0.67 * Math.cos(phase);
  const period = 2 * walkSec + stopSec + 4.7 + Math.sin(phase);
  const delay = (home.job === 'watch' ? 1.4 : 3.6) + 0.4 * Math.cos(phase);
  const outward = [pivot(home.yaw, bearing), pivot(bearing, end.yaw)] as const;
  const inward = [pivot(end.yaw, back), pivot(back, home.yaw)] as const;
  const atHome = { ...home, stride: 0, lift: 0, walking: 0 };
  const pose = { ...atHome };
  return (elapsed: number, furledAt = Infinity) => {
    // When the sails come in, finish the current round without starting another.
    // The turn out of the home station starts one second before the first step.
    const round = Math.floor((Math.min(elapsed, furledAt) - delay + 1) / period);
    const time = elapsed - delay - round * period;
    if (time >= period - 1) return;
    if (round < 0) return atHome;
    const returning = time > walkSec + stopSec - 1;
    const leg = returning ? time - walkSec - stopSec : time;
    if (leg < 0 || leg >= walkSec) {
      const leaving = leg < 0;
      const station = leaving === returning ? end : home;
      Object.assign(pose, station);
      pose.walking = pose.lift = pose.stride = 0;
      const t = 3 * Math.max(0, leaving ? leg + 1 : leg - walkSec);
      if (t >= 3) return pose;
      const turn = (returning ? inward : outward)[leaving ? 0 : 1][Math.floor(t)]!;
      const u = t % 1;
      pose.yaw = turn.start + (turn.end - turn.start) * u * u * (3 - 2 * u);
      const x = turn.anchorX + turn.side * shoeX(pose.yaw);
      const z = turn.anchorZ + turn.side * shoeZ(pose.yaw);
      pose.x += x;
      pose.z += z;
      pose.y += x * pose.slopeX + z * pose.slopeZ;
      pose.lift = turn.side * Math.sin(Math.PI * u) * Math.min(0.85, Math.abs(turn.end - turn.start) / 45);
      return pose;
    }
    pose.yaw = returning ? back : bearing;
    // Ease in and out over one footfall. During support the shoe travels
    // backwards in local space exactly as far as the hips travel forward.
    const t = clamp(leg / walkSec, 0, 1);
    const ramp = 1 / steps;
    const run = t < ramp ? (t * t) / (2 * ramp) : t > 1 - ramp ? 1 - ramp - (1 - t) ** 2 / (2 * ramp) : t - ramp / 2;
    const progress = run / (1 - ramp);
    const step = progress * steps;
    const span = distance / steps;
    // The model's right shoe already stands 78 mm forward.
    const foot = (step + 0.5 + 0.078 / span) % 2;
    pose.stride = (0.5 - Math.abs(1 - foot)) * span - 0.078;
    pose.walking = Math.min(1, step * 2, (steps - step) * 2);
    pose.lift = Math.sin(Math.PI * foot) * pose.walking;

    // Cubic Hermite height from the plank tangents at each end.
    const u = returning ? 1 - progress : progress;
    const climb = end.y - home.y;
    const a = home.slopeX * dx + home.slopeZ * dz;
    const b = end.slopeX * dx + end.slopeZ * dz;
    pose.x = home.x + u * dx;
    pose.z = home.z + u * dz;
    pose.y = home.y + u * climb + u * (1 - u) * ((1 - u) * (a - climb) + u * (climb - b));
    pose.slopeX = home.slopeX + u * (end.slopeX - home.slopeX);
    pose.slopeZ = home.slopeZ + u * (end.slopeZ - home.slopeZ);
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
  const poses = new Array<(DeckStation & { stride: number; lift: number; walking: number }) | undefined>(hands.length);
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
