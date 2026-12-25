import terms from '@shared/data/economy/factions.json';
import { noteDeed } from './captainLog/soloLog';
import { crewWorked } from './company/soloCompany';
import { company, type Faction } from './fleet';
import { together, type SoloStore } from './soloStore';
import { readTrade, soloTradeKey } from './soloTrade';
import type { Contact } from './traffic';

export type SignalAction = keyof typeof terms.actions;
export type SignalOrder = {
  commandId: string;
  epoch: number;
  sequence: number;
  targetId: number;
  action: SignalAction;
};
type Exchange = { targetId: number; appliedAtMs: number };
export type Standing = {
  sequence: number;
  reputation: number;
  paid: number;
  appliedAtMs: number;
  recent: Exchange[];
};
type Receipt = Omit<SignalOrder, 'epoch'> &
  Exchange & { change: number; silverMinor: number; reputation: number; duel?: unknown };
export const neutral: Standing = { sequence: 0, reputation: 0, paid: 0, appliedAtMs: 0, recent: [] };
const historyLimit = Math.ceil(terms.sameShipMs / terms.cooldownMs);
const day = (ms: number) => Math.floor(ms / 86400000);
export const hailRange = terms.rangeM;
export const paidRemaining = (s: Standing, now: number) =>
  terms.paidPerDay - (day(s.appliedAtMs) === day(now) ? s.paid : 0);

/** The side a whole fleet belongs to. Between the two member steps it belongs to neither. */
export type Side = Faction | 'Neutral';

// Mirror Faction/SignalRules: standing-parity.json checks both.
export function playerFaction(score: number): Side {
  if (score <= -terms.member) return 'Pirates';
  return score >= terms.member ? 'Merchants' : 'Neutral';
}

export function standingStep(score: number): { side: Side; label: string } {
  const side = playerFaction(score);
  if (side !== 'Neutral') return { side, label: side + (Math.abs(score) >= terms.trust ? ' · Trusted' : '') };
  return { side, label: side + (score ? ` · Leaning ${score < 0 ? 'Pirate' : 'Merchant'}` : '') };
}

export const allegiance = (score: number) => standingStep(score).label;

export function admits(access: string, side: Side) {
  const sides: Record<string, string[]> = terms.access;
  return Object.hasOwn(sides, access) && sides[access]!.includes(side);
}

/** Whether NPC crews of a faction treat this fleet as a rival: challenges, tolls and refused news. */
export function hostile(crew: Faction, side: Side) {
  const rivals: string[] = terms.hostile[crew];
  return rivals.includes(side);
}

export function signalOffers(s: Standing, faction: Faction, now: number) {
  return (Object.keys(terms.actions) as SignalAction[]).flatMap((action) => {
    const offer = terms.actions[action];
    if (offer.target !== faction || !admits(offer.access, playerFaction(s.reputation))) return [];
    const trusted = 'trusted' in offer && (faction === 'Merchants' ? s.reputation : -s.reputation) >= terms.trust;
    const silverMinor = paidRemaining(s, now) ? offer.silverMinor + (trusted ? terms.bonusMinor : 0) : 0;
    const reputation = Math.max(-100, Math.min(100, s.reputation + offer.reputation));
    return [
      {
        action,
        label: trusted ? offer.trusted : offer.label,
        silverMinor,
        reputation,
        change: reputation - s.reputation,
      },
    ];
  });
}

export function waitSeconds(s: Standing, id: number, now: number) {
  if (!s.sequence) return 0;
  const last = s.recent.find((entry) => entry.targetId === id);
  const ready = Math.max(s.appliedAtMs + terms.cooldownMs, last ? last.appliedAtMs + terms.sameShipMs : 0);
  return Math.max(0, Math.ceil((ready - now) / 1000));
}

function integer(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}
export function readStanding(value: unknown) {
  const s = value as Standing | undefined;
  if (
    !s ||
    !integer(s.sequence, 0) ||
    !integer(s.reputation, -100, 100) ||
    !integer(s.appliedAtMs, 0) ||
    !integer(s.paid, 0, terms.paidPerDay) ||
    !Array.isArray(s.recent) ||
    s.recent.length > historyLimit ||
    s.recent.some(
      (entry) => !entry || !integer(entry.targetId, -2000000000, -1) || !integer(entry.appliedAtMs, 0, s.appliedAtMs),
    )
  )
    throw Error('Could not read faction standing.');
  return s;
}
/** The parts of a damaged standing that `readStanding` accepts, on top of a neutral one. */
export function mendStanding(value: unknown): { save: Standing; lost: boolean } {
  const reads = (s: unknown) => {
    try {
      return readStanding(s);
    } catch {
      return undefined;
    }
  };
  const whole = reads(value);
  if (whole) return { save: whole, lost: false };
  const { recent, ...parts } = (value ?? {}) as Partial<Record<keyof Standing, unknown>>;
  let save = neutral;
  for (const part of ['sequence', 'reputation', 'appliedAtMs', 'paid'] as const)
    save = reads({ ...save, [part]: parts[part] }) ?? save;
  for (const entry of Array.isArray(recent) ? (recent as unknown[]) : [])
    save = reads({ ...save, recent: [...save.recent, entry] }) ?? save;
  return { save, lost: true };
}

export function readSignalReply(value: unknown, order?: SignalOrder) {
  const reply = value as { standing: unknown; receipt: Receipt | null };
  const standing = readStanding(reply?.standing);
  const receipt = reply.receipt;
  if (
    order &&
    (!receipt ||
      receipt.commandId !== order.commandId ||
      receipt.action !== order.action ||
      receipt.targetId !== order.targetId ||
      receipt.sequence !== order.sequence + 1 ||
      receipt.sequence > standing.sequence ||
      !integer(receipt.silverMinor, 0, 1000000000000) ||
      !integer(receipt.change, -100, 100) ||
      !integer(receipt.reputation, -100, 100))
  )
    throw Error('Check the last signal.');
  return { standing, receipt };
}

// Keep the purse and last signal in the same record as markets, fishing and the shipyard.
type Log = {
  purse: number;
  hold: Record<string, number>;
  markets: Record<string, unknown>;
  standing?: Standing;
  lastSignal?: Receipt & { epoch: number };
};
function log(store: SoloStore): Log {
  return readTrade(store);
}
/** A story moves the fleet's opinion without a signal. */
export function swayed(value: unknown, change: number): Standing {
  const before = readStanding(value ?? neutral);
  const reputation = Math.max(-100, Math.min(100, before.reputation + change));
  return reputation === before.reputation ? before : { ...before, sequence: before.sequence + 1, reputation };
}
export function localStanding(store: SoloStore) {
  return readStanding(log(store).standing ?? neutral);
}

export function soloSignal(store: SoloStore, order: SignalOrder, contacts: readonly Contact[], clockMs: number) {
  return together(store, (draft) => signalled(draft, order, contacts, clockMs));
}
function signalled(store: SoloStore, order: SignalOrder, contacts: readonly Contact[], clockMs: number) {
  // The shared sea's estimated clock can include fractions of a millisecond on guest voyages.
  const now = Math.floor(clockMs);
  if (
    !integer(now, 0) ||
    !integer(order.epoch, 0, 4294967295) ||
    !integer(order.sequence, 0, 4294967295) ||
    !/^[A-Za-z0-9_-]{16,64}$/.test(order.commandId)
  )
    throw Error('Invalid signal order.');
  const save = log(store);
  const before = readStanding(save.standing ?? neutral);
  const last = save.lastSignal;
  if (last?.commandId === order.commandId) {
    if (
      last.epoch !== order.epoch ||
      last.targetId !== order.targetId ||
      last.action !== order.action ||
      last.sequence !== order.sequence + 1
    )
      throw Error('That order number has been used.');
    return { standing: before, receipt: last };
  }
  if (order.sequence !== before.sequence) throw Error('Your standing changed. Check the latest terms.');
  const contact = contacts.find((c) => c.kind === 'NPC' && c.id === order.targetId);
  if (
    !contact ||
    !integer(contact.id, -2000000000, -1) ||
    !Number.isFinite(contact.range) ||
    contact.range < 0 ||
    contact.range > hailRange ||
    !contact.passage ||
    contact.passage.faction !== company(-contact.id).faction
  )
    throw Error('That ship is no longer within hailing distance.');
  if (waitSeconds(before, contact.id, now)) throw Error('Wait for the flags to come down.');
  const offer = signalOffers(before, contact.passage.faction, now).find((o) => o.action === order.action);
  if (!offer || (!offer.change && !offer.silverMinor)) throw Error('That signal is unavailable.');
  if (!integer(save.purse, 0, 1000000000000 - offer.silverMinor)) throw Error('Check your purse before signalling.');
  const { change, silverMinor, reputation } = offer;
  const exchange = { targetId: contact.id, appliedAtMs: now };
  const standing: Standing = {
    sequence: before.sequence + 1,
    reputation,
    appliedAtMs: now,
    paid: terms.paidPerDay - paidRemaining(before, now) + Number(silverMinor > 0),
    recent: [exchange, ...before.recent].slice(0, historyLimit),
  };
  const receipt = { ...order, ...exchange, sequence: standing.sequence, silverMinor, change, reputation };
  store.setItem(
    soloTradeKey,
    JSON.stringify({ ...save, purse: save.purse + silverMinor, standing, lastSignal: receipt }),
  );
  noteDeed(store, { type: 'signal', action: order.action, reputation, silver: silverMinor }, now);
  crewWorked(store, 'signal', { total: silverMinor });
  return { standing, receipt };
}
