import { angleDelta, clamp } from '@aos/contracts';
import tuning from '@shared/data/pve/gunnery.json';
import { pairs } from '../armament';

export type Side = 'port' | 'starboard';
export type Aim = 'hull' | 'sail';
export const sides: readonly Side[] = ['port', 'starboard'];
export const degrees = 180 / Math.PI;
export const battery = tuning.ship.pairs.map((id) => pairs.find((p) => p.id === id)!);
export const targets = tuning.targets.map((t) => {
  const bearing = t.bearingDegrees / degrees;
  return { ...t, bearing, x: Math.sin(bearing) * t.distanceM, z: Math.cos(bearing) * t.distanceM };
});
export type Mark = (typeof targets)[number];

export interface Damage {
  hull: number;
  sail: number;
  brokenAt: number | null;
}

export interface Ball {
  station: number;
  side: Side;
  aim: Aim;
  heading: number;
  course: number;
  fired: number;
  arrives: number;
  damage: number;
  /** Point across the target plane. Its orientation, like the range, is fixed in the world. */
  offset: number;
  hit: boolean;
}

export interface Round extends Ball {
  target: number;
}

export interface Magazine {
  /** The guns on each side. */
  readonly fitted: typeof battery;
  charges: number;
  shot: number;
  hits: number;
  fired: number;
  reload: Record<Side, number[]>;
}

export interface Drill extends Magazine {
  selected: number;
  aim: Aim;
  damage: Damage[];
  salvo: Round[];
  landed: number;
}

export function magazine(count: number, charges = count, fitted = battery): Magazine {
  return {
    fitted,
    charges,
    shot: count,
    hits: 0,
    fired: 0,
    reload: { port: fitted.map(() => 0), starboard: fitted.map(() => 0) },
  };
}

export function startDrill(): Drill {
  return {
    ...magazine(tuning.ship.shot, tuning.ship.charges),
    selected: 0,
    aim: 'hull',
    damage: targets.map(() => ({ hull: 0, sail: 0, brokenAt: null })),
    salvo: [],
    landed: 0,
  };
}

export function result(drill: Drill) {
  if (drill.landed < drill.salvo.length) return 'firing';
  if (drill.damage.every((d) => d.brokenAt !== null)) return 'cleared';
  if (Math.min(drill.charges, drill.shot) <= 0) return 'empty';
  return 'live';
}

/** Keep the mark in sight while the last shots arrive, even when the first shot struck its colours. */
export function changeTarget(drill: Drill, delta: -1 | 1) {
  if (result(drill) !== 'live') return;
  for (let i = 1; i < targets.length; i++) {
    const next = (drill.selected + targets.length + i * delta) % targets.length;
    if (drill.damage[next]!.brokenAt === null) {
      drill.selected = next;
      return;
    }
  }
}

export function lay(heading: number, mark: Pick<Mark, 'bearing'>) {
  const side: Side = Math.sin(mark.bearing - heading) < 0 ? 'port' : 'starboard';
  const beam = heading + (side === 'port' ? -Math.PI / 2 : Math.PI / 2);
  const error = angleDelta(beam, mark.bearing) * degrees;
  return { side, error, bears: Math.abs(error) <= tuning.layDegrees };
}

export function gunState(drill: Magazine, side: Side, now: number, distanceM: number) {
  const pieces = drill.fitted.map(({ gun }, i) => ({
    reach: distanceM <= gun.rangeM,
    wait: Math.max(0, drill.reload[side][i]! - now),
  }));
  const inRange = pieces.filter((gun) => gun.reach);
  const ready = Math.min(drill.charges, drill.shot, inRange.filter((gun) => gun.wait === 0).length);
  return { pieces, ready, wait: inRange.length ? Math.ceil(Math.min(...inRange.map((gun) => gun.wait))) : 0 };
}

export function readiness(drill: Drill, side: Side, now: number) {
  return gunState(drill, side, now, targets[drill.selected]!.distanceM);
}

export function discharge(mag: Magazine, side: Side, distanceM: number, now: number) {
  const { pieces, ready } = gunState(mag, side, now, distanceM);
  const rounds: Pick<Ball, 'station' | 'fired' | 'arrives' | 'damage'>[] = [];
  for (const [i, { gun, station }] of mag.fitted.entries()) {
    if (rounds.length === ready) break;
    if (!pieces[i]!.reach || pieces[i]!.wait > 0) continue;
    const fired = now + rounds.length * tuning.rippleSec;
    rounds.push({ station, fired, arrives: fired + distanceM / tuning.flightMps, damage: gun.damage });
    mag.reload[side][i] = fired + gun.reloadSec;
  }
  mag.fired += rounds.length;
  mag.shot -= rounds.length;
  mag.charges -= rounds.length;
  return rounds;
}

/** A seeded, bounded error in target widths. Speed of turn matters at long range.
 * The simulation uses no camera angles, wave heights or frame times to adjudicate hits. */
function spread(n: number) {
  let bits = Math.imul(n + 11, 0x9e3779b1);
  bits = Math.imul(bits ^ (bits >>> 16), 0x85ebca6b);
  return ((bits ^ (bits >>> 13)) >>> 0) / 0x80000000 - 1;
}

/** Commit one broadside against the bearing at the trigger. Guns too short for the mark hold fire.
 * Beyond the traverse limit, the crew can still fire at the limit of their arc. */
export function fire(drill: Drill, side: Side, now: number, heading: number, yaw: number) {
  if (result(drill) !== 'live' || drill.damage[drill.selected]!.brokenAt !== null) return false;
  const mark = targets[drill.selected]!;
  const aim = lay(heading, mark);
  if (side !== aim.side) return false;
  const first = drill.fired;
  const rounds = discharge(drill, side, mark.distanceM, now);
  if (!rounds.length) return false;
  const shots: Round[] = [];
  for (const round of rounds) {
    const { fired } = round;
    const wide = clamp(aim.error, -tuning.layDegrees, tuning.layDegrees) - aim.error;
    const arc = wide / degrees + yaw * (fired - now);
    const scatter = spread(first + shots.length) * (0.8 + mark.distanceM * (0.004 + Math.abs(yaw) * 0.06));
    const offset = mark.distanceM * Math.sin(arc) + scatter;
    const hit = Math.abs(arc) < Math.PI / 3 && Math.abs(offset) <= (drill.aim === 'hull' ? 7.5 : 5);
    shots.push({
      side,
      ...round,
      heading,
      course: mark.bearing + arc + scatter / mark.distanceM,
      target: drill.selected,
      aim: drill.aim,
      offset,
      hit,
    });
  }
  drill.salvo = shots;
  drill.landed = 0;
  return true;
}

/** Resolve every crossed arrival once, in firing order, even after a long frame or paused capture. */
export function advance(drill: Drill, now: number) {
  while (drill.landed < drill.salvo.length) {
    const round = drill.salvo[drill.landed]!;
    if (round.arrives > now) break;
    drill.landed++;
    if (!round.hit) continue;
    drill.hits++;
    const damage = drill.damage[round.target]!;
    const max = targets[round.target]![round.aim];
    damage[round.aim] = Math.min(max, damage[round.aim] + round.damage);
    if (damage[round.aim] === max) damage.brokenAt ??= round.arrives;
  }
}

export function readDrill(drill: Drill, now: number, heading: number) {
  const id = drill.selected;
  const mark = targets[id]!;
  const selected = drill.damage[id]!;
  return {
    id,
    mark,
    aim: drill.aim,
    ...lay(heading, mark),
    state: result(drill),
    heading,
    hull: mark.hull - selected.hull,
    sail: mark.sail - selected.sail,
    broken: selected.brokenAt !== null,
    down: drill.damage.filter((d) => d.brokenAt !== null).length,
    port: readiness(drill, 'port', now),
    starboard: readiness(drill, 'starboard', now),
    charges: drill.charges,
    shot: drill.shot,
    fired: drill.fired,
    hits: drill.hits,
    lastHits: drill.salvo.slice(0, drill.landed).filter((r) => r.hit).length,
    justLanded: drill.salvo.length > 0 && now - drill.salvo[drill.salvo.length - 1]!.arrives < 2.4,
    lastCount: drill.salvo.length,
    lastMark: drill.salvo[0]?.target,
  };
}
export type RangeReading = ReturnType<typeof readDrill>;
