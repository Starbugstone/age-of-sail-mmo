import { scheduleHash } from '@aos/contracts';
import config from '@shared/data/economy/crises.json';
import type { Line } from '../markets';

/**
 * Which town is in trouble, and how far it has come (docs/town-crises.md). Pure: a function of the
 * seed, the half-hour tick and the tick at which the goal was reached. Mirrors
 * App\Crisis\Schedule; both pin crisis-parity.json. Solo play uses the public seed. The server
 * draws its own and sends only the crisis in force, so the online game never works one out.
 */
export type Stage = 'warning' | 'peak' | 'better' | 'worse';
export interface Crisis {
  readonly cycle: number;
  readonly kind: string;
  readonly port: string;
  /** Ticks: the warning, the hours in which deliveries count, the aftermath, and its end. */
  readonly starts: number;
  readonly peak: number;
  readonly after: number;
  readonly ends: number;
}
/** The state every captain sees, as the server sends it (docs/api.md#town-crises). */
export interface CrisisPage {
  /** Names this very state, for the next request to say what the page holds. */
  readonly v: string;
  readonly id: number;
  readonly kind: string;
  readonly port: string;
  readonly stage: Stage;
  /** When this stage ends. */
  readonly untilMs: number;
  readonly goal: number;
  readonly got: number;
  /** Fleets that delivered. */
  readonly fleets: number;
  /** Units of the asking captain's own fleet. */
  readonly yours: number;
  /** The goal is reached. Relief starts with the next half hour. */
  readonly met?: true;
}
/** What the town's picture needs: where, and how far it has come. */
export type Trouble = Pick<CrisisPage, 'port' | 'stage'>;
export type CrisisNews = CrisisPage | { readonly v: 'calm' };
/** A solo captain's part in one crisis, kept beside the purse. */
export interface SoloPart {
  readonly cycle: number;
  readonly units: number;
  /** The tick at which the goal was reached. */
  readonly met?: number;
  /** The first sale that earned the pennant: UTC ms and port. Kept for good. */
  readonly thanked?: readonly [number, string];
}

export const tickMs = 1_800_000;
export const { thanksUnits } = config;
/** The relief starts at the goal and lasts through the aftermath: fewest and most days. */
export const reliefDays = [config.aftermathTicks / 48, (config.peakTicks + config.aftermathTicks) / 48] as const;
/** Deliveries count for all the hours of the outbreak, also once the relief has come. */
export const counting = (page: CrisisPage, nowMs: number) =>
  page.stage === 'peak' || (page.stage === 'better' && page.untilMs - nowMs > config.aftermathTicks * tickMs);
type Kind = (typeof config.kinds)[number];
export function crisisKind(id: string): Kind {
  const kind = config.kinds.find((k) => k.id === id);
  if (!kind) throw Error('Unknown crisis: ' + id);
  return kind;
}

/** A null seed is the public one. */
export function createCrises(seed: number | null = null, enabled = true) {
  const key = 'crisis/' + (seed ?? 'public');
  const phase = scheduleHash(key + '/phase') % config.cycleTicks;
  const { towns, kinds } = config;
  /** Odd and even cycles draw from different halves, so no town is struck twice running. */
  const town = (cycle: number) =>
    towns[2 * (scheduleHash(key + '/town/' + cycle) % Math.floor(towns.length / 2)) + Math.abs(cycle % 2)]!;
  /** Undefined in the quiet hours between two crises. */
  function at(tick: number): Crisis | undefined {
    const cycle = Math.floor((tick - phase) / config.cycleTicks);
    const starts = phase + cycle * config.cycleTicks;
    const peak = starts + config.warningTicks;
    const after = peak + config.peakTicks;
    const ends = after + config.aftermathTicks;
    if (!enabled || tick >= ends) return undefined;
    return {
      cycle,
      kind: kinds[scheduleHash(key + '/kind/' + cycle) % kinds.length]!.id,
      port: town(cycle),
      starts,
      peak,
      after,
      ends,
    };
  }
  return { at };
}
export type Crises = ReturnType<typeof createCrises>;
/** Calm in unit tests, like the regional events (regionalEvents.ts). */
export const soloCrises = createCrises(null, import.meta.env.MODE !== 'test');

export function stageOf(crisis: Crisis, met: number | undefined, tick: number): Stage {
  if (tick < crisis.peak) return 'warning';
  if (met !== undefined && tick > met) return 'better';
  return tick < crisis.after ? 'peak' : 'worse';
}
/** The first tick after this stage. Once the goal is reached that is the next half hour. */
export function stageEnd(crisis: Crisis, stage: Stage, met: number | undefined) {
  if (stage === 'warning') return crisis.peak;
  if (stage === 'peak') return met === undefined ? crisis.after : met + 1;
  return crisis.ends;
}
const order: Record<Stage, number> = { warning: 0, peak: 1, better: 2, worse: 2 };
/** Whether this news is from before the page: a slow poll can arrive after the answer to a sale. */
export function isOlder(news: CrisisNews, page: CrisisPage | undefined) {
  if (!page || !('port' in news)) return false;
  if (news.id !== page.id) return news.id < page.id;
  return order[news.stage] < order[page.stage] || news.got < page.got || news.yours < page.yours;
}

/**
 * The one place a crisis touches a market line: what the town pays and asks, and what it keeps.
 * `own` is a good the town exports or makes.
 */
export function dress(kindId: string, stage: Stage, good: string, line: Line, own: boolean): Line {
  const kind = crisisKind(kindId);
  const needed = kind.needs.includes(good);
  let percent = 0;
  if (needed) percent = stage === 'peak' ? kind.peakValuePercent : 0;
  else if (own && stage === 'better') percent = kind.betterValuePercent;
  else if (own && stage === 'worse') percent = kind.worseValuePercent;
  const kept = needed && stage !== 'better';
  if (!kept && percent === 0) return line;
  return {
    ...line,
    ...(kept && { residentReserve: 2 * line.target }),
    value: Math.max(1, Math.floor((line.value * (100 + percent)) / 100)),
    // 'Famished' stays: a sale that ends a famine is recognised by it.
    cause: line.cause === 'Famished' ? line.cause : kind.causes[stage],
  };
}

/** The town's lines as its board shows them. */
export function dressBoard(
  crises: Crises,
  part: SoloPart | undefined,
  port: string,
  lines: Record<string, Line>,
  own: readonly string[],
  tick: number,
): Record<string, Line> {
  const crisis = crises.at(tick);
  if (crisis?.port !== port) return lines;
  const stage = stageOf(crisis, part?.cycle === crisis.cycle ? part.met : undefined, tick);
  return Object.fromEntries(
    Object.entries(lines).map(([id, line]) => [id, dress(crisis.kind, stage, id, line, own.includes(id))]),
  );
}

/** Counts a sale that helps, as Crises::help does. The same part comes back for any other. */
export function helped(
  crises: Crises,
  part: SoloPart | undefined,
  port: string,
  good: string,
  units: number,
  now: number,
): SoloPart | undefined {
  const tick = Math.floor(now / tickMs);
  const crisis = crises.at(tick);
  if (crisis?.port !== port || tick < crisis.peak || tick >= crisis.after) return part;
  if (!crisisKind(crisis.kind).needs.includes(good)) return part;
  const before = part?.cycle === crisis.cycle ? part : undefined;
  const total = (before?.units ?? 0) + units;
  const met = before?.met ?? (total >= config.goal.solo ? tick : undefined);
  const thanked = part?.thanked ?? (total >= thanksUnits ? ([now, port] as const) : undefined);
  return { cycle: crisis.cycle, units: total, ...(met !== undefined && { met }), ...(thanked && { thanked }) };
}

/** The solo world's page: one captain, so the town's need is smaller. */
export function soloPage(crises: Crises, part: SoloPart | undefined, now: number): CrisisPage | undefined {
  const tick = Math.floor(now / tickMs);
  const crisis = crises.at(tick);
  if (!crisis) return undefined;
  const mine = part?.cycle === crisis.cycle ? part : undefined;
  const units = mine?.units ?? 0;
  const stage = stageOf(crisis, mine?.met, tick);
  return {
    v: [crisis.cycle, stage, units, units].join('.'),
    id: crisis.cycle,
    kind: crisis.kind,
    port: crisis.port,
    stage,
    untilMs: tickMs * stageEnd(crisis, stage, mine?.met),
    goal: config.goal.solo,
    got: units,
    fleets: units ? 1 : 0,
    yours: units,
    ...(mine?.met !== undefined && { met: true as const }),
  };
}
