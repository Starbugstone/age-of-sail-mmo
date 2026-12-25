import mottos from './townMottos.json';
import { plateSilver } from './fleetStanding';
import type { CrisisPage, Stage } from './crisis/crisisRules';
import type { SoloStore } from './soloStore';

/** One line of news over the sea: a landfall, a first sighting, what a call in port brought or a town in trouble. */
export interface Announcement {
  kind: 'port' | 'discovery' | 'silver' | 'crisis';
  title: string;
  detail: string;
  /** Of a town in trouble. */
  stage?: Stage;
  /** Called when it comes up where the captain can read it. */
  seen?: () => void;
}

/** A town is announced on entering its waters, then again only after the ship has really left them. */
const NEAR_M = 1500;
const LEFT_M = 4000;

export function createLandfall() {
  let told: string | undefined;
  return (town: { id: string; name: string }, rangeM: number, sea: string): Announcement | undefined => {
    if (rangeM > LEFT_M) told = undefined;
    if (rangeM > NEAR_M || told === town.id) return undefined;
    told = town.id;
    return portAnnouncement(town, sea);
  };
}

export function portAnnouncement(town: { id: string; name: string }, sea: string): Announcement {
  return { kind: 'port', title: town.name, detail: (mottos as Record<string, string>)[town.id] ?? 'On the ' + sea };
}

/** The first of a species in the captain's log. The log a voyage starts with is not news. */
export function createDiscoveries() {
  let known: Set<string> | undefined;
  return (sightings: readonly { speciesId: string; name: string; sea: string }[]): Announcement | undefined => {
    const first = known && sightings.find((s) => !known!.has(s.speciesId));
    known = new Set(sightings.map((s) => s.speciesId));
    return first && { kind: 'discovery', title: first.name, detail: 'First sighting · ' + first.sea };
  };
}

/**
 * Whether a stage of a town crisis is news to this captain. Each is told once, for as long as the
 * `notes` last (soloStore.ts): the answer is what to call when the captain has seen it.
 */
export function createCrisisNews(notes: SoloStore) {
  const key = 'maestrale.solo.crisis-told.v1';
  let told = '';
  try {
    told = notes.getItem(key) ?? '';
  } catch {
    /* Blocked storage: told again after a reload. */
  }
  return ({ id, stage }: Pick<CrisisPage, 'id' | 'stage'>): (() => void) | undefined => {
    const news = id + '/' + stage;
    if (news === told) return undefined;
    return () => {
      told = news;
      try {
        notes.setItem(key, news);
      } catch {
        /* Private browsing. */
      }
    };
  };
}

const SHOWN_MS = { port: 4600, discovery: 5200, silver: 4200, crisis: 8000 };
export const shownMs = (news: Announcement) => SHOWN_MS[news.kind];

/** One ribbon at a time. A town in trouble is told once for each stage, so it waits while a window covers the sea or the page is in the background. */
export function createRibbons(show: (news: Announcement | undefined) => void, covered: () => boolean) {
  const waiting: Announcement[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  function next() {
    const at = waiting.findIndex((news) => news.kind !== 'crisis' || !(covered() || document.hidden));
    const [news] = at < 0 ? [] : waiting.splice(at, 1);
    show(news);
    news?.seen?.();
    timer = news || waiting.length ? setTimeout(next, news ? shownMs(news) : 1000) : undefined;
  }
  return {
    announce: (news: Announcement) => {
      const older = news.kind === 'crisis' ? waiting.findIndex((n) => n.kind === 'crisis') : -1;
      if (older >= 0) waiting[older] = news;
      // For the same reason it is never the one left out.
      else if (waiting.length < 3 || news.kind === 'crisis') waiting.push(news);
      if (!timer) next();
    },
    stop: () => clearTimeout(timer),
  };
}

/** What a call in port did to the purse, told when the ship casts off. */
export function reckoning(port: string, before: number | undefined, after: number | undefined) {
  if (before === undefined || after === undefined || before === after) return undefined;
  const gained = after > before;
  return {
    kind: 'silver',
    title: (gained ? '+' : '−') + plateSilver(Math.abs(after - before)) + ' silver',
    detail: (gained ? 'Earned at ' : 'Spent at ') + port,
  } satisfies Announcement;
}
