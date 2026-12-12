import { boardingOdds } from './boarding';
import { hullContact } from './hullContact';
import { angleDelta, scheduleHash, type Vec2 } from '@aos/contracts';
import { MAX_MINOR, type TradeLabData } from './data';
import { piracy } from './piracy';
import { patrol as p } from './patrol';
import { condition, fleet } from './shipyard';
import { holdSpaceUnits, type Refusal, type ShipReading, type TradeLabSave } from './rules';

export const orders = ['fire', 'brace', 'patch', 'board', 'deck'] as const;
export type Order = (typeof orders)[number];
export const shortcuts = { fire: '1', brace: '2', patch: '3', board: '5', deck: '6' } as const;
type Event = Order | 'ram' | 'scrape' | 'repelled' | 'hit' | 'miss' | 'block' | 'captured' | 'lost';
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
  readonly lastLoss?: { at: number; cause: 'ram' | 'hit' | 'block' | 'repelled'; amount: number };
  readonly plunder?: Readonly<Record<string, number>>;
}
export type BattleCommand = { action: 'engage'; id: number } | { action: Order; id: number; revision: number };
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
): 'grappled' | 'staggered' | 'withdraw' | 'pursuit' | 'press' | 'circle' {
  if (e.boardAt) return 'grappled';
  if (e.elapsed - e.ramAt < 2) return 'staggered';
  if (e.retryAt && e.retryAt - e.elapsed > p.retrySec - 3) return 'withdraw';
  if (e.enemy <= p.withdrawHull && range < 55 && e.attackAt - e.elapsed > 2) return 'withdraw';
  if (range > 52) return 'pursuit';
  if (ship.speedMs < 1.6 || (e.attackAt - e.elapsed < 3 && e.enemy > p.withdrawHull)) return 'press';
  return 'circle';
}
function tacticSpeed(tactic: ReturnType<typeof decision>, speed: number, staggered: boolean) {
  return staggered ? 0.6 : speed * (tactic === 'pursuit' ? 1.42 : tactic === 'withdraw' ? 1.16 : 1);
}
function options(save: TradeLabSave, e: Encounter, ship: ShipReading, prizeFits: boolean) {
  const { range, fireDamage, battery } = geometry(e, ship);
  const { hull } = condition(save.captain);
  const patch = Math.min(p.patch, Math.floor((e.originHull - hull) / 2));
  const tactic = decision(e, ship, range);
  const speed = tacticSpeed(tactic, p.tactics[save.patrolPlan]!.speed, tactic === 'staggered');
  const contact = hullContact(save.captain.hull, ship, e.pos, e.heading, speed);
  // A short projection along the current headings, independent of boarding eligibility.
  const collisionRisk = !e.touching && contact.power > 0 && contact.gap < contact.closing * p.braceSec;
  const odds = boardingOdds(save);
  const wait = (at: number) => Math.max(0, at - e.elapsed);
  const seconds = (n: number) => n.toFixed(1) + ' s';
  const reason: Record<Order, string> = {
    fire: wait(e.reloadAt) ? seconds(wait(e.reloadAt)) : range > p.rangeM ? 'Out of range' : !battery ? 'Use deck' : '',
    deck: wait(e.deckAt ?? 0) ? seconds(wait(e.deckAt ?? 0)) : range > p.rangeM ? 'Out of range' : '',
    brace: wait(e.braceAt + p.braceRecoverySec) ? seconds(wait(e.braceAt + p.braceRecoverySec)) : '',
    patch: e.patched ? 'Kit spent' : patch <= 0 ? 'No damage' : '',
    board: !prizeFits
      ? 'Hold too full'
      : wait(e.retryAt ?? 0)
        ? seconds(wait(e.retryAt ?? 0))
        : contact.gap > p.boardGapM
          ? 'Close to 6 m'
          : contact.gap > 0.05 && Math.abs(contact.closing) > 2
            ? 'Slow approach'
            : '',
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
  const encounter = { ...e, outcome };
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

function event(e: Encounter, kind: Event, amount = 0): Encounter {
  const next = { ...e, event: kind, eventAt: e.elapsed, amount, revision: e.revision + 1 };
  if (kind === 'ram' || kind === 'hit' || kind === 'block' || kind === 'repelled') {
    const taken = kind === 'ram' ? e.impact?.taken : amount;
    if (taken) return { ...next, lastLoss: { at: e.elapsed, cause: kind, amount: taken } };
  }
  return next;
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
    return { ...save, encounter: { ...current, outcome: 'escaped', eventAt: current.elapsed } };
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
  const intercept = tactic === 'pursuit' ? Math.min(range * 0.35, ship.speedMs * 4) : 0;
  const offset =
    tactic === 'withdraw'
      ? Math.PI
      : tactic === 'pursuit'
        ? 0
        : ai.side * Math.min(2.3, Math.max(0, 1.57 + ((tactic === 'press' ? 21 : 35) - range) * 0.09));
  const target = Math.atan2(dx + lead.x * intercept, dz + lead.z * intercept) + offset;
  const error = target - current.heading;
  const turn = Math.min(0.21 * dt, Math.max(-0.21 * dt, Math.atan2(Math.sin(error), Math.cos(error))));
  const heading = current.heading + turn;
  const speed = tacticSpeed(tactic, ai.speed, elapsed - current.ramAt < 2);
  const dir = forward(heading);
  const pos = { x: current.pos.x + dir.x * speed * dt, z: current.pos.z + dir.z * speed * dt };
  const contact = hullContact(save.captain.hull, ship, pos, heading, speed);
  const separation = dist(contact.corrected, ship.pos);
  const axis = Math.atan2(contact.corrected.x - ship.pos.x, contact.corrected.z - ship.pos.z);
  const touching = contact.gap <= 0 || (!!current.touching && contact.gap < p.impact.resetM);
  let e: Encounter = { ...current, pos: contact.corrected, heading, elapsed, touching };
  if (touching && !current.touching && elapsed - current.ramAt >= p.impact.resetSec) {
    if (!contact.power) return { ...save, encounter: event(e, 'scrape') };
    const dealt = Math.min(e.enemy, contact.dealt),
      taken = Math.min(hull, elapsed < e.braceAt + p.braceSec ? Math.ceil(contact.taken * 0.6) : contact.taken);
    const impact = { at: contact.at, power: contact.power, taken };
    return resolve(
      save,
      event(
        { ...e, impact, ramAt: elapsed, enemy: e.enemy - dealt, attackAt: Math.max(e.attackAt, elapsed + 2) },
        'ram',
        dealt,
      ),
      now,
      hull - taken,
    );
  }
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

export function commandBattle(
  save: TradeLabSave,
  ship: ShipReading,
  now: number,
  command: BattleCommand,
  data: TradeLabData,
  capacityKg: number,
  roll?: () => number,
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

  if (e.outcome || !orders.includes(command.action)) return refuse('Order unavailable.');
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
    case 'board': {
      const yaw = ship.headingRad ?? 0;
      const side = Math.sign((e.pos.x - ship.pos.x) * Math.cos(yaw) - (e.pos.z - ship.pos.z) * Math.sin(yaw)) || 1;
      const direction = Math.cos(e.heading - yaw) >= 0 ? 1 : -1;
      const draw = roll?.() ?? 1 + (scheduleHash('boarding:' + e.id + ':' + e.revision) % 100);
      const grapple = { chance: odds.chance, roll: draw, side, direction };
      next = event({ ...e, grapple, boardAt: e.elapsed + p.boardSec }, 'board');
      break;
    }
  }
  return { ok: true, save: resolve(save, next, now, health), message: 'Order received.' };
}
