/**
 * Versioned lab save. The browser holds it, so a loaded save is untrusted input: anything that fails
 * validation is discarded for a fresh save rather than repaired.
 */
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
  if (!isObject(v.hold)) return bad('hold');
  const hold: Record<string, number> = {};
  for (const [id, n] of Object.entries(v.hold)) {
    if (!data.commodity(id) || !count(n, MAX_HELD_UNITS) || n === 0) return bad(`hold entry ${id}`);
    hold[id] = n;
  }
  if (v.dockedAt !== null && (typeof v.dockedAt !== 'string' || !data.settlement(v.dockedAt))) return bad('dock');
  if (!count(v.nextActionId, Number.MAX_SAFE_INTEGER) || v.nextActionId < 1) return bad('action id');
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
      clockSec: v.clockSec,
      purseMinor: v.purseMinor,
      hold,
      dockedAt: v.dockedAt,
      cast,
      nextActionId: v.nextActionId,
      cooldowns,
    },
  };
}
