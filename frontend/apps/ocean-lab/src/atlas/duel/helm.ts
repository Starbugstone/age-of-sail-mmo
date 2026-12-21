import { angleDelta, wrapAngle, type Vec2 } from '@aos/contracts';
import { evaluatePlan, type Duel, type MovementPlan, type Volley } from '@aos/net-sync';
import rules from '@shared/data/pve/duel.json';
import gunnery from '@shared/data/pve/gunnery.json';
import patrol from '@shared/data/pve/npc-combat.json';
import type { Reading } from '../sailing';

export type EscapeWind = Pick<Reading, 'windFromRad' | 'noGoHalfAngleRad'>;

export const seconds = (deadline: number, now: number) => Math.max(0, Math.ceil((deadline - now) / 1000));

function course(rad: number) {
  return String(Math.round((wrapAngle(rad) * 180) / Math.PI) % 360).padStart(3, '0') + '°';
}

function patrolAdvice(
  d: Duel,
  own: Vec2,
  contact: { bearing: number; range: number; heading: number },
  now: number,
  stamped: number,
  wind?: EscapeWind,
) {
  const n = d.npc;
  if (!n) return;
  const { bearing, range } = contact;
  const dx = own.x - n.origin.x,
    dz = own.z - n.origin.z;
  const sailed = Math.hypot(dx, dz);
  const toEdge = n.leashM - sailed;
  const toRange = n.escapeRangeM - range;
  const stale = now - stamped > 3500;
  const lead = seconds(stamped + n.warningMs, now);
  const reload = seconds(stamped + n.reloadMs, now);
  const aiming =
    n.warningMs >= 0 &&
    !stale &&
    (d.phase === 'fighting' || stamped + n.warningMs - now <= patrol.warningMs) &&
    n.tactic !== 'retreat';
  const ally = n.escort && !n.escort.withdrawn && !stale ? evaluatePlan(n.escort.plan, now) : undefined;
  const escort = ally
    ? {
        heading: course(Math.atan2(ally.x - own.x, ally.z - own.z)),
        metres: Math.round(Math.hypot(ally.x - own.x, ally.z - own.z)),
      }
    : undefined;
  // Either boundary ends pursuit. Near the starting point, sail away from
  // the attacker rather than following changes of bearing over a few metres.
  const forward = dx * Math.sin(bearing) + dz * Math.cos(bearing);
  const across = dx * Math.cos(bearing) - dz * Math.sin(bearing);
  // Avoid recommending a turn straight into the attacking ship.
  const useEdge = toEdge < toRange && sailed > 25 && forward < 0.8 * sailed;
  const distance =
    toEdge <= 0
      ? 0
      : useEdge
        ? toEdge
        : Math.min(toRange, forward + Math.sqrt(Math.max(0, n.leashM ** 2 - across ** 2)));
  const direction = useEdge ? Math.atan2(dx, dz) : bearing + Math.PI;
  const oars = !!wind && Math.abs(angleDelta(direction, wind.windFromRad)) <= wind.noGoHalfAngleRad;
  const enemy = n.role === 'pirate' ? 'Pirate' : 'Escort';
  let tactic = enemy + ' in pursuit';
  if (stale) tactic = 'Checking course…';
  else if (n.tactic === 'retreat') tactic = enemy + ' breaking off';
  else if (aiming) {
    // The warning can expire before the opponent has completed its turn.
    const offBeam = Math.abs(Math.abs(angleDelta(contact.heading, bearing)) - Math.PI / 2);
    tactic = offBeam <= (rules.fireArcDeg * Math.PI) / 180 ? 'Enemy guns trained' : enemy + ' turning to fire';
    if (lead) tactic += ' · ' + lead + ' s';
  } else if (d.phase === 'countdown') {
    tactic = escort ? 'Escort coming to your aid' : oars ? 'Head start · Use oars' : 'Head start · Make sail';
  } else if (n.tactic === 'reload') tactic = enemy + ' reloading' + (reload ? ' · ' + reload + ' s' : '');
  return { tactic, aiming, heading: course(direction), oars, metres: Math.max(0, Math.ceil(distance)), stale, escort };
}

/** Give a bearing between polls using the two accepted courses. The server
 * tests individual stations and the led target again when the order reaches it. */
export function sight(
  d: Duel,
  plan: MovementPlan,
  opponent: MovementPlan | undefined,
  now: number,
  stamped: number,
  wind?: EscapeWind,
) {
  const own = evaluatePlan(plan, now);
  const target = opponent?.actorId === d.opponentId ? evaluatePlan(opponent, now) : undefined;
  const bearing = target ? Math.atan2(target.x - own.x, target.z - own.z) : undefined;
  const range = target ? Math.hypot(target.x - own.x, target.z - own.z) : d.rangeM;
  const side = bearing === undefined ? d.side : Math.sin(bearing - own.h) < 0 ? 'port' : 'starboard';
  const beam = own.h + (side === 'port' ? -Math.PI / 2 : Math.PI / 2);
  const error = bearing === undefined ? d.errorDeg : (angleDelta(beam, bearing) * 180) / Math.PI;
  const ammo = d.reserve + d.pairs * rules.roundsPerPair;
  const stale = now - stamped > 3500;
  const ready = d.phase === 'fighting' && now < d.endMs && !stale && !!target && ammo > 0 && d.maxRangeM > 0;
  // Reloads belong to one battery. Never promise that a newly exposed bank
  // has the same number of loaded guns as the other side.
  const loaded = side === d.side ? d.ready : 0;
  const hold = !loaded || range > d.maxRangeM || Math.abs(error) > rules.fireArcDeg;
  const turn = (error > 0 ? 'Starboard ' : 'Port ') + Math.ceil(Math.abs(error)) + '°';
  const flight = range / gunnery.flightMps + Math.max(0, loaded - 1) * gunnery.rippleSec;
  const lead = target && evaluatePlan(opponent!, now + Math.ceil(flight * 1000));
  const leadAngle = lead && angleDelta(beam, Math.atan2(lead.x - own.x, lead.z - own.z));
  const aligned = leadAngle !== undefined && Math.abs((leadAngle * 180) / Math.PI) <= gunnery.layDegrees;
  const safeAim = d.maxRangeM > 0 && aligned && Math.abs(error) <= rules.fireArcDeg && range <= d.maxRangeM;
  const reload = seconds(stamped + d.reloadMs, now);
  let advice: string;
  if (stale || !target) advice = 'Checking position…';
  else if (d.npc && !d.maxRangeM) advice = 'No guns';
  else if (d.npc && !ammo) advice = 'Out of shot';
  else if (d.phase === 'countdown') advice = 'Stand by';
  else if (now >= d.endMs) advice = 'Cease fire';
  else if (!ammo) advice = 'Out of shot';
  else if (range > d.maxRangeM) advice = 'Close to ' + d.maxRangeM + ' m';
  else if (Math.abs(error) > rules.fireArcDeg) advice = turn;
  else if (reload && !loaded && side === d.side) advice = 'Reloading · ' + reload + ' s';
  else if (hold) advice = 'Checking guns…';
  else if (safeAim) advice = 'On target';
  else if (leadAngle !== undefined && !aligned)
    advice = (leadAngle > 0 ? 'Starboard ' : 'Port ') + Math.ceil((Math.abs(leadAngle) * 180) / Math.PI) + '°';
  else advice = 'Uncertain shot';
  return {
    side,
    patrol:
      d.npc && target && bearing !== undefined
        ? patrolAdvice(d, own, { bearing, range, heading: target.h }, now, stamped, wind)
        : undefined,
    loaded,
    advice,
    ammo,
    range: Math.round(range),
    safeAim,
    canFire: ready && !hold,
    escape: bearing === undefined ? '' : course(bearing + Math.PI),
    timer: seconds(d.phase === 'countdown' ? d.startMs : d.endMs, now),
  };
}

export const outcome: Record<Duel['result'], string> = {
  '': '',
  victory: 'Victory',
  defeat: 'Defeat',
  draw: 'Draw',
  escaped: 'You sailed clear',
  withdrew: 'Opponent sailed clear',
  sheltered: 'Sheltered waters',
  disconnected: 'Contact lost',
  expired: 'Time expired',
  declined: 'Duel declined',
  cancelled: 'Invitation withdrawn',
  interrupted: 'Duel interrupted',
};

export function landedAt(shot: Volley) {
  return Math.max(...shot.rounds.map((r) => r.dueMs));
}

/** Match Duel::advance. Safety, the clock and a successful NPC withdrawal
 * take priority over a round due in the same millisecond. Only a decisive
 * hit or an empty magazine ends combat after resolving that group of rounds. */
export function lastImpact(d: Duel) {
  if (!d.result) return Infinity;
  const resolvedByShot =
    (d.result === 'victory' && (!d.npc || d.opponentHull === 0)) ||
    d.result === 'defeat' ||
    (d.result === 'draw' && d.resolvedMs < d.endMs);
  return resolvedByShot ? d.resolvedMs : d.resolvedMs - 1;
}

/** When the first ball ends the fight, later balls are still in flight
 * and cannot count towards the gunnery log. */
export function resolvedShots(volleys: Volley[], cutoff: number): Volley[] {
  return volleys.flatMap((v) => {
    const rounds = v.rounds.filter((r) => r.dueMs <= cutoff);
    return rounds.length ? [{ ...v, rounds }] : [];
  });
}

export function shotReport(
  shot: Volley,
  opponentId: number,
  confirmed: number,
  visible = confirmed,
  escortId?: number,
) {
  const ours = shot.actorId !== opponentId;
  const escort = shot.actorId === escortId;
  const through = Math.min(confirmed, visible);
  const damage = shot.rounds.reduce((sum, r) => sum + (r.dueMs <= through ? r.damage : 0), 0);
  const done = through >= landedAt(shot);
  if (damage) return (escort ? 'Escort hit' : ours ? 'Hit' : 'Hull hit') + ' · −' + damage + (done ? '' : '…');
  if (done) return escort ? 'Escort missed' : ours ? 'Your shots missed' : 'Enemy missed';
  if (shot.rounds.some((r) => r.dueMs <= visible && r.damage)) return ours ? 'Impact…' : 'Hull struck…';
  if (shot.rounds.some((r) => r.dueMs <= visible)) return 'Splash…';
  return escort ? 'Escort fired' : ours ? 'Broadside away' : 'Incoming fire';
}

/** Match the counters to the rendered ripple. A late defender can already
 * have the new hull total before the first flash. Withhold confirmed damage
 * until that ball arrives. Never subtract an unconfirmed prediction. */
export function scoreboard(d: Duel, confirmed: number, now: number, impacts: ReadonlyMap<number, number>) {
  let own = d.hull,
    other = d.opponentHull;
  const recent = new Map<number, { seq: number; incoming: boolean; landed: boolean; label: string }>();
  for (const v of d.volleys) {
    const end = landedAt(v);
    // Recover if the effect did not render (hidden tab, unavailable asset,
    // rebase or a rejoin). A replay can start up to 1.6s after arrival.
    const visible = now > end + 2200 ? now : (impacts.get(v.seq) ?? 0);
    const incoming = v.actorId === d.opponentId;
    for (const r of v.rounds) {
      if (r.dueMs > visible && r.dueMs <= confirmed) {
        if (incoming) own += r.damage;
        else other += r.damage;
      }
    }
    if (confirmed - end > 3700 || (recent.get(v.actorId)?.seq ?? -1) > v.seq) continue;
    recent.set(v.actorId, {
      seq: v.seq,
      incoming,
      landed: Math.min(visible, confirmed) >= end,
      label: shotReport(v, d.opponentId, confirmed, visible, d.npc?.escort?.id),
    });
  }
  return {
    own: Math.min(own, d.npc?.startHull ?? rules.hull),
    other: Math.min(other, rules.hull),
    recent: [...recent.values()],
  };
}
