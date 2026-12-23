import mottos from './townMottos.json';
import { plateSilver } from './fleetStanding';
import type { Stage } from './crisis/crisisRules';

/** One line of news over the sea: a landfall, a first sighting, what a call in port brought or a town in trouble. */
export interface Announcement {
  kind: 'port' | 'discovery' | 'silver' | 'crisis';
  title: string;
  detail: string;
  /** Of a town in trouble. */
  stage?: Stage;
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
