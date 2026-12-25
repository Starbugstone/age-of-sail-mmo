import data from '@shared/data/captain/callings/callings.json';
import rules from '@shared/data/captain/callings/rules.json';
import { patrons as people, works as asked } from '@shared/data/captain/callings/works.json';
import type { Deed, PathId } from '../captainLog/logRules';
import { traitById, type Trait } from '../company/traits';

/**
 * Commissions and callings (docs/commissions.md): when a leg is done, what finishing
 * pays and which traits a captain may carry. Mirrors backend/src/Calling/CallingRules.php; both pin
 * shared/data/captain/callings/parity.json. The papers on a board are drawn in boards.ts.
 */
export type CallingId = Exclude<PathId, 'chapter'>;
export type SpanId = 'hop' | 'crossing' | 'voyage';
export type LegKind = 'sell' | 'call' | 'near' | 'sight' | 'catch' | 'hail';
export interface End {
  readonly to: 'home' | 'there' | 'near';
  readonly name: string;
  readonly stake: string;
  /** Percent of the usual pay. */
  readonly pay: number;
  readonly friend?: string;
  readonly crosses?: string;
  /** The experience counts for this calling instead. */
  readonly calling?: CallingId;
  readonly done: string;
}
export interface Work {
  readonly id: string;
  readonly calling: CallingId;
  readonly patron: string;
  /** Whether it leads to a port, or to a sight: a place of note or a great port's landmark. */
  readonly there: 'port' | 'sight';
  readonly title: string;
  readonly ask: string;
  readonly brief: string;
  readonly legs: readonly LegKind[];
  readonly turn: string;
  readonly ends: readonly End[];
}
export interface Calling {
  readonly id: CallingId;
  readonly titles: readonly string[];
  /** The two pairs of traits, for the first and the second level. */
  readonly traits: readonly (readonly string[])[];
}
export interface Offer {
  /** Names this very paper: port, window and span. */
  readonly key: string;
  readonly work: string;
  readonly span: SpanId;
  readonly home: string;
  readonly there: string;
  readonly near: string | null;
  readonly good: string | null;
  readonly km: number;
  readonly nearKm: number;
  /** When the paper comes down, UTC ms. */
  readonly until: number;
}
/** A commission in hand. */
export interface Task extends Offer {
  readonly leg: number;
  /** Units sold, crates hauled or crews hailed in this leg. */
  readonly count: number;
  readonly crews: readonly number[];
  /** The end chosen, once all legs are done. */
  readonly end: 0 | 1 | null;
}
export interface TaskState {
  readonly rev: number;
  readonly now: Task | null;
}
/** What belongs to the captain for good, as the captain's row and a solo save keep it. */
export interface CallingRecord {
  readonly rev: number;
  readonly xp: Readonly<Partial<Record<CallingId, number>>>;
  readonly traits: readonly string[];
  /** 1 for a friend, -1 for a patron crossed. */
  readonly regard: Readonly<Record<string, number>>;
  /** Papers finished that still hang on their board, by the time they come down. */
  readonly taken: Readonly<Record<string, number>>;
}

export const callings = data.callings as readonly Calling[];
export const works = asked as readonly Work[];
export const patrons = people;
export type Patron = (typeof patrons)[number];
export const workById = new Map(works.map((w) => [w.id, w]));
export const patronById = new Map(patrons.map((p) => [p.id, p]));
export const { boardRank, windowTicks, pay: rates } = rules;
export const spans = rules.spans as readonly ((typeof rules.spans)[number] & { id: SpanId })[];
export const mostCarried = data.carried;
export const levels: readonly number[] = data.levels;
export const emptyRecord: CallingRecord = { rev: 0, xp: {}, traits: [], regard: {}, taken: {} };
export const noTask: TaskState = { rev: 0, now: null };
export const spanOf = (id: SpanId) => spans.find((s) => s.id === id)!;

export const legsOf = (offer: Offer) => workById.get(offer.work)!.legs;
/** How much of it a leg asks for. */
export function needed({ span }: Offer, leg: LegKind): number {
  const units: Partial<Record<LegKind, number>> = spanOf(span).units;
  return units[leg] ?? 1;
}
export const start = (state: TaskState, offer: Offer): TaskState => ({
  rev: state.rev + 1,
  now: { ...offer, leg: 0, count: 0, crews: [], end: null },
});
export const drop = (state: TaskState): TaskState => ({ rev: state.rev + 1, now: null });

/** All legs done: what is left is the decision, then the last port. */
export const turning = (task: Task) => task.leg >= legsOf(task).length;
/** What a verified deed moves in the commission in hand. The same state when it moves nothing. */
export function advance(state: TaskState, deed: Deed, port: string | null): TaskState {
  const task = state.now;
  if (!task || !workById.has(task.work) || turning(task)) return state;
  const leg = legsOf(task)[task.leg]!;
  let { count, crews } = task;
  const reached = (id: string | null) => 'id' in deed && deed.id === id;
  if (leg === 'sell' && deed.type === 'sale' && deed.good === task.good && port === task.there)
    count += deed.units ?? 0;
  else if (leg === 'catch' && deed.type === 'catch') count += deed.units;
  else if (leg === 'hail' && deed.type === 'hail' && !crews.includes(deed.ship)) {
    crews = [...crews, deed.ship];
    count++;
  } else if (
    (leg === 'call' && deed.type === 'port' && reached(task.there)) ||
    (leg === 'near' && deed.type === 'port' && reached(task.near)) ||
    (leg === 'sight' && (deed.type === 'place' || deed.type === 'landmark') && reached(task.there))
  )
    count++;
  if (count === task.count) return state;
  const done = count >= needed(task, leg);
  const now = done ? { ...task, leg: task.leg + 1, count: 0, crews: [] } : { ...task, count, crews };
  return { rev: state.rev + 1, now };
}

export const endOf = (offer: Offer, end: 0 | 1): End => workById.get(offer.work)!.ends[end]!;
/** The port where this end is handed over. */
export const portOf = (offer: Offer, end: 0 | 1) => offer[endOf(offer, end).to]!;
/** Kilometres of the whole commission. The three places lie on one line: home, there, near. */
export function lengthKm(offer: Offer, end: 0 | 1) {
  const at = { home: 0, there: offer.km, near: offer.km + offer.nearKm };
  const visits = legsOf(offer).flatMap((leg) =>
    leg === 'catch' || leg === 'hail' ? [] : [leg === 'near' ? at.near : at.there],
  );
  let here = 0;
  let sum = 0;
  for (const next of [...visits, at[endOf(offer, end).to]]) {
    sum += Math.abs(next - here);
    here = next;
  }
  return sum;
}
/** What this end pays, in soldi, to a captain its patron knows. */
export function payFor(offer: Offer, end: 0 | 1, record: CallingRecord) {
  const full = rates.baseMinor + rates.perKmMinor * lengthKm(offer, end);
  const asked = Math.floor((full * endOf(offer, end).pay) / 100);
  const regard = record.regard[workById.get(offer.work)!.patron] ?? 0;
  const paid = Math.floor((asked * (100 + rates.regardPercent * regard)) / 100);
  return 10 * Math.floor(Math.min(paid, rates.capMinor) / 10);
}

export const levelOf = (record: CallingRecord, calling: CallingId) =>
  levels.filter((need) => (record.xp[calling] ?? 0) >= need).length;
/** The record after this commission is handed over. */
export function finished(record: CallingRecord, task: Task, end: 0 | 1, utcMs: number): CallingRecord {
  const { friend, crosses, calling = workById.get(task.work)!.calling } = endOf(task, end);
  const taken = Object.fromEntries(Object.entries(record.taken).filter(([, until]) => until > utcMs));
  if (task.until > utcMs) taken[task.key] = task.until;
  return {
    ...record,
    rev: record.rev + 1,
    xp: { ...record.xp, [calling]: (record.xp[calling] ?? 0) + spanOf(task.span).xp },
    regard: { ...record.regard, ...(crosses && { [crosses]: -1 }), ...(friend && { [friend]: 1 }) },
    taken,
  };
}

/** The pairs of traits a captain's levels have opened. */
export const openPairs = (record: CallingRecord) =>
  callings.flatMap((c) => c.traits.slice(0, levelOf(record, c.id)).map((pair) => ({ calling: c.id, pair })));
/** Pairs with nothing carried from them, while there is room for another trait. */
export const unchosen = (record: CallingRecord) =>
  record.traits.length >= mostCarried
    ? []
    : openPairs(record).filter(({ pair }) => !pair.some((id) => record.traits.includes(id)));
/** Whether a captain may carry just these. */
export function mayCarry(record: CallingRecord, traits: readonly string[]) {
  const pairs = openPairs(record).map(({ pair }) => pair);
  return (
    traits.length <= mostCarried &&
    traits.every((id) => pairs.some((pair) => pair.includes(id))) &&
    pairs.every((pair) => traits.filter((id) => pair.includes(id)).length <= 1)
  );
}
export const carry = (record: CallingRecord, traits: readonly string[]): CallingRecord => ({
  ...record,
  rev: record.rev + 1,
  traits: [...traits],
});
export const traitsOf = (record: CallingRecord): Trait[] => record.traits.flatMap((id) => traitById.get(id) ?? []);

/** What others see of a captain: the calling's number and level, "3.2". Empty before the first level. */
export function badgeOf(record: CallingRecord): string {
  const best = callings.reduce((a, b) => ((record.xp[b.id] ?? 0) > (record.xp[a.id] ?? 0) ? b : a));
  const level = levelOf(record, best.id);
  return level ? callings.indexOf(best) + 1 + '.' + level : '';
}
export function readBadge(badge: string | undefined) {
  const [number, level] = (badge ?? '').split('.').map(Number);
  const calling = callings[number! - 1];
  const title = calling?.titles[level! - 1];
  return calling && title ? { calling: calling.id, level: level!, title } : undefined;
}
