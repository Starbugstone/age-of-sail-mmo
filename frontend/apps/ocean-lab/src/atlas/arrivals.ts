import rules from '@shared/data/economy/port-arrivals.json';
import data from '@shared/data/world/mediterranean/shipping.json';

/**
 * Expected arrivals per port, a coarse hint of competition (docs/economy.md#expected-arrivals).
 * Online the server's board counts the admin fleet too; solo play and guests count the built-in
 * timetable here. Only NPC merchants that trade at the stalls are counted, never player ships.
 */
export type ArrivalLevel = 'quiet' | 'busy' | 'crowded';
export interface PortArrival {
  level: ArrivalLevel;
  npcTraders: number;
}
export interface ArrivalBoard {
  fromMs: number;
  untilMs: number;
  nextMs: number;
  windowMs: number;
  ports: Record<string, PortArrival>;
}
export interface ArrivalHint {
  level: ArrivalLevel;
  /** "Busy lane" */
  label: string;
  /** "Busy lane: 9 traders bound for Venice within the hour" */
  text: string;
  /** Shown as a tooltip: what is and is not counted. */
  detail: string;
}

const levels = [...rules.levels].sort((a, b) => a.from - b.from) as { id: ArrivalLevel; from: number }[];
export const arrivalRules = { windowMs: rules.windowMs, tickMs: rules.tickMs };
const TURNAROUND_MS = 25000;
const LABELS: Record<ArrivalLevel, string> = { quiet: 'Quiet lane', busy: 'Busy lane', crowded: 'Crowded lane' };

export function levelFor(due: number): ArrivalLevel {
  let id = levels[0]!.id;
  for (const level of levels) if (due >= level.from) id = level.id;
  return id;
}

/** Same rule as App\Movement\PortArrivals::count, for the built-in timetable (one slot in four trades). */
export function countArrivals(from: number, to: number): Record<string, number> {
  const due: Record<string, number> = {};
  data.routes.forEach((lane, route) => {
    const cycle = 2 * lane.trip;
    for (let slot = 0; slot < lane.count; slot += 4) {
      const phase = Math.floor((2 * lane.trip * slot) / lane.count) + route * 7919;
      for (const [port, offset] of [
        [lane.b, phase - lane.trip + TURNAROUND_MS],
        [lane.a, phase + TURNAROUND_MS],
      ] as const) {
        due[port] = (due[port] ?? 0) + Math.floor((to + offset) / cycle) - Math.floor((from + offset) / cycle);
      }
    }
  });
  return due;
}

export function soloArrivals(now: number): ArrivalBoard {
  const fromMs = Math.floor(now / rules.tickMs) * rules.tickMs;
  const ports: Record<string, PortArrival> = {};
  for (const [port, due] of Object.entries(countArrivals(fromMs, fromMs + rules.windowMs)))
    if (due > 0) ports[port] = { level: levelFor(due), npcTraders: due };
  return { fromMs, untilMs: fromMs + rules.windowMs, nextMs: fromMs + rules.tickMs, windowMs: rules.windowMs, ports };
}

function within(windowMs: number) {
  const hours = windowMs / 3600000;
  return hours === 1
    ? 'within the hour'
    : hours >= 1
      ? `within ${+hours.toFixed(1)} hours`
      : `within ${Math.round(windowMs / 60000)} minutes`;
}

/** Text for one port; a port missing from the board has no trader due and reads as quiet. */
export function arrivalHint(
  board: ArrivalBoard | undefined,
  port: { id: string; name: string },
): ArrivalHint | undefined {
  if (!board) return undefined;
  const entry = board.ports[port.id] ?? { level: levelFor(0), npcTraders: 0 };
  const label = LABELS[entry.level];
  const ships = entry.npcTraders === 1 ? '1 trader' : `${entry.npcTraders} traders`;
  return {
    level: entry.level,
    label,
    text: `${label}: ${ships} bound for ${port.name} ${within(board.windowMs)}`,
    detail: 'Merchant traders due on the published timetable. Player ships are not counted.',
  };
}

/** A short tag for port lists (directory, resale comparison, product search): only busy and crowded lanes. */
export function laneTag(board: ArrivalBoard | undefined, portId: string): string {
  const level = board?.ports[portId]?.level;
  return level && level !== levels[0]!.id ? LABELS[level] : '';
}

/** A shape cue beside the words, never instead of them. */
export const LANE_MARK: Record<ArrivalLevel, string> = { quiet: '○', busy: '◐', crowded: '●' };

function isArrival(value: unknown): value is PortArrival {
  const p = value as Partial<PortArrival> | null;
  return !!p && typeof p.level === 'string' && p.level in LABELS && Number.isInteger(p.npcTraders);
}

function isBoard(value: unknown): value is ArrivalBoard {
  const b = value as Partial<ArrivalBoard> | null;
  return (
    !!b &&
    typeof b.fromMs === 'number' &&
    typeof b.nextMs === 'number' &&
    typeof b.windowMs === 'number' &&
    !!b.ports &&
    typeof b.ports === 'object' &&
    Object.values(b.ports as Record<string, unknown>).every(isArrival)
  );
}

// The demo build has no API: the MODE test folds the path away (pages.yml checks the bundle).
const remote = import.meta.env.MODE === 'demo' ? '' : '/api/v1/arrivals';
let cached: { board: ArrivalBoard; online: boolean } | undefined;
let pending: Promise<ArrivalBoard | undefined> | undefined;
let failedAt = -Infinity;
const RETRY_MS = 60000;

/**
 * The board for the current tick, fetched at most once per tick and shared by every view (the
 * town card, the directory, market comparison and any product search). A failed fetch reads as
 * no hint and is not retried for a minute.
 */
export function loadArrivals(
  online: boolean,
  now: number,
  get: (url: string) => Promise<Response> = (url) =>
    fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }),
): Promise<ArrivalBoard | undefined> {
  if (cached && cached.online === online && now < cached.board.nextMs) return Promise.resolve(cached.board);
  if (!online) {
    cached = { board: soloArrivals(now), online };
    return Promise.resolve(cached.board);
  }
  if (!remote || now - failedAt < RETRY_MS) return Promise.resolve(undefined);
  pending ??= get(remote)
    .then(async (res) => {
      const body: unknown = res.ok ? await res.json() : undefined;
      if (!isBoard(body)) throw new Error('Arrivals unavailable');
      cached = { board: body, online };
      return body;
    })
    .catch(() => {
      failedAt = now;
      return undefined;
    })
    .finally(() => {
      pending = undefined;
    });
  return pending;
}

/** Tests only. */
export function forgetArrivals() {
  cached = undefined;
  pending = undefined;
  failedAt = -Infinity;
}
