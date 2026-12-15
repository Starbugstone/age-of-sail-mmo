/**
 * Shapes `GET /api/v1/markets/history/{commodity}` for the price chart (docs/economy.md#price-history).
 * The server writes a sample only when a line's public price moved or it traded, so a price holds
 * until the next sample: the chart draws steps, not slopes. Kept apart from the Vue component so
 * the geometry and wording are unit-tested.
 */
import { parseEvents, type EventInfo } from './eventNotes';

export type Price = { buy: number; sell: number };
export type HistoryPoint = Price & { tick: number; atMs: number; bought: number; sold: number };
export type History = {
  port: string | null;
  commodity: string;
  ports: number;
  tickMs: number;
  from: number;
  opening: Price & { recorded: boolean };
  points: HistoryPoint[];
  live: Price & { tick: number; atMs: number };
  /** Regional events that moved this good inside the window (docs/api.md#price-history). */
  events?: unknown;
};
/**
 * `opening`: the price in force when the window starts. `traded`: a sample after captains traded
 * the line (observed). `projected`: a sample where only recovery moved the price. `live`: now.
 */
export type PointKind = 'opening' | 'traded' | 'projected' | 'live';
export type ChartPoint = Price & { atMs: number; bought: number; sold: number; kind: PointKind };
/** A regional event drawn as a numbered band, clipped to the window. */
export type ChartEvent = EventInfo & { n: number; fromMs: number; toMs: number };
export type Box = { width: number; height: number; left: number; right: number; top: number; bottom: number };
export type Shaped = {
  points: ChartPoint[];
  startMs: number;
  endMs: number;
  low: number;
  high: number;
  maxVolume: number;
  traded: number;
  events: ChartEvent[];
};

export function shapeHistory(history: History): Shaped {
  const startMs = history.from * history.tickMs;
  const points: ChartPoint[] = [];
  if (history.points[0]?.tick !== history.from)
    points.push({ ...pick(history.opening), atMs: startMs, bought: 0, sold: 0, kind: 'opening' });
  for (const p of history.points)
    points.push({
      ...pick(p),
      atMs: p.atMs,
      bought: p.bought,
      sold: p.sold,
      kind: p.bought + p.sold > 0 ? 'traded' : 'projected',
    });
  const endMs = Math.max(history.live.atMs, points.at(-1)?.atMs ?? startMs);
  points.push({ ...pick(history.live), atMs: endMs, bought: 0, sold: 0, kind: 'live' });
  const prices = points.flatMap((p) => [p.buy, p.sell]);
  const events = parseEvents(history.events)
    .map((e) => ({ ...e, fromMs: Math.max(startMs, e.startMs), toMs: Math.min(endMs, e.endMs) }))
    .filter((e) => e.toMs > e.fromMs)
    .map((e, i) => ({ ...e, n: i + 1 }));
  return {
    points,
    startMs,
    endMs,
    low: Math.min(...prices),
    high: Math.max(...prices),
    maxVolume: Math.max(0, ...points.map((p) => p.bought + p.sold)),
    traded: points.reduce((sum, p) => sum + p.bought + p.sold, 0),
    events,
  };
}

function pick(p: Price): Price {
  return { buy: p.buy, sell: p.sell };
}

/** A price axis that leaves room above and below and steps in whole soldi. */
export function priceScale(low: number, high: number, ticks = 4) {
  const span = Math.max(high - low, Math.max(4, Math.round(high * 0.04)));
  const raw = span / ticks;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, ([1, 2, 2.5, 5, 10].find((m) => m * magnitude >= raw) ?? 10) * magnitude);
  const min = Math.max(0, Math.floor((low - step / 2) / step) * step);
  const max = Math.ceil((high + step / 2) / step) * step;
  const values: number[] = [];
  for (let v = min; v <= max + 1e-9; v += step) values.push(Math.round(v * 100) / 100);
  return { min, max, values };
}

export function project(shaped: Shaped, box: Box) {
  const scale = priceScale(shaped.low, shaped.high);
  const plotW = box.width - box.left - box.right;
  const plotH = box.height - box.top - box.bottom;
  const span = Math.max(1, shaped.endMs - shaped.startMs);
  const x = (ms: number) => round(box.left + ((ms - shaped.startMs) / span) * plotW);
  const y = (minor: number) => round(box.top + (1 - (minor - scale.min) / (scale.max - scale.min)) * plotH);
  return { scale, x, y };
}

/** Step-after path: each price holds until the next sample. */
export function stepPath(points: ChartPoint[], side: keyof Price, x: (ms: number) => number, y: (v: number) => number) {
  let d = '';
  points.forEach((p, i) => {
    const px = x(p.atMs);
    const py = y(p[side]);
    if (i === 0) d = 'M' + px + ' ' + py;
    else d += 'H' + px + 'V' + py;
  });
  return d;
}

function round(v: number) {
  return Math.round(v * 10) / 10;
}

export const silver = (minor: number) => (minor / 100).toFixed(2);

function signedPercent(from: number, to: number) {
  if (!from) return '';
  const pct = Math.round((1000 * (to - from)) / from) / 10;
  return (pct > 0 ? '+' : pct < 0 ? '−' : '±') + Math.abs(pct).toFixed(1) + '%';
}

export function formatTime(ms: number, timeZone?: string) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(ms);
}

const kindText: Record<PointKind, string> = {
  opening: 'Opening price',
  traded: 'Traded',
  projected: 'Projected, no trades',
  live: 'Live price now',
};

/** One line per point, read out by the keyboard cursor and listed in the table view. */
export function describePoint(point: ChartPoint, timeZone?: string, events: readonly ChartEvent[] = []) {
  const volume =
    point.kind === 'traded'
      ? ' · ' +
        [point.bought && point.bought + ' bought', point.sold && point.sold + ' sold'].filter(Boolean).join(', ')
      : '';
  return (
    formatTime(point.atMs, timeZone) +
    ' · ' +
    kindText[point.kind] +
    ' · Buy ' +
    silver(point.buy) +
    ' · Sell ' +
    silver(point.sell) +
    volume +
    eventsAt(events, point.atMs)
      .map((e) => ' · ' + e.label + ' (' + e.n + ')')
      .join('')
  );
}

/** Events in force at this time: the bands the point sits in. */
export function eventsAt(events: readonly ChartEvent[], ms: number) {
  return events.filter((e) => e.startMs <= ms && ms < e.endMs);
}

const signed = (pct: number) => (pct < 0 ? '−' : '+') + Math.abs(pct) + '%';

/**
 * The text under the chart for one band: "1 · Harvest failure · Sicily and Malta: prices +30%,
 * supply −40% at full strength · Mon 10:00 to Wed 12:00". The band is a picture of this line.
 */
export function describeEvent(e: ChartEvent, timeZone?: string) {
  return (
    e.n +
    ' · ' +
    e.label +
    ' · ' +
    e.regionName +
    ': prices ' +
    signed(e.valuePercent) +
    ', supply ' +
    signed(e.targetPercent) +
    ' at full strength · ' +
    formatTime(e.startMs, timeZone) +
    (e.active ? ', still in force' : ' to ' + formatTime(e.endMs, timeZone))
  );
}

/** The text summary above the chart: the change over the window, the range and the volume. */
export function summarise(shaped: Shaped) {
  const first = shaped.points[0]!;
  const last = shaped.points.at(-1)!;
  const days = Math.max(1, Math.round((shaped.endMs - shaped.startMs) / 86_400_000));
  return [
    'Buy ' + silver(first.buy) + ' → ' + silver(last.buy) + ' (' + signedPercent(first.buy, last.buy) + ')',
    'Sell ' + silver(first.sell) + ' → ' + silver(last.sell) + ' (' + signedPercent(first.sell, last.sell) + ')',
    'Range ' + silver(shaped.low) + '–' + silver(shaped.high),
    shaped.traded ? shaped.traded.toLocaleString('en') + ' units traded' : 'No trades recorded',
    'over ' + days + (days === 1 ? ' day' : ' days'),
  ].join(' · ');
}

/** Keyboard cursor: arrows step one point, Page keys ten, Home and End jump to either end. */
export function moveCursor(index: number, key: string, count: number): number | null {
  const last = count - 1;
  const next =
    key === 'ArrowLeft'
      ? index - 1
      : key === 'ArrowRight'
        ? index + 1
        : key === 'PageUp'
          ? index - 10
          : key === 'PageDown'
            ? index + 10
            : key === 'Home'
              ? 0
              : key === 'End'
                ? last
                : null;
  return next === null ? null : Math.max(0, Math.min(last, next));
}

/** The point whose step covers this time: the latest sample at or before it. */
export function pointAt(points: ChartPoint[], ms: number) {
  let found = 0;
  points.forEach((p, i) => {
    if (p.atMs <= ms) found = i;
  });
  return found;
}
