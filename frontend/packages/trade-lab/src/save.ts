/**
 * Versioned lab save. The browser holds it, so a loaded save is untrusted input: anything that fails
 * validation is discarded for a fresh save rather than repaired.
 */
import type { Encounter } from './encounter';
import { contracts, contractKinds, type Assignment, type ContractKind, type ContractLog } from './contracts';
import { possibleCastCentre } from './dailyFishing';
import { merchantFleet, piracy } from './piracy';
import { patrol } from './patrol';
import { fleet, isHull, isItem, newCaptain, STARTER, shipPrices } from './shipyard';
import { occupiedSlots } from './inventory';
import { holdMassKg } from './rules';
import { MAX_MINOR, type TradeLabData } from './data';
import type { FishingCast, TradeLabSave } from './rules';

/** Bump the suffix with any incompatible change to `TradeLabSave`. */
export const SAVE_KEY = 'aos.tradeLab.v1';
const MAX_HELD_UNITS = 10_000_000;
const MAX_CLOCK_SEC = 1e10;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const clock = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MAX_CLOCK_SEC;
const count = (v: unknown, max: number): v is number =>
  Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= max;

const isKind = (k: unknown): k is ContractKind => contractKinds.some((id) => id === k);

function readAssignment(v: unknown, now: number): Assignment | null | undefined {
  if (v === null) return null;
  if (!isObject(v) || (v.premium !== undefined && v.premium !== true)) return;
  const terms = v.premium ? { premium: true as const } : {};
  switch (v.kind) {
    case 'rescue': {
      const { lineAt, aboardAt, siteIndex, landedAt } = v;
      // The persisted frame can be just past the deadline. The startup observation
      // checks speed and distance again before finishing an overdue transfer.
      if (lineAt !== null && (!clock(lineAt) || lineAt > now || aboardAt !== null)) return;
      if (aboardAt !== null && (!clock(aboardAt) || aboardAt > now)) return;
      if (siteIndex !== undefined && !count(siteIndex, contracts.rescue.sites.length - 1)) return;
      if (landedAt !== undefined && (!clock(landedAt) || aboardAt === null || landedAt < aboardAt || landedAt > now))
        return;
      return {
        ...terms,
        kind: v.kind,
        lineAt,
        aboardAt,
        ...(siteIndex !== undefined && { siteIndex }),
        ...(landedAt !== undefined && { landedAt }),
      };
    }
    case 'catch':
      if (
        !count(v.caught, contracts.catch.units) ||
        typeof v.bigHaul !== 'boolean' ||
        (v.bigHaul && v.caught < contracts.catch.units)
      )
        return;
      return { ...terms, kind: v.kind, caught: v.caught, bigHaul: v.bigHaul };
    case 'warrant':
      if (v.proof === null || v.proof === 'sunk' || v.proof === 'captured' || v.proof === 'driven-off')
        return { ...terms, kind: v.kind, proof: v.proof };
  }
}

function readContracts(data: TradeLabData, v: unknown, now: number, next: number): ContractLog | undefined {
  if (!isObject(v) || !isObject(v.completed)) return;
  const active = readAssignment(v.active, now);
  if (active === undefined || (active && next < 2)) return;
  const { rescue, catch: fish, warrant } = v.completed;
  if (!count(rescue, next) || !count(fish, next) || !count(warrant, next)) return;
  const completed = { rescue, catch: fish, warrant };
  const n = rescue + fish + warrant;
  if (n > (next - 1) / 2) return;
  const receipt = v.last;
  if (!n && receipt === null) return { active, completed, last: null };
  if (!isObject(receipt)) return;
  const { id, kind, port, bonus, reputation, premium } = receipt;
  if (
    !isKind(kind) ||
    !completed[kind] ||
    !count(id, next - 1) ||
    id < 2 * n ||
    typeof port !== 'string' ||
    !data.settlement(port) ||
    (kind !== 'rescue' && port !== contracts[kind].port) ||
    typeof bonus !== 'boolean' ||
    (premium !== undefined && premium !== true) ||
    !count(reputation, contracts[kind].reputation)
  )
    return;
  return { active, completed, last: { id, kind, port, bonus, reputation, ...(premium && { premium: true as const }) } };
}

export function serializeSave(save: TradeLabSave): string {
  return JSON.stringify(save);
}

function merchantTimers(source: unknown, now: number): Record<string, number> | null {
  const timers: Record<string, number> = {};
  if (source === undefined) return timers;
  if (!isObject(source)) return null;
  for (const [id, until] of Object.entries(source)) {
    if (!merchantFleet.some((m) => m.id === id) || !clock(until) || until > now + piracy.cooldownSec) return null;
    timers[id] = until;
  }
  return timers;
}

function validEncounter(e: unknown): e is Encounter {
  const within = (v: unknown, min: number, max: number) => clock(v) && v >= min && v <= max;
  if (
    !isObject(e) ||
    !count(e.id, Number.MAX_SAFE_INTEGER) ||
    !e.id ||
    !count(e.revision, 512) ||
    !count(e.originHull, patrol.hull) ||
    e.originHull < patrol.minimumHull ||
    !count(e.enemy, patrol.enemyHull) ||
    !count(e.amount, patrol.enemyHull) ||
    typeof e.patched !== 'boolean' ||
    !isObject(e.pos) ||
    !within(e.pos.x, patrol.centre.x - 900, patrol.centre.x + 900) ||
    !within(e.pos.z, patrol.centre.z - 900, patrol.centre.z + 900) ||
    !within(e.heading, -50, 50) ||
    !within(e.elapsed, 0, patrol.pursuitSec + patrol.boardSec + 9) ||
    !clock(e.elapsed)
  )
    return false;
  const t = e.elapsed;
  if (e.touching !== undefined && typeof e.touching !== 'boolean') return false;
  if (e.retryAt !== undefined && !within(e.retryAt, 0, t + patrol.retrySec)) return false;
  if (e.wounded !== undefined && !count(e.wounded, 8)) return false;
  const { approachSec, warningSec, latchSec, recoverySec, hullCost } = patrol.rush;
  const afterSec = e.rushAfterSec === undefined ? patrol.rush.afterSec : e.rushAfterSec;
  if (
    typeof afterSec !== 'number' ||
    !Number.isInteger(afterSec) ||
    !within(afterSec, patrol.rush.afterSec, patrol.rush.afterSec + patrol.rush.maxDelaySec)
  )
    return false;
  if (e.rushEndedAt !== undefined && !within(e.rushEndedAt, afterSec, Math.min(t, patrol.pursuitSec))) return false;
  if (e.rush !== undefined) {
    const r = e.rush;
    if (
      !isObject(r) ||
      (r.stage !== 'approach' && r.stage !== 'latched') ||
      !clock(r.until) ||
      r.until <= t ||
      r.until >= patrol.pursuitSec ||
      e.rushEndedAt !== undefined ||
      e.boardAt !== 0 ||
      e.outcome !== null ||
      !e.revision ||
      (clock(e.retryAt) && e.retryAt > t) ||
      e.attackAt !== t + recoverySec
    )
      return false;
    const approaching = r.stage === 'approach';
    const duration = approaching ? approachSec : latchSec;
    if (
      r.until < afterSec + (approaching ? 0 : warningSec) + duration ||
      r.until > t + duration ||
      (approaching && r.until + latchSec >= patrol.pursuitSec)
    )
      return false;
  }
  const loss = e.lastLoss;
  if (e.event === 'cut' || e.event === 'evaded' || e.event === 'overrun') {
    if (
      !clock(e.rushEndedAt) ||
      e.rushEndedAt !== e.eventAt ||
      e.rushEndedAt < afterSec + warningSec ||
      (e.event !== 'evaded' && e.retryAt !== e.rushEndedAt + patrol.retrySec) ||
      (e.event === 'overrun'
        ? !isObject(loss) || loss.cause !== 'overrun' || loss.amount !== e.amount || !e.wounded
        : e.amount !== 0)
    )
      return false;
  }
  const g = e.grapple;
  if (
    g !== undefined &&
    (!isObject(g) ||
      !count(g.chance, 95) ||
      g.chance < 5 ||
      !count(g.roll, 100) ||
      !g.roll ||
      (g.side !== 1 && g.side !== -1) ||
      (g.direction !== 1 && g.direction !== -1))
  )
    return false;
  if (
    loss !== undefined &&
    (!isObject(loss) ||
      !within(loss.at, 0, t) ||
      !['ram', 'hit', 'block', 'repelled', 'overrun'].includes(loss.cause as string) ||
      (loss.cause === 'overrun' && (loss.at !== e.rushEndedAt || !count(loss.amount, hullCost))) ||
      !count(loss.amount, patrol.hull) ||
      !loss.amount)
  )
    return false;
  const impact = e.impact;
  if (
    impact !== undefined &&
    (!isObject(impact) ||
      !count(impact.power, patrol.impact.cap) ||
      !count(impact.taken, patrol.impact.cap) ||
      !isObject(impact.at) ||
      !within(impact.at.x, patrol.centre.x - 900, patrol.centre.x + 900) ||
      !within(impact.at.z, patrol.centre.z - 900, patrol.centre.z + 900))
  )
    return false;
  return (
    within(e.attackAt, 0, t + 8) &&
    within(e.reloadAt, 0, t + patrol.reloadSec) &&
    (e.deckAt === undefined || within(e.deckAt, 0, t + patrol.deckReloadSec)) &&
    (e.firedFrom === undefined || e.firedFrom === 'Bow' || e.firedFrom === 'Port' || e.firedFrom === 'Starboard') &&
    within(e.braceAt, -20, t) &&
    within(e.ramAt, -20, t) &&
    within(e.boardAt, 0, t + patrol.boardSec) &&
    within(e.eventAt, 0, t) &&
    [
      null,
      'fire',
      'deck',
      'cut',
      'evaded',
      'overrun',
      'ram',
      'scrape',
      'repelled',
      'board',
      'brace',
      'patch',
      'hit',
      'miss',
      'block',
      'captured',
      'lost',
    ].includes(e.event as string | null) &&
    [null, 'victory', 'defeat', 'escaped'].includes(e.outcome as string | null) &&
    (e.enemy > 0 || e.outcome === 'victory' || e.outcome === 'defeat') &&
    (e.outcome !== 'victory' || e.enemy === 0 || e.event === 'captured')
  );
}

function readCast(data: TradeLabData, v: unknown, nextActionId: number): FishingCast | null | undefined {
  if (v === null) return null;
  if (!isObject(v)) return undefined;
  const ground = typeof v.groundId === 'string' ? data.ground(v.groundId) : undefined;
  if (
    !ground ||
    (v.centre !== undefined && !possibleCastCentre(ground, v.centre)) ||
    !count(v.id, Number.MAX_SAFE_INTEGER) ||
    v.id < 1 ||
    v.id >= nextActionId ||
    typeof v.commodityId !== 'string' ||
    !ground.catches.some((c) => c.commodityId === v.commodityId && c.unitsPerHour === v.unitsPerHour) ||
    !clock(v.startSec) ||
    typeof v.bout !== 'boolean'
  )
    return undefined;
  return {
    id: v.id,
    groundId: ground.id,
    // Earlier saves predate rotating grounds. Load against the original chart before applying today's draw.
    centre: v.centre === undefined ? { ...ground.centre } : { x: v.centre.x, z: v.centre.z },
    commodityId: v.commodityId,
    unitsPerHour: v.unitsPerHour as number,
    startSec: v.startSec,
    bout: v.bout,
  };
}

/** A valid save, or null with the reason it was rejected. A missing save is not a problem. */
export function parseSave(
  data: TradeLabData,
  text: string | null,
): { readonly save: TradeLabSave | null; readonly problem: string | null } {
  if (text === null) return { save: null, problem: null };
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { save: null, problem: 'Lab save is not JSON' };
  }
  const bad = (what: string) => ({ save: null, problem: `Lab save rejected: ${what}` });
  if (!isObject(v) || v.version !== 1) return bad('unknown version');
  if (!clock(v.clockSec)) return bad('clock');
  if (!count(v.purseMinor, MAX_MINOR)) return bad('purse');
  const hold: Record<string, number> = {};
  const entrepot: Record<string, number> = {};
  for (const [name, inventory] of [
    ['hold', hold],
    ['entrepot', entrepot],
  ] as const) {
    const source = v[name];
    if (name === 'entrepot' && source === undefined) continue;
    if (!isObject(source)) return bad(name);
    for (const [id, n] of Object.entries(source)) {
      if (!data.commodity(id) || !count(n, MAX_HELD_UNITS) || n === 0) return bad(`${name} entry ${id}`);
      inventory[id] = n;
    }
  }
  if (occupiedSlots(data, entrepot) > data.entrepotSlots) return bad('entrepôt capacity');
  const storedOilUnits = v.storedOilUnits === undefined ? 0 : v.storedOilUnits;
  if (!count(storedOilUnits, entrepot['olive-oil'] ?? 0)) return bad('stored oil');
  const c: unknown = v.captain === undefined ? newCaptain() : v.captain;
  if (
    !isObject(c) ||
    !isHull(c.hull) ||
    !Array.isArray(c.owned) ||
    c.owned.length > Object.keys(shipPrices).length ||
    !c.owned.every(isItem) ||
    !c.owned.includes(STARTER) ||
    !c.owned.includes(c.hull) ||
    new Set(c.owned).size !== c.owned.length ||
    (c.victories !== undefined && !count(c.victories, Number.MAX_SAFE_INTEGER)) ||
    typeof c.guide !== 'boolean' ||
    !count(c.oilUnits, hold['olive-oil'] ?? 0) ||
    !count(c.profitMinor, MAX_MINOR)
  )
    return bad('captain');
  const damage: Partial<Record<typeof c.hull, number>> = {};
  if (c.damage !== undefined) {
    if (!isObject(c.damage)) return bad('hull damage');
    for (const [id, loss] of Object.entries(c.damage)) {
      if (!isHull(id) || !c.owned.includes(id) || !count(loss, patrol.hull - 1)) return bad('hull damage');
      damage[id] = loss;
    }
  }
  const reputation = c.reputation === undefined ? 0 : c.reputation;
  if (typeof reputation !== 'number' || !Number.isInteger(reputation) || Math.abs(reputation) > piracy.limit)
    return bad('reputation');
  const raidedUntil = merchantTimers(v.raidedUntil, v.clockSec);
  const menacedUntil = merchantTimers(v.menacedUntil, v.clockSec);
  const bribedUntil = merchantTimers(v.bribedUntil, v.clockSec);
  if (!raidedUntil || !menacedUntil || !bribedUntil) return bad('merchant cooldown');
  const captain = {
    reputation,
    damage,
    hull: c.hull,
    owned: c.owned,
    victories: c.victories ?? 0,
    guide: c.guide,
    oilUnits: c.oilUnits,
    profitMinor: c.profitMinor,
  };
  if (holdMassKg(data, hold) > fleet[c.hull].cargoCapacityKg) return bad('overloaded hull');
  if (v.dockedAt !== null && (typeof v.dockedAt !== 'string' || !data.settlement(v.dockedAt))) return bad('dock');
  if (!count(v.nextActionId, Number.MAX_SAFE_INTEGER) || v.nextActionId < 1) return bad('action id');
  const patrolPlan = v.patrolPlan === undefined ? 0 : v.patrolPlan;
  if (!count(patrolPlan, patrol.tactics.length - 1)) return bad('patrol plan');
  const patrolUntil = v.patrolUntil ?? null;
  if (patrolUntil !== null && (!clock(patrolUntil) || patrolUntil > v.clockSec + patrol.respawnSec))
    return bad('patrol cooldown');
  let encounter: Encounter | null = null;
  if (v.encounter !== undefined && v.encounter !== null) {
    const e = v.encounter;
    if (!validEncounter(e) || e.id !== v.nextActionId - 1 || v.dockedAt || v.cast) return bad('encounter');
    if (e.plunder !== undefined) {
      if (e.outcome !== 'defeat' || !isObject(e.plunder)) return bad('plunder');
      for (const [id, n] of Object.entries(e.plunder)) {
        if (!data.commodity(id) || !count(n, MAX_HELD_UNITS) || !n) return bad('plunder');
      }
      for (const { id } of data.commodities) {
        const lost = e.plunder[id] ?? 0;
        const before = (hold[id] ?? 0) + lost;
        if (before > MAX_HELD_UNITS || lost !== Math.ceil(before / patrol.plunderDivisor)) return bad('plunder');
      }
    }
    if ((e.wounded ?? 0) > patrol.crew[c.hull] - 2) return bad('crew');
    const captured = e.outcome === 'victory' && e.enemy > 0;
    if (
      (captured && (hold[patrol.prize.commodity] ?? 0) < patrol.prize.units) ||
      (e.outcome === 'victory'
        ? patrolUntil === null || v.purseMinor < (captured ? patrol.captureMinor : patrol.bountyMinor)
        : (patrolUntil !== null && patrolUntil > v.clockSec) || v.purseMinor > MAX_MINOR - patrol.bountyMinor)
    )
      return bad('battle settlement');
    // Release grapples from the old guaranteed-capture rules without awarding a prize.
    encounter = e.boardAt && !e.grapple ? { ...e, boardAt: 0, event: 'lost', eventAt: e.elapsed } : e;
    if (
      e.boardAt &&
      e.grapple &&
      (e.event !== 'board' ||
        e.outcome !== null ||
        e.boardAt < e.elapsed ||
        Math.abs(e.boardAt - e.eventAt - patrol.boardSec) > 0.001 ||
        holdMassKg(data, hold) + data.commodity(patrol.prize.commodity)!.unitMassKg * patrol.prize.units >
          fleet[c.hull].cargoCapacityKg)
    )
      return bad('grapple');
  }
  const cast = readCast(data, v.cast, v.nextActionId);
  if (cast === undefined) return bad('cast');
  if (cast && cast.startSec > v.clockSec) return bad('cast starts in the future');
  const log = readContracts(data, v.contracts, v.clockSec, v.nextActionId);
  if (v.contracts !== undefined && !log) return bad('contracts');
  if (log?.active?.kind === 'rescue' && log.active.lineAt !== null && (cast || encounter || v.dockedAt))
    return bad('rescue transfer');
  if (!isObject(v.cooldowns)) return bad('cooldowns');
  const cooldowns: Record<string, number> = {};
  for (const [id, until] of Object.entries(v.cooldowns)) {
    if (!data.ground(id) || !clock(until) || until > v.clockSec + data.fishing.cooldownSec)
      return bad(`cooldown ${id}`);
    cooldowns[id] = until;
  }
  return {
    problem: null,
    save: {
      version: 1,
      ...(log ? { contracts: log } : {}),
      captain,
      voyage: v.voyage,
      clockSec: v.clockSec,
      purseMinor: v.purseMinor,
      hold,
      entrepot,
      storedOilUnits,
      dockedAt: v.dockedAt,
      cast,
      encounter,
      raidedUntil,
      menacedUntil,
      bribedUntil,
      patrolUntil,
      patrolPlan,
      nextActionId: v.nextActionId,
      cooldowns,
    },
  };
}
