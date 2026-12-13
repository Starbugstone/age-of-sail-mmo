import { boardingOdds } from './boarding';
import { hullContact } from './hullContact';
import { angleDelta, scheduleHash, type Vec2 } from '@aos/contracts';
import { MAX_MINOR, type TradeLabData } from './data';
import { piracy } from './piracy';
import { patrol as p } from './patrol';
import { condition, fleet } from './shipyard';
import { formatMoney, holdSpaceUnits, withUnits, type Refusal, type ShipReading, type TradeLabSave } from './rules';

export const orders = ['fire', 'brace', 'patch', 'cut', 'board', 'deck'] as const;
export type Order = (typeof orders)[number];
export const shortcuts = { fire: '1', brace: '2', patch: '3', cut: '4', board: '5', deck: '6' } as const;
type Event =
  Order | 'ram' | 'scrape' | 'repelled' | 'hit' | 'miss' | 'block' | 'captured' | 'lost' | 'evaded' | 'overrun';
type Outcome = 'defeat' | 'victory' | 'escaped';
export interface Encounter {
  readonly id: number;
  readonly revision: number;
  readonly elapsed: number;
  readonly originHull: number;
  readonly enemy: number;
  readonly pos: Vec2;
  readonly heading: number;
  readonly attackAt: number;
  readonly reloadAt: number;
  readonly deckAt?: number;
  readonly firedFrom?: 'Bow' | 'Port' | 'Starboard';
  readonly braceAt: number;
  readonly boardAt: number;
  readonly rushAfterSec?: number;
  readonly rush?: { stage: 'approach' | 'latched'; until: number };
  readonly rushEndedAt?: number;
  readonly ramAt: number;
  readonly touching?: boolean;
  readonly impact?: { at: Vec2; power: number; taken: number };
  readonly grapple?: { chance: number; roll: number; side: number; direction: number };
  readonly retryAt?: number;
  readonly wounded?: number;
  readonly patched: boolean;
  readonly outcome: Outcome | null;
  readonly event: Event | null;
  readonly eventAt: number;
  readonly amount: number;
  readonly lastLoss?: { at: number; cause: 'ram' | 'hit' | 'block' | 'repelled' | 'overrun'; amount: number };
  readonly plunder?: Readonly<Record<string, number>>;
}
export type ParleyAction = 'trade' | 'menace' | 'bribe';
export interface ParleyOption {
  readonly action: ParleyAction;
  readonly label: string;
  readonly terms: string;
  readonly reason: string;
}
export type BattleCommand =
  { action: 'engage'; id: number } | { action: Order | ParleyAction; id: number; revision: number };
type Success = { ok: true; save: TradeLabSave; message: string };
const refuse = (reason: string): Refusal => ({ ok: false, reason });
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
export const patrolDistance = (pos: Vec2) => dist(pos, p.centre);
const forward = (heading: number) => ({ x: Math.sin(heading), z: Math.cos(heading) });
export function patrolPose(now: number, plan: number) {
  const ai = p.tactics[plan]!;
  const phase = ((ai.side * now * ai.speed) / 42) % (2 * Math.PI);
  return {
    pos: { x: p.centre.x + 42 * Math.sin(phase), z: p.centre.z + 42 * Math.cos(phase) },
    heading: phase + (ai.side * Math.PI) / 2,
  };
}
function geometry(e: Encounter, ship: ShipReading) {
  const facing = forward(ship.headingRad ?? 0);
  const x = e.pos.x - ship.pos.x,
    z = e.pos.z - ship.pos.z;
  const range = Math.hypot(x, z);
  const ahead = (x * facing.x + z * facing.z) / Math.max(range, 0.01);
  const broadside = Math.abs(ahead) < 0.65;
  const fireDamage = range > 48 ? 18 : broadside ? 32 : 26;
  const battery = broadside ? (x * facing.z - z * facing.x > 0 ? 'Starboard' : 'Port') : ahead > 0 ? 'Bow' : null;
  return { range, broadside, fireDamage, ahead, battery } as const;
}
function decision(
  e: Encounter,
  ship: ShipReading,
  range: number,
): 'grappled' | 'staggered' | 'withdraw' | 'pursuit' | 'press' | 'circle' | 'rush' {
  if (e.boardAt) return 'grappled';
  if (e.elapsed - e.ramAt < 2) return 'staggered';
  if (e.rush) return 'rush';
  if (recovering(e)) return 'withdraw';
  if (e.retryAt && e.retryAt - e.elapsed > p.retrySec - 3) return 'withdraw';
  if (e.enemy <= p.withdrawHull && range < 55 && e.attackAt - e.elapsed > 2) return 'withdraw';
  if (range > 52) return 'pursuit';
  if (ship.speedMs < 1.6 || (e.attackAt - e.elapsed < 3 && e.enemy > p.withdrawHull)) return 'press';
  return 'circle';
}
function recovering(e: Encounter) {
  return e.rushEndedAt !== undefined && e.elapsed - e.rushEndedAt < p.rush.recoverySec;
}
function tacticSpeed(
  save: TradeLabSave,
  e: Encounter,
  ship: ShipReading,
  tactic: ReturnType<typeof decision>,
  elapsed = e.elapsed,
) {
  const speed = p.tactics[save.patrolPlan]!.speed;
  if (elapsed - e.ramAt < 2) return 0.6;
  if (e.rush?.stage === 'latched') return 0;
  if (tactic === 'rush' || recovering(e)) {
    const bearing = Math.atan2(ship.pos.x - e.pos.x, ship.pos.z - e.pos.z);
    const facing = Math.cos(bearing - e.heading);
    // Turn away before making way again. During the run, brake short of a ram.
    if (recovering(e)) return speed * Math.max(0, -facing);
    const { gap } = hullContact(save.captain.hull, ship, e.pos, e.heading, 0);
    return Math.max(0, Math.min(speed * 1.5 * facing, gap - 3));
  }
  return speed * (tactic === 'pursuit' ? 1.42 : tactic === 'withdraw' ? 1.16 : 1);
}
function options(save: TradeLabSave, e: Encounter, ship: ShipReading, prizeFits: boolean) {
  const { range, fireDamage, battery } = geometry(e, ship);
  const { hull } = condition(save.captain);
  const patch = Math.min(p.patch, Math.floor((e.originHull - hull) / 2));
  const tactic = decision(e, ship, range);
  const speed = tacticSpeed(save, e, ship, tactic);
  const contact = hullContact(save.captain.hull, ship, e.pos, e.heading, speed);
  // A short projection along the current headings, independent of boarding eligibility.
  const collisionRisk = !e.touching && contact.power > 0 && contact.gap < contact.closing * p.braceSec;
  const odds = boardingOdds(save);
  const wait = (at: number) => Math.max(0, at - e.elapsed);
  const seconds = (n: number) => n.toFixed(1) + ' s';
  const latched = e.rush?.stage === 'latched' && contact.gap <= p.breakGapM;
  const retry = wait(e.retryAt ?? 0);
  let board = '';
  if (!prizeFits) board = 'Hold too full';
  else if (retry) board = seconds(retry);
  else if (!latched && contact.gap > p.boardGapM) board = 'Close to 6 m';
  else if (!latched && contact.gap > 0.05 && Math.abs(contact.closing) > 2) board = 'Slow approach';
  const reason: Record<Order, string> = {
    fire: wait(e.reloadAt) ? seconds(wait(e.reloadAt)) : range > p.rangeM ? 'Out of range' : !battery ? 'Use deck' : '',
    deck: wait(e.deckAt ?? 0) ? seconds(wait(e.deckAt ?? 0)) : range > p.rangeM ? 'Out of range' : '',
    brace: wait(e.braceAt + p.braceRecoverySec) ? seconds(wait(e.braceAt + p.braceRecoverySec)) : '',
    patch: e.patched ? 'Kit spent' : patch <= 0 ? 'No damage' : '',
    cut: latched ? '' : 'No lines',
    board,
  };
  if (e.boardAt) for (const key of orders) reason[key] = 'Boarding';
  return { reason, battery, fireDamage, patch, odds, gap: Math.max(0, contact.gap), tactic, collisionRisk };
}
export function battleSnapshot(save: TradeLabSave, ship: ShipReading, now: number, prizeFits: boolean) {
  const distanceM = patrolDistance(ship.pos);
  const e = save.encounter;
  return {
    raider: e ?? ((save.patrolUntil ?? now) > now ? null : patrolPose(now, save.patrolPlan)),
    ...condition(save.captain),
    distanceM,
    inRange: distanceM <= p.radiusM,
    cooldownSec: Math.max(0, Math.ceil((save.patrolUntil ?? now) - now)),
    nextId: save.nextActionId,
    prizeFits,
    battle: e && {
      ...e,
      ...geometry(e, ship),
      ...options(save, e, ship, prizeFits),
      rush: e.rush ? { stage: e.rush.stage, remaining: e.rush.until - e.elapsed } : null,
      braced: e.elapsed < e.braceAt + p.braceSec,
      incoming: Math.max(0, e.attackAt - e.elapsed),
      captured: e.outcome === 'victory' && e.enemy > 0,
    },
  };
}

function resolve(save: TradeLabSave, e: Encounter, now: number, hull: number): TradeLabSave {
  const { captain } = save;
  const damage = { ...captain.damage, [captain.hull]: p.hull - (hull || p.rescueHull) };
  const outcome: Outcome | null = !hull ? 'defeat' : !e.enemy || e.event === 'captured' ? 'victory' : e.outcome;
  const encounter = { ...e, outcome, rush: outcome ? undefined : e.rush };
  const next = { ...save, encounter, captain: { ...captain, damage } };
  if (outcome === 'victory') {
    const { commodity, units } = p.prize;
    return {
      ...next,
      captain: {
        ...next.captain,
        reputation: Math.min(piracy.limit, captain.reputation + piracy.recovery),
        victories: Math.min(Number.MAX_SAFE_INTEGER, captain.victories + 1),
      },
      purseMinor: save.purseMinor + (e.enemy ? p.captureMinor : p.bountyMinor),
      hold: e.enemy ? { ...save.hold, [commodity]: (save.hold[commodity] ?? 0) + units } : save.hold,
      patrolUntil: now + p.respawnSec,
    };
  }
  if (outcome === 'defeat') {
    const hold: Record<string, number> = {};
    const plunder: Record<string, number> = {};
    for (const [id, n] of Object.entries(save.hold)) {
      plunder[id] = Math.ceil(n / p.plunderDivisor);
      const left = n - plunder[id];
      if (left) hold[id] = left;
    }
    return {
      ...next,
      encounter: { ...encounter, plunder },
      hold,
      captain: { ...next.captain, oilUnits: Math.min(captain.oilUnits, hold['olive-oil'] ?? 0) },
    };
  }
  return next;
}

function event(e: Encounter, kind: Event | null, amount = 0): Encounter {
  const next = { ...e, event: kind, eventAt: e.elapsed, amount, revision: e.revision + 1 };
  if (kind === 'ram' || kind === 'hit' || kind === 'block' || kind === 'repelled' || kind === 'overrun') {
    const taken = kind === 'ram' ? e.impact?.taken : amount;
    if (taken) return { ...next, lastLoss: { at: e.elapsed, cause: kind, amount: taken } };
  }
  return next;
}

function releaseRush(e: Encounter): Encounter {
  if (!e.rush) return e;
  return { ...e, rush: undefined, rushEndedAt: e.elapsed, attackAt: e.elapsed + p.rush.recoverySec };
}

function advanceRush(save: TradeLabSave, e: Encounter, gap: number, hull: number, now: number): TradeLabSave {
  const { rush, elapsed } = e;
  if (!rush) {
    const until = elapsed + p.rush.approachSec;
    return {
      ...save,
      encounter: event({ ...e, attackAt: elapsed + p.rush.recoverySec, rush: { stage: 'approach', until } }, null),
    };
  }
  if (rush.stage === 'approach') {
    const remaining = rush.until - elapsed;
    if (gap <= p.boardGapM && remaining > 0 && remaining <= p.rush.approachSec - p.rush.warningSec) {
      const until = elapsed + p.rush.latchSec;
      return { ...save, encounter: event({ ...e, rush: { stage: 'latched', until } }, null) };
    }
    if (elapsed < rush.until) return { ...save, encounter: e };
  } else if (gap <= p.breakGapM) {
    // Getting clear on the last tick beats the deadline.
    if (elapsed < rush.until) return { ...save, encounter: e };
    const loss = Math.min(hull, p.rush.hullCost);
    const wounded = Math.min(p.crew[save.captain.hull] - 2, (e.wounded ?? 0) + 1);
    const end = { ...releaseRush(e), wounded, retryAt: elapsed + p.retrySec };
    return resolve(save, event(end, 'overrun', loss), now, hull - loss);
  }
  return { ...save, encounter: event(releaseRush(e), 'evaded') };
}

/** One fixed sailing tick. The raider pursues, then turns across the player's course. */
export function advanceBattle(save: TradeLabSave, ship: ShipReading, now: number, dt: number): TradeLabSave {
  const current = save.encounter;
  if (!current || dt <= 0) return save;
  if (current.outcome) {
    if (current.elapsed - current.eventAt >= 8) {
      return {
        ...save,
        encounter: null,
        patrolPlan: current.outcome === 'victory' ? (save.patrolPlan + 1) % p.tactics.length : save.patrolPlan,
        patrolUntil: current.outcome === 'victory' ? save.patrolUntil : now + 45,
      };
    }
    const move = current.outcome === 'victory' ? 0 : 4 * dt;
    const d = forward(current.heading);
    return {
      ...save,
      encounter: {
        ...current,
        elapsed: current.elapsed + dt,
        pos: { x: current.pos.x + d.x * move, z: current.pos.z + d.z * move },
      },
    };
  }
  const ai = p.tactics[save.patrolPlan]!;
  const elapsed = current.elapsed + dt;
  const dx = ship.pos.x - current.pos.x,
    dz = ship.pos.z - current.pos.z;
  const range = Math.hypot(dx, dz);
  if (
    !current.boardAt &&
    (range > p.breakOffM || elapsed >= p.pursuitSec || patrolDistance(ship.pos) > p.radiusM + 150)
  )
    return { ...save, encounter: event({ ...current, rush: undefined, outcome: 'escaped' }, null) };
  const { hull } = condition(save.captain);
  if (current.boardAt && current.grapple) {
    const g = current.grapple;
    const yaw = ship.headingRad ?? 0;
    const timeLeft = current.boardAt - current.elapsed;
    const fraction = Math.min(1, dt / Math.max(dt, timeLeft - (p.boardSec - p.haulSec)));
    const heading = current.heading + angleDelta(current.heading, yaw + (g.direction < 0 ? Math.PI : 0)) * fraction;
    const span = g.side * ((fleet[save.captain.hull].beamM + fleet['three-mast-trader'].beamM) / 2 + 3.1);
    const pos = {
      x: current.pos.x + fraction * (dx + span * Math.cos(yaw)),
      z: current.pos.z + fraction * (dz - span * Math.sin(yaw)),
    };
    const contact = hullContact(save.captain.hull, ship, pos, heading, 0);
    const e = { ...current, elapsed, heading, pos: contact.corrected, attackAt: elapsed + 4 };
    if (contact.gap > p.breakGapM || range > p.breakOffM)
      return { ...save, encounter: event({ ...e, boardAt: 0, retryAt: elapsed + p.retrySec }, 'lost') };
    if (elapsed < e.boardAt) return { ...save, encounter: e };
    const end = { ...e, boardAt: 0, touching: false };
    if (g.roll <= g.chance) return resolve(save, event(end, 'captured'), now, hull);
    const wounded = Math.min(
      p.crew[save.captain.hull] - 2,
      (e.wounded ?? 0) + Math.ceil(p.crew[save.captain.hull] / 4),
    );
    return resolve(
      save,
      event({ ...end, wounded, retryAt: elapsed + p.retrySec }, 'repelled', Math.min(p.repelCost, hull)),
      now,
      Math.max(0, hull - p.repelCost),
    );
  }
  const tactic = decision(current, ship, range);
  const lead = forward(ship.headingRad ?? 0);
  const intercept = tactic === 'pursuit' || tactic === 'rush' ? Math.min(range * 0.35, ship.speedMs * 4) : 0;
  const offset =
    tactic === 'withdraw'
      ? Math.PI
      : tactic === 'pursuit' || tactic === 'rush'
        ? 0
        : ai.side * Math.min(2.3, Math.max(0, 1.57 + ((tactic === 'press' ? 21 : 35) - range) * 0.09));
  const target = Math.atan2(dx + lead.x * intercept, dz + lead.z * intercept) + offset;
  const error = target - current.heading;
  const maxTurn = current.rush?.stage === 'latched' ? 0 : (tactic === 'rush' || recovering(current) ? 0.44 : 0.21) * dt;
  const turn = Math.min(maxTurn, Math.max(-maxTurn, Math.atan2(Math.sin(error), Math.cos(error))));
  const heading = current.heading + turn;
  const speed = tacticSpeed(save, current, ship, tactic, elapsed);
  const dir = forward(heading);
  const pos = { x: current.pos.x + dir.x * speed * dt, z: current.pos.z + dir.z * speed * dt };
  const contact = hullContact(save.captain.hull, ship, pos, heading, speed);
  const separation = dist(contact.corrected, ship.pos);
  const axis = Math.atan2(contact.corrected.x - ship.pos.x, contact.corrected.z - ship.pos.z);
  const touching = contact.gap <= 0 || (!!current.touching && contact.gap < p.impact.resetM);
  let e: Encounter = { ...current, pos: contact.corrected, heading, elapsed, touching };
  if (e.rush) e = { ...e, attackAt: elapsed + p.rush.recoverySec };
  if (touching && !current.touching && elapsed - current.ramAt >= p.impact.resetSec && (!e.rush || contact.power)) {
    if (!contact.power) return { ...save, encounter: event(e, 'scrape') };
    const dealt = Math.min(e.enemy, contact.dealt),
      taken = Math.min(hull, elapsed < e.braceAt + p.braceSec ? Math.ceil(contact.taken * 0.6) : contact.taken);
    const impact = { at: contact.at, power: contact.power, taken };
    return resolve(
      save,
      event(
        {
          ...releaseRush(e),
          impact,
          ramAt: elapsed,
          enemy: e.enemy - dealt,
          attackAt: Math.max(e.attackAt, elapsed + 2),
        },
        'ram',
        dealt,
      ),
      now,
      hull - taken,
    );
  }
  if (
    e.rush ||
    (e.rushEndedAt === undefined &&
      elapsed >= (e.rushAfterSec ?? p.rush.afterSec) &&
      elapsed + p.rush.approachSec + p.rush.latchSec < p.pursuitSec &&
      elapsed >= (e.retryAt ?? 0) &&
      tactic !== 'staggered' &&
      e.enemy > p.withdrawHull &&
      separation <= p.rush.rangeM)
  )
    return advanceRush(save, e, contact.gap, hull, now);
  // Hold fire until in range and allow a warning before a new pass.
  if (separation > p.rangeM && e.attackAt < elapsed + 3) e = { ...e, attackAt: elapsed + 3 };
  if (elapsed >= e.attackAt) {
    const braced = elapsed < e.braceAt + p.braceSec;
    // A ship crossing the raider's bow is harder to hit than one caught abeam.
    const bearing = Math.abs(Math.cos(axis - heading));
    const incoming = bearing > 0.88 ? 14 : separation < 32 ? 28 : 18;
    const loss = Math.min(hull, braced ? Math.ceil(incoming / 5) : incoming);
    e = event({ ...e, attackAt: elapsed + ai.intervalSec }, !loss ? 'miss' : braced ? 'block' : 'hit', loss);
    return resolve(save, e, now, hull - loss);
  }
  return { ...save, encounter: e };
}

export function parleyOptions(save: TradeLabSave, data: TradeLabData): readonly ParleyOption[] {
  const e = save.encounter;
  const blocked = !e
    ? 'Only during a pursuit.'
    : e.outcome
      ? 'Pursuit ended.'
      : e.boardAt
        ? 'Boarding in progress.'
        : '';
  const { wineUnits, bribeMinor } = p.parley;
  const option = (action: ParleyAction, label: string, terms: string, reason: string) =>
    Object.freeze({ action, label, terms, reason: blocked || reason });
  return Object.freeze([
    option(
      'trade',
      'Trade',
      `${wineUnits} casks of wine for safe passage`,
      (save.hold.wine ?? 0) < wineUnits ? `Need ${wineUnits} casks of wine aboard.` : '',
    ),
    option(
      'menace',
      'Menace',
      'Demand withdrawal without payment',
      !e || e.enemy > p.withdrawHull
        ? `${p.name} must have ${p.withdrawHull} hull or less.`
        : condition(save.captain).hull <= e.enemy
          ? 'Your hull must exceed theirs.'
          : '',
    ),
    option(
      'bribe',
      'Bribe',
      `${formatMoney(bribeMinor, data.currency)} for safe passage`,
      save.purseMinor < bribeMinor ? 'Not enough silver.' : '',
    ),
  ]);
}

export function commandBattle(
  save: TradeLabSave,
  ship: ShipReading,
  now: number,
  command: BattleCommand,
  data: TradeLabData,
  capacityKg: number,
  roll?: () => number,
  rushAfterSec?: number,
): Refusal | Success {
  const { hull } = condition(save.captain);
  if (command.action === 'engage') {
    if (save.encounter || command.id !== save.nextActionId || command.id >= Number.MAX_SAFE_INTEGER)
      return refuse('This patrol order has expired.');
    if (save.dockedAt || save.cast || ship.anchored || patrolDistance(ship.pos) > p.radiusM)
      return refuse('Sail into the patrol with anchor up and nets stowed.');
    if (hull < p.minimumHull) return refuse('Repair at a shipyard before hunting again.');
    if ((save.patrolUntil ?? now) > now) return refuse('The patrol area is clear.');
    if (save.purseMinor > MAX_MINOR - p.bountyMinor) return refuse('Make room in your purse for the bounty.');
    const ai = p.tactics[save.patrolPlan]!;
    const { pos, heading } = patrolPose(now, save.patrolPlan);
    const encounter: Encounter = {
      id: command.id,
      revision: 0,
      originHull: hull,
      ...(rushAfterSec !== undefined && { rushAfterSec }),
      pos,
      heading,
      elapsed: 0,
      enemy: p.enemyHull,
      attackAt: ai.firstSec,
      reloadAt: 0,
      deckAt: 0,
      braceAt: -20,
      ramAt: -20,
      boardAt: 0,
      patched: false,
      outcome: null,
      event: null,
      eventAt: 0,
      amount: 0,
    };
    return { ok: true, save: { ...save, encounter, nextActionId: command.id + 1 }, message: 'Pirates sighted.' };
  }
  const e = save.encounter;
  if (!e || command.id !== e.id || command.revision !== e.revision) return refuse('The fight has moved on.');

  if (e.outcome) return refuse('Order unavailable.');
  if (command.action === 'trade' || command.action === 'menace' || command.action === 'bribe') {
    const offer = parleyOptions(save, data).find((o) => o.action === command.action)!;
    if (offer.reason) return refuse(offer.reason);
    return {
      ok: true,
      save: {
        ...save,
        hold: command.action === 'trade' ? withUnits(save.hold, 'wine', -p.parley.wineUnits) : save.hold,
        purseMinor: save.purseMinor - (command.action === 'bribe' ? p.parley.bribeMinor : 0),
        encounter: event({ ...e, rush: undefined, outcome: 'escaped' }, null),
      },
      message: `${p.name} withdraws · ${command.action === 'menace' ? 'No payment' : offer.terms}`,
    };
  }
  if (!orders.includes(command.action)) return refuse('Order unavailable.');
  const fits = holdSpaceUnits(data, save.hold, capacityKg, p.prize.commodity) >= p.prize.units;
  const { reason, odds, patch, fireDamage, battery } = options(save, e, ship, fits);
  if (reason[command.action]) return refuse(reason[command.action]);
  let next = e;
  let health = hull;
  switch (command.action) {
    case 'deck': {
      const dealt = Math.min(e.enemy, p.deckDamage);
      next = event({ ...e, enemy: e.enemy - dealt, deckAt: e.elapsed + p.deckReloadSec }, 'deck', dealt);
      break;
    }
    case 'fire': {
      if (!battery) return refuse('Target astern');
      const dealt = Math.min(e.enemy, fireDamage);
      next = event(
        { ...e, enemy: e.enemy - dealt, firedFrom: battery, reloadAt: e.elapsed + p.reloadSec },
        'fire',
        dealt,
      );
      break;
    }
    case 'brace':
      next = event({ ...e, braceAt: e.elapsed }, 'brace');
      break;
    case 'patch':
      next = event({ ...e, patched: true }, 'patch', patch);
      health += patch;
      break;
    case 'cut':
      next = event({ ...releaseRush(e), retryAt: e.elapsed + p.retrySec }, 'cut');
      break;
    case 'board': {
      const yaw = ship.headingRad ?? 0;
      const side = Math.sign((e.pos.x - ship.pos.x) * Math.cos(yaw) - (e.pos.z - ship.pos.z) * Math.sin(yaw)) || 1;
      const direction = Math.cos(e.heading - yaw) >= 0 ? 1 : -1;
      const draw = roll?.() ?? 1 + (scheduleHash('boarding:' + e.id + ':' + e.revision) % 100);
      const grapple = { chance: odds.chance, roll: draw, side, direction };
      next = event({ ...releaseRush(e), grapple, boardAt: e.elapsed + p.boardSec }, 'board');
      break;
    }
  }
  return { ok: true, save: resolve(save, next, now, health), message: 'Order received.' };
}
