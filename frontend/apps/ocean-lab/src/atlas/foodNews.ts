import type { Vec2 } from '@aos/contracts';
import type { InjectionKey } from 'vue';
import { food, radiusKm } from '@shared/data/economy/rumours.json';
import { foodDelays } from '@shared/data/economy/market-events.json';
import { arrivalTimes, duration, type Passage } from './arrival';
import { tickSeconds } from '@shared/data/economy/coastal-markets.json';
import { towns } from './directory';
import { phrase, watchNumber } from './dialogue';
import { fnv1a32 } from './fishing';
import type { Town } from './chart';
import type { MarketBook } from './marketBook';
import { soloFood, soloStocks } from './markets';
import { soloEvents } from './regionalEvents';
import type { SoloStore } from './soloStore';

const sources = {
  harbour: 'Harbour master',
  tavern: 'Tavern',
  hail: 'Merchant',
  shared: 'Market note',
  market: 'Market',
};
export type FoodReport = {
  port: string;
  observedAt: number;
  source: keyof typeof sources;
  severity?: 'warning' | 'severe';
};
const byId = new Map(towns.map((t) => [t.id, t]));
const lifetime = (severity?: FoodReport['severity']) =>
  (severity === 'severe' ? food.urgentHours : severity === 'warning' ? food.warningHours : food.hours) * 3600000;
const recent = (at: number, now: number, severity?: FoodReport['severity']) =>
  at <= now && now - at < lifetime(severity);

export function reportAge(report: FoodReport, now: number) {
  const minutes = Math.max(0, Math.floor((now - report.observedAt) / 60000));
  return minutes < 1 ? 'just now' : minutes < 60 ? minutes + ' min ago' : Math.floor(minutes / 60) + ' h ago';
}

export function foodLabel(report: FoodReport, now: number) {
  const status =
    report.severity === 'warning' ? 'Food running low' : report.severity === 'severe' ? 'Severe famine' : 'Famished';
  const elapsed = (now - report.observedAt) / lifetime(report.severity);
  const confidence = elapsed >= 0.75 ? 'Low confidence' : elapsed >= 0.5 ? 'Ageing report' : 'Fresh report';
  return [status, sources[report.source], reportAge(report, now), confidence].join(' · ');
}

export function reliefPassage(
  report: FoodReport,
  now: number,
  passage?: Passage,
  legs?: readonly Vec2[],
  voyageSeconds?: number | null,
) {
  const town = byId.get(report.port);
  if (!passage || !town) return '';
  const destination = legs?.at(-1);
  // Only the plotted destination can use the server's voyage ETA, including detours.
  const plotted = destination && Math.hypot(destination.x - town.approach.x, destination.z - town.approach.z) < 1;
  const seconds = plotted
    ? (voyageSeconds ?? arrivalTimes(passage, legs!).at(-1)!)
    : arrivalTimes(passage, [town.approach])[0]!;
  const late = !recent(report.observedAt, now + seconds * 1000, report.severity);
  return (
    (plotted ? ' · Plotted sail ' : ' · Direct sail ') + duration(seconds) + (late ? ' · Report expires en route' : '')
  );
}

export function bulletin(report: FoodReport, index = 0, here = report.port) {
  const name = byId.get(report.port)?.name ?? report.port;
  const seed = fnv1a32(here) + watchNumber(report.observedAt) + index;
  if (report.severity === 'warning')
    return phrase(seed, [
      `“The carts are late in ${name}. Food is running low.”`,
      `“They’re still waiting for the food carts at ${name}. There’s little left in store.”`,
      `“Word from ${name} is the food carts are overdue. Provisions are running low.”`,
    ]);
  if (report.source === 'harbour')
    return (
      'Harbour master · ' +
      phrase(seed, [
        `${name} is nearly out of food. Relief ships needed.`,
        `Food ships needed at ${name}. Stores nearly empty.`,
        `Urgent relief for ${name}. Hardly any food left.`,
        `Send provisions to ${name}. Food is nearly gone.`,
      ])
    );
  if (report.source === 'hail')
    return phrase(seed, [
      `“${name} was famished when we sailed.”`,
      `“When we cast off from ${name}, people there were going hungry.”`,
      `“There was famine at ${name} when we left the quay.”`,
    ]);
  if (report.severity === 'severe')
    return phrase(seed, [
      `“They’re down to their last provisions in ${name}. There’s barely a meal left.”`,
      `“Bad news from ${name}. They’ve next to nothing left to eat.”`,
      `“Can you spare room for food? The stores in ${name} are nearly bare.”`,
    ]);
  return phrase(seed, [
    `“Word from ${name} is they’re going hungry. Have you room for provisions?”`,
    `“If you’ve food to spare, think of ${name}. There’s famine there.”`,
    `“They tell me there’s famine in ${name}. A boatload of fish would be welcome.”`,
    `“Heard about ${name}? People are going hungry there.”`,
  ]);
}

// These are chart annotations only. A newer observation can contradict a report.
// Never turn a rumour into a price, a buyer or a shareable entry.
export function currentReports(heard: FoodReport[], now: number, book?: MarketBook) {
  const result = new Map<string, FoodReport>();
  for (const r of heard) {
    if (
      !r ||
      !byId.has(r.port) ||
      !Object.hasOwn(sources, r.source) ||
      !Number.isSafeInteger(r.observedAt) ||
      (r.severity !== undefined && r.severity !== 'warning' && r.severity !== 'severe') ||
      !recent(r.observedAt, now, r.severity) ||
      (result.get(r.port)?.observedAt ?? -1) >= r.observedAt
    )
      continue;
    result.set(r.port, r);
  }
  for (const [port, entry] of Object.entries(book?.entries ?? {})) {
    if (
      !byId.has(port) ||
      !recent(entry.observedAt, now, 'severe') ||
      entry.observedAt < (result.get(port)?.observedAt ?? -1)
    )
      continue;
    if (Object.values(entry.goods).some((q) => q.cause === 'Famished')) {
      const source = entry.source === 'hail' || entry.source === 'shared' ? entry.source : 'market';
      if (entry.severeFood) result.set(port, { port, source, observedAt: entry.observedAt, severity: 'severe' });
      else if (recent(entry.observedAt, now)) result.set(port, { port, source, observedAt: entry.observedAt });
      else result.delete(port);
    } else result.delete(port);
  }
  return result;
}

export function foodJournal(store: SoloStore, scope: string) {
  const key = 'maestrale.food-news.v1.' + scope;
  let heard: FoodReport[] = [];
  const relief = new Map<string, number>();
  try {
    const saved: unknown = JSON.parse(store.getItem(key) ?? '[]');
    if (Array.isArray(saved)) heard = saved as FoodReport[];
    const cleared: unknown = JSON.parse(store.getItem(key + '.relief') ?? '{}');
    if (cleared && typeof cleared === 'object') {
      for (const [port, at] of Object.entries(cleared))
        if (byId.has(port) && typeof at === 'number' && Number.isSafeInteger(at)) relief.set(port, at);
    }
  } catch {
    /* Browser storage is optional. */
  }
  function update(news: FoodReport[], now: number, visited?: string) {
    const next = currentReports([...heard, ...news], now);
    if (visited) next.delete(visited);
    heard = [...next.values()];
    try {
      store.setItem(key, JSON.stringify(heard));
    } catch {
      /* Keep this voyage in memory. */
    }
  }
  // The market book stays frozen even after a harbour master reports relief.
  // Remember the sale time so only an older chart warning is retired.
  function recover(news: { port: string; observedAt: number }[], now: number) {
    for (const [port, at] of relief) if (!recent(at, now, 'severe')) relief.delete(port);
    for (const { port, observedAt } of news) {
      if (byId.has(port) && recent(observedAt, now, 'severe') && observedAt > (relief.get(port) ?? -1))
        relief.set(port, observedAt);
    }
    try {
      store.setItem(key + '.relief', JSON.stringify(Object.fromEntries(relief)));
    } catch {
      /* Keep this voyage in memory. */
    }
  }
  function read(now: number, book?: MarketBook) {
    const reports = currentReports(heard, now, book);
    for (const [port, at] of relief)
      if (recent(at, now, 'severe') && (reports.get(port)?.observedAt ?? Infinity) < at) reports.delete(port);
    return reports;
  }
  return { update, recover, read };
}
export const foodNewsKey: InjectionKey<ReturnType<typeof foodJournal>> = Symbol('food news');

// Guests and solo captains have private stores. Sample only nearby quays on a real visit.
export function shoreReports(here: Town, store: SoloStore, now: number, events = soloEvents) {
  const saved = soloStocks(store);
  const tick = Math.floor(now / (tickSeconds * 1000));
  const nearby = towns
    .map((t) => ({ t, metres: Math.hypot(t.pos.x - here.pos.x, t.pos.z - here.pos.z) }))
    .filter(({ t, metres }) => t.id !== here.id && metres <= food.harbourKm * 1000)
    .map(({ t, metres }) => ({ t, metres, late: events.foodDelays(t.id, t.rank, tick - 2, tick + 1).length }))
    .sort((a, b) => b.late - a.late || a.metres - b.metres)
    .slice(0, food.maxPorts)
    .sort((a, b) => a.metres - b.metres);
  const reports: FoodReport[] = [];
  let urgent = false;
  let local = 0;
  const warnings: FoodReport[] = [];
  for (const { t, metres } of nearby) {
    const stalls = Object.values(soloFood(t, saved, now, events));
    if (!stalls.length) continue;
    const within = metres <= radiusKm * 1000;
    const below = (percent: number) => stalls.every((s) => s.stock * 100 < s.line.target * percent);
    if (!stalls.every((s) => s.line.cause === 'Famished')) {
      if (within && below(food.warningPercent) && stalls.some((s) => s.line.cause === foodDelays.cause))
        warnings.push({ port: t.id, source: 'tavern', observedAt: now, severity: 'warning' });
      continue;
    }
    const severe = below(food.urgentPercent);
    if (!urgent && severe) {
      urgent = true;
      reports.unshift({ port: t.id, source: 'harbour', observedAt: now, severity: 'severe' });
    } else if (within && local < food.tavernLimit) {
      local++;
      reports.push({
        port: t.id,
        source: 'tavern',
        observedAt: now,
        ...(severe ? { severity: 'severe' as const } : {}),
      });
    }
    if (urgent && local === food.tavernLimit) break;
  }
  return reports.concat(warnings.slice(0, food.tavernLimit - local));
}

export function merchantReport(
  store: SoloStore,
  port: string,
  observedAt: number,
  now: number,
): FoodReport | undefined {
  const town = byId.get(port);
  if (!town || !recent(observedAt, now, 'severe')) return;
  const saved = soloStocks(store);
  // Solo saves have no change journal. Never project a more recent order into the past.
  if (
    Object.entries(saved).some(([id, row]) => id.startsWith(port + '/') && row.tick * tickSeconds * 1000 > observedAt)
  )
    return;
  const stalls = Object.values(soloFood(town, saved, observedAt));
  if (!stalls.some((s) => s.line.cause === 'Famished')) return;
  if (stalls.every((s) => s.stock * 100 < s.line.target * food.urgentPercent))
    return { port, observedAt, source: 'hail', severity: 'severe' };
  if (recent(observedAt, now)) return { port, observedAt, source: 'hail' };
}
