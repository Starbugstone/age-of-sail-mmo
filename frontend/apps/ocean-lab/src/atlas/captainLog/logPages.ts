import markets from '@shared/data/economy/market-regions.json';
import type { Vec2 } from '@aos/contracts';
import { ports } from '../geography';
import { pointsOfInterest } from '../pointsOfInterest';
import { nearestPort } from '../geography';
import { regionName, regionOf } from '../regionalEvents';
import { landmarks } from '../town';
import { has, isGreatPort, speciesIds, type EntryKind, type LogEntry, type LogState } from './logRules';
import { sketchOf } from './sketchOf';
import { speciesNames } from './species';

export type LogPage = 'Goals' | 'Commissions' | 'Stories' | 'Discoveries' | 'Honours' | 'Wardroom' | 'Ship';

/** One page of the discoveries: a sight, drawn, and when it was logged. */
export interface Sight {
  readonly key: string;
  readonly name: string;
  readonly place: string;
  /** A drawing's name, or a creature's id. */
  readonly sketch: string;
  /** Where a course to it ends. A creature has no address. */
  readonly at?: Vec2;
  readonly entry?: LogEntry;
}
export interface Region {
  readonly id: string;
  readonly name: string;
  readonly sights: readonly Sight[];
  readonly seen: number;
  /** Ports called at, first visit first, and how many the coast has. */
  readonly calls: readonly { readonly name: string; readonly at: number }[];
  readonly ports: number;
}
type Place = Omit<Sight, 'entry'> & { readonly kind: EntryKind; readonly id: string; readonly region: string };

const byPort = new Map(ports.map(({ town }) => [town.id, town]));
const landmarkPlaces = ports
  .filter(({ town }) => isGreatPort(town.id) && landmarks[town.id])
  .map(({ town }): Place => ({
    kind: 'landmark',
    id: town.id,
    key: 'landmark:' + town.id,
    name: landmarks[town.id]!.name,
    place: town.name,
    sketch: sketchOf(landmarks[town.id]!.mesh),
    at: town.approach,
    region: regionOf(town.id) ?? '',
  }));
const notedPlaces = pointsOfInterest.map((p): Place => {
  const { town } = nearestPort(p.pos);
  return {
    kind: 'place',
    id: p.id,
    key: 'place:' + p.id,
    name: p.name,
    place: town.name,
    sketch: p.kind,
    at: p.approach,
    region: regionOf(town.id) ?? '',
  };
});
const places = [...landmarkPlaces, ...notedPlaces];
const portsIn = new Map(Object.entries(markets.regions).map(([id, r]) => [id, r.ports.length]));

export function regionPages(log: LogState): Region[] {
  const calls = [...log.entries.values()].filter((e) => e.kind === 'port');
  return [...portsIn].map(([id, count]) => {
    const sights = places.filter((p) => p.region === id).map((p): Sight => ({ ...p, entry: log.entries.get(p.key) }));
    return {
      id,
      name: regionName(id),
      sights,
      seen: sights.filter((s) => s.entry).length,
      calls: calls
        .filter((e) => regionOf(e.id) === id)
        .map((e) => ({ name: byPort.get(e.id)?.name ?? e.id, at: e.at }))
        .sort((a, b) => a.at - b.at),
      ports: count,
    };
  });
}

export const creaturePages = (log: LogState) =>
  speciesIds.map((id): Sight => ({
    key: 'species:' + id,
    name: speciesNames.get(id) ?? id,
    place: '',
    sketch: id,
    entry: log.entries.get('species:' + id),
  }));

export function tallies(log: LogState) {
  const count = (kind: EntryKind) => [...log.entries.values()].filter((e) => e.kind === kind).length;
  return [
    {
      name: 'Great ports',
      seen: ports.filter(({ town }) => isGreatPort(town.id) && has(log, 'port', town.id)).length,
      of: landmarkPlaces.length,
    },
    { name: 'Landmarks', seen: count('landmark'), of: landmarkPlaces.length },
    { name: 'Places of note', seen: count('place'), of: pointsOfInterest.length },
    { name: 'Creatures', seen: count('species'), of: speciesIds.length },
  ];
}
/** A day in the log: "12 Jun, off Venice". */
export function dateline({ at, near }: Pick<LogEntry, 'at' | 'near'>, where = true) {
  const day = new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const port = where && near && byPort.get(near)?.name;
  return port ? day + ', off ' + port : day;
}
