/**
 * Versioned lab save. The browser holds it, so a loaded save is untrusted input: anything that fails
 * validation is discarded for a fresh save rather than repaired.
 */
import type { Encounter } from './encounter';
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

export function serializeSave(save: TradeLabSave): string {
  return JSON.stringify(save);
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
  const loss = e.lastLoss;
  if (
    loss !== undefined &&
    (!isObject(loss) ||
      !within(loss.at, 0, t) ||
      !['ram', 'hit', 'block', 'repelled'].includes(loss.cause as string) ||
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
  const raidedUntil: Record<string, number> = {};
  if (v.raidedUntil !== undefined) {
    if (!isObject(v.raidedUntil)) return bad('raid cooldown');
    for (const [id, until] of Object.entries(v.raidedUntil)) {
      if (!merchantFleet.some((m) => m.id === id) || !clock(until) || until > v.clockSec + piracy.cooldownSec)
        return bad('raid cooldown');
      raidedUntil[id] = until;
    }
  }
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
      patrolUntil,
      patrolPlan,
      nextActionId: v.nextActionId,
      cooldowns,
    },
  };
}
