import { knotsToMs } from '@aos/contracts';
import book from '@shared/data/economy/lab-contracts.json';
import { MAX_MINOR, type TradeLabData } from './data';
import { piracy } from './piracy';
import type { RegionalEvents } from './regionalDay';
import { checkDock, formatMoney, withUnits, type Refusal, type ShipReading, type TradeLabSave } from './rules';

export const contracts = book;
export const contractKinds = ['rescue', 'catch', 'warrant'] as const;
export type ContractKind = (typeof contractKinds)[number];
export type Assignment = { readonly premium?: true } & (
  | {
      readonly kind: 'rescue';
      readonly siteIndex?: number;
      readonly lineAt: number | null;
      readonly aboardAt: number | null;
      readonly landedAt?: number;
    }
  | { readonly kind: 'catch'; readonly caught: number; readonly bigHaul: boolean }
  | { readonly kind: 'warrant'; readonly proof: 'sunk' | 'captured' | 'driven-off' | null }
);
export interface ContractLog {
  readonly active: Assignment | null;
  readonly completed: Readonly<Record<ContractKind, number>>;
  readonly last: {
    readonly id: number;
    readonly kind: ContractKind;
    readonly port: string;
    readonly bonus: boolean;
    readonly premium?: true;
    readonly reputation: number;
  } | null;
}
export type ContractCommand =
  | { readonly action: 'accept'; readonly kind: ContractKind; readonly id: number }
  | { readonly action: 'abandon' | 'line' | 'deliver'; readonly id: number };

const blank: ContractLog = { active: null, completed: { rescue: 0, catch: 0, warrant: 0 }, last: null };
const refuse = (reason: string): Refusal => ({ ok: false, reason });
type Result = Refusal | { ok: true; save: TradeLabSave; message: string };

export function rescueSite(log: ContractLog = blank, events?: RegionalEvents) {
  // Old saves and the fixed replay use the original order. Never move a boat once accepted.
  const index = log.active?.kind === 'rescue' ? log.active.siteIndex : events?.rescueIndex;
  return book.rescue.sites[index ?? log.completed.rescue % book.rescue.sites.length]!;
}

function lineRefusal(save: TradeLabSave, ship: ShipReading): string {
  const { rangeM, maxSpeedKn } = book.rescue;
  const { pos } = rescueSite(save.contracts);
  if (save.dockedAt || save.cast || save.encounter) return 'Cast off, stow the nets and clear the pursuit.';
  if (!(Math.hypot(ship.pos.x - pos.x, ship.pos.z - pos.z) <= rangeM)) return 'Close to ' + rangeM + ' m.';
  if (!(Math.abs(ship.speedMs) <= knotsToMs(maxSpeedKn))) return 'Slow to ' + maxSpeedKn + ' kn.';
  return '';
}

function qualifies(active: Assignment, save: TradeLabSave) {
  switch (active.kind) {
    case 'rescue':
      return active.aboardAt !== null;
    case 'catch':
      return active.caught >= book.catch.units && (save.hold[book.catch.commodity] ?? 0) >= book.catch.units;
    case 'warrant':
      return active.proof !== null;
  }
}
function earnedBonus(active: Assignment, now: number) {
  switch (active.kind) {
    case 'rescue':
      return active.aboardAt !== null && (active.landedAt ?? now) - active.aboardAt <= book.rescue.quickReturnSec;
    case 'catch':
      return active.bigHaul;
    case 'warrant':
      return active.proof === 'captured';
  }
}
export function contractPay(kind: ContractKind, bonus: boolean, premium = false): number {
  return book[kind].payMinor + (bonus ? book[kind].bonusMinor : 0) + (premium ? book.premiumMinor : 0);
}

function canBrowseContracts(save: TradeLabSave, ship: ShipReading, data: TradeLabData, atTavern: boolean) {
  return atTavern && !!save.dockedAt && !save.cast && !save.encounter && checkDock(data, ship, save.dockedAt).ok;
}

export function contractSnapshot(
  save: TradeLabSave,
  ship: ShipReading,
  now: number,
  data: TradeLabData,
  events?: RegionalEvents,
  atTavern = false,
) {
  const log = save.contracts ?? blank;
  const { active } = log;
  const rescue = active?.kind === 'rescue' ? active : null;
  const canBrowse = canBrowseContracts(save, ship, data, atTavern);
  const site = rescue || canBrowse ? rescueSite(log, events) : null;
  const target = active && active.kind !== 'rescue' ? book[active.kind].port : null;
  const ready = !!active && qualifies(active, save);
  return {
    ...log,
    nextId: save.nextActionId,
    canBrowse,
    canAccept: canBrowse && !active,
    featured: canBrowse ? (events?.featured ?? null) : null,
    site,
    target,
    ready,
    atDestination: ready && !!save.dockedAt && (!target || target === save.dockedAt),
    bonus: !!active && earnedBonus(active, now),
    canAbandon: !!active && !(rescue && (rescue.lineAt !== null || rescue.aboardAt !== null)),
    distanceM: site ? Math.hypot(site.pos.x - ship.pos.x, site.pos.z - ship.pos.z) : null,
    lineRefusal: rescue?.aboardAt === null && rescue.lineAt === null ? lineRefusal(save, ship) : '',
    transferSec: !rescue || rescue.lineAt === null ? 0 : Math.max(0, now - rescue.lineAt),
    returnSec:
      !rescue || rescue.aboardAt === null || rescue.landedAt !== undefined
        ? 0
        : Math.max(0, Math.ceil(rescue.aboardAt + book.rescue.quickReturnSec - now)),
  };
}

/** Qualifying arrival time stays fixed even if the purse cannot take payment yet. */
export function recordLanding(save: TradeLabSave, now: number): TradeLabSave {
  const active = save.contracts?.active;
  if (active?.kind !== 'rescue' || active.aboardAt === null || active.landedAt !== undefined || !save.dockedAt)
    return save;
  return withAssignment(save, { ...active, landedAt: now });
}

function withAssignment(save: TradeLabSave, active: Assignment | null): TradeLabSave {
  return { ...save, contracts: { ...(save.contracts ?? blank), active } };
}

/** A turn-in checks the actual berth, objective, goods and wallet together. No reward comes from the HUD. */
export function deliverContract(save: TradeLabSave, ship: ShipReading, now: number, data: TradeLabData): Result {
  const log = save.contracts;
  const port = save.dockedAt;
  if (!log?.active || !port || !checkDock(data, ship, port).ok || save.encounter || save.cast)
    return refuse('Dock to deliver.');
  const active = log.active;
  const { kind } = active;
  if (!qualifies(active, save) || (kind !== 'rescue' && book[kind].port !== port))
    return refuse('Check your contract and destination.');
  const bonus = earnedBonus(active, now);
  const pay = contractPay(kind, bonus, active.premium);
  if (save.purseMinor > MAX_MINOR - pay) return refuse('Make room in your purse for the contract payment.');
  if (save.nextActionId >= Number.MAX_SAFE_INTEGER) return refuse('No more contract orders available.');
  const reputation = Math.min(book[kind].reputation, piracy.limit - save.captain.reputation);
  const receipt = {
    id: save.nextActionId,
    kind,
    bonus,
    port,
    reputation,
    ...(active.premium && { premium: true as const }),
  };
  const completed = { ...log.completed, [kind]: log.completed[kind] + 1 };
  return {
    ok: true,
    save: {
      ...save,
      contracts: { active: null, completed, last: receipt },
      nextActionId: save.nextActionId + 1,
      captain: { ...save.captain, reputation: save.captain.reputation + reputation },
      purseMinor: save.purseMinor + pay,
      hold: kind === 'catch' ? withUnits(save.hold, book.catch.commodity, -book.catch.units) : save.hold,
    },
    message: book[kind].title + ' · +' + formatMoney(pay, data.currency) + (bonus ? ' including bonus.' : '.'),
  };
}

export function commandContract(
  save: TradeLabSave,
  ship: ShipReading,
  now: number,
  data: TradeLabData,
  order: ContractCommand,
  events?: RegionalEvents,
  atTavern = false,
): Result {
  if (order.id !== save.nextActionId || order.id >= Number.MAX_SAFE_INTEGER) return refuse('That order has expired.');
  if (save.encounter || save.cast) return refuse('Finish the pursuit or haul the nets first.');
  if (order.action === 'deliver') return deliverContract(save, ship, now, data);
  const active = save.contracts?.active;
  const accept = (next: Assignment | null, message: string): Result => ({
    ok: true,
    save: { ...withAssignment(save, next), nextActionId: order.id + 1 },
    message,
  });

  if (order.action === 'accept') {
    if (active) return refuse('You already have a contract.');
    if (!contractKinds.includes(order.kind)) return refuse('Unknown contract.');
    if (!canBrowseContracts(save, ship, data, atTavern)) return refuse('Visit a tavern in town to accept a contract.');
    const text = book[order.kind].title + ' accepted.';
    const terms = events?.featured === order.kind ? { premium: true as const } : {};
    switch (order.kind) {
      case 'rescue':
        return accept(
          { ...terms, kind: 'rescue', ...(events && { siteIndex: events.rescueIndex }), lineAt: null, aboardAt: null },
          text,
        );
      case 'catch':
        return accept({ ...terms, kind: 'catch', caught: 0, bigHaul: false }, text);
      case 'warrant':
        return accept({ ...terms, kind: 'warrant', proof: null }, text);
    }
  }
  if (!active) return refuse('No active contract.');
  if (order.action === 'abandon') {
    if (!contractSnapshot(save, ship, now, data).canAbandon) return refuse('Bring the survivors safely ashore.');
    return accept(null, 'Contract released. No payment made.');
  }
  if (order.action !== 'line' || active.kind !== 'rescue' || active.lineAt !== null || active.aboardAt !== null)
    return refuse('No boat waiting for a line.');
  const reason = lineRefusal(save, ship);
  return reason ? refuse(reason) : accept({ ...active, lineAt: now }, 'Line fast. Hold steady.');
}

/** No per-step save writes. Only losing the line or completing the transfer changes state. */
export function watchRescue(
  save: TradeLabSave,
  ship: ShipReading,
  now: number,
): { save: TradeLabSave; message: string } | null {
  const active = save.contracts?.active;
  if (active?.kind !== 'rescue' || active.lineAt === null) return null;
  if (lineRefusal(save, ship))
    return {
      save: withAssignment(save, { ...active, lineAt: null }),
      message: 'Line slipped. Slow down and try again.',
    };
  if (now - active.lineAt < book.rescue.transferSec) return null;
  return {
    save: withAssignment(save, { ...active, lineAt: null, aboardAt: active.lineAt + book.rescue.transferSec }),
    message: 'Survivors aboard. Dock at either port.',
  };
}

export function recordHaul(save: TradeLabSave, commodityId: string, units: number): TradeLabSave {
  const active = save.contracts?.active;
  if (active?.kind !== 'catch' || commodityId !== book.catch.commodity || !units) return save;
  return withAssignment(save, {
    ...active,
    caught: Math.min(book.catch.units, active.caught + units),
    bigHaul: active.bigHaul || units >= book.catch.bonusHaul,
  });
}

/** Only an outcome earned after acceptance counts. Parley payments and a timed escape give no proof. */
export function recordWarrant(before: TradeLabSave, after: TradeLabSave, menaced = false): TradeLabSave {
  const active = before.contracts?.active;
  const e = after.encounter;
  if (active?.kind !== 'warrant' || active.proof === 'captured' || !before.encounter || before.encounter.outcome || !e)
    return after;
  if (e.outcome !== 'victory' && !(menaced && e.outcome === 'escaped')) return after;
  const proof = menaced ? 'driven-off' : e.enemy ? 'captured' : 'sunk';
  return active.proof && proof !== 'captured' ? after : withAssignment(after, { ...active, proof });
}
