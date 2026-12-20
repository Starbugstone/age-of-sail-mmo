import { evaluatePlan, type KrakenBattle, type KrakenWindow, type MovementPlan } from '@aos/net-sync';
import { angleDelta, wrapAngle, type Vec2 } from '@aos/contracts';
import tuning from '@shared/data/pve/kraken.json';
import gunnery from '@shared/data/pve/gunnery.json';

const names = { slam: 'Arm strike', grab: 'Grab', dive: 'Dive surge' };
const remaining = (deadline: number, at: number) => Math.max(0, Math.ceil((deadline - at) / 1000));

/** The chart and sailing menu share the helm's warning clock without taking over the screen. */
export function strikeCall(b: KrakenBattle | undefined, now: number): string {
  if (!b || b.result || b.status !== 'fighting' || b.protected || now >= b.endMs) return '';
  const p = b.pass;
  if (p.resolved || p.brokenMs || now < p.warnMs || now >= p.impactMs || p.impactMs >= b.endMs) return '';
  return names[p.kind] + ' in ' + remaining(p.impactMs, now) + ' s';
}

function course(rad: number) {
  return String(Math.round((wrapAngle(rad) * 180) / Math.PI) % 360).padStart(3, '0') + '°';
}

/** Guidance only. The server owns every order check, impact and escape. */
export function helmReading(b: KrakenBattle, w: KrakenWindow, plan: MovementPlan, now: number, sampled: number) {
  const p = b.pass;
  const ship = evaluatePlan(plan, now);
  const atImpact = evaluatePlan(plan, p.impactMs);
  const threatened = Math.hypot(atImpact.x - p.targetX, atImpact.z - p.targetZ) <= p.radiusM;
  const seconds = remaining(p.impactMs, now);
  const warning = p.warnMs <= now && p.impactMs < b.endMs && !p.resolved && !p.brokenMs && !b.protected;
  // Leave 300 ms for clock drift at the leading edge of a five-second brace.
  const brace = b.canBrace && now < p.impactMs && p.impactMs - now < tuning.ship.braceSec * 1000 - 300;
  const braced = b.braceUntilMs > p.impactMs;
  const grip = remaining(b.gripMs, now);
  const repair = remaining(b.repairMs, now);
  const reload = remaining(sampled + b.reloadMs, now);
  const remainingMs = b.endMs - now;
  const range = Math.hypot(p.x - ship.x, p.z - ship.z);
  const side = b.side;
  const heading = Math.atan2(p.x - ship.x, p.z - ship.z) + (side === 'port' ? Math.PI / 2 : -Math.PI / 2);
  const error = (angleDelta(ship.h, heading) * 180) / Math.PI;
  const aim = Math.abs(error) <= gunnery.layDegrees + (180 / Math.PI) * Math.atan2(5, range);
  const exposed = now >= p.exposedMs && now < p.diveMs;
  const flight = Math.ceil(1000 * (range / gunnery.flightMps + Math.max(0, b.ready - 1) * gunnery.rippleSec));
  const canFire = b.canFire && aim && exposed && now + flight < p.diveMs;
  const advice = canFire
    ? 'Fire ' + side
    : b.reloadMs < 0
      ? 'No guns in range'
      : !b.reserve && !b.pairs
        ? 'Out of ammunition'
        : !aim
          ? 'Turn ' + (error < 0 ? 'left' : 'right') + ' to ' + course(heading)
          : !exposed
            ? 'Underwater'
            : reload
              ? 'Loading · ' + reload + ' s'
              : 'Hold course';
  const warningText = !seconds
    ? 'Resolving impact'
    : braced
      ? 'Braced'
      : !threatened
        ? 'Clear on this course'
        : brace
          ? 'Brace now'
          : 'Steer clear';
  const status = grip
    ? 'Caught · ' + grip + ' s' + (canFire ? ' · Fire to break free' : '')
    : warning
      ? (strikeCall(b, now) || names[p.kind]) + ' · ' + warningText
      : b.protected && !p.resolved
        ? 'Safe for this pass'
        : b.lastBlowMs && now - b.lastBlowMs < 3600
          ? 'Hit · Lost ' + b.lastLoss + ' hull'
          : p.brokenMs
            ? 'Grip broken'
            : repair
              ? 'Patching · ' + repair + ' s'
              : b.braceUntilMs > now
                ? 'Braced · ' + remaining(b.braceUntilMs, now) + ' s'
                : remainingMs <= 30000
                  ? 'Hunt ends in ' + remaining(b.endMs, now) + ' s'
                  : 'Pass ' + b.wave + ' · ' + (p.furious ? 'Furious ' : '') + names[p.kind];
  const ammo = b.reserve + b.roundsPerPair * b.pairs;
  return {
    advice: remainingMs > 0 ? advice : 'Cease fire',
    status: remainingMs > 0 ? status : 'Awaiting the result',
    canFire: remainingMs > 0 && canFire,
    urgent: remainingMs > 0 && !!((warning && threatened && !braced) || grip),
    brace: remainingMs > 0 && brace,
    repair,
    reload,
    range: Math.round(range),
    escape: escapeCourse(w, ship),
    ammo,
    heading: course(heading),
    left: Math.ceil((b.strength * 100) / tuning.strength),
    remaining: Math.ceil(Math.max(0, remainingMs) / 1000),
  };
}

function escapeCourse(w: KrakenWindow, ship: Vec2 & { h: number }) {
  const x = ship.x - w.x,
    z = ship.z - w.z;
  const fromCentre = Math.hypot(x, z);
  return Math.max(0, Math.ceil(w.radiusM - fromCentre)) + ' m on ' + course(fromCentre > 1 ? Math.atan2(x, z) : ship.h);
}
export function outcome(b: KrakenBattle) {
  if (b.status === 'withdrawn') return 'Withdrawn · No share';
  if (b.result === 'victory') return 'Kraken defeated · Your share is ' + b.shareMinor / 100 + ' silver';
  if (b.result === 'expired') return 'The Kraken escaped · No prize';
  if (b.result) return 'Hunt lost · No prize';
  return 'Sunk · Still eligible for a share';
}
