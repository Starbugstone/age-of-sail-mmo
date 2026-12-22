import type { Vec2 } from '@aos/contracts';
import data from '@shared/data/economy/outposts.json';
import tuning from '@shared/data/economy/coastal-markets.json';
import catalogue from '@shared/data/economy/goods.json';
import { distance } from './geography';
import { pointsOfInterest, type PointOfInterest } from './pointsOfInterest';
import type { Line } from './markets';

/**
 * Forts, towers, lights, monasteries and works that take provisions
 * (docs/economy.md#outpost-provisions). Mirrors backend/src/Market/OutpostRules.php; both pin
 * shared/data/economy/outpost-parity.json.
 */
type Crew = { name: string; people?: number; peoplePerSize2?: number; storePer100: Record<string, number> };
const crews: Record<string, Crew> = data.crews;
const kinds: Record<string, string> = data.kinds;
const crewAt: Record<string, string> = data.crewAt;
const peopleAt: Record<string, number> = data.peopleAt;
const closed: Record<string, string> = data.closed;
const { from: leanFrom, spread: leanSpread } = data.leanPercent;
export const outpostRangeM = data.rangeM;

export interface Outpost extends PointOfInterest {
  /** Who buys, as the start of a sentence: "The garrison". */
  readonly crew: string;
  readonly people: number;
  /** Why the place turns every ship away; absent when it takes provisions. */
  readonly closed?: string;
}
const crewOf = (place: PointOfInterest) => crewAt[place.id] ?? kinds[place.kind];

// A light or fort drawn as part of a port town is supplied through that port.
export const outposts: readonly Outpost[] = pointsOfInterest.flatMap((place) => {
  const crew = crews[crewOf(place) ?? ''];
  if (!crew || place.town) return [];
  const people = peopleAt[place.id] ?? crew.people ?? Math.floor((place.size ** 2 * (crew.peoplePerSize2 ?? 0)) / 100);
  const reason = closed[place.id];
  return [{ ...place, crew: crew.name, people, ...(reason ? { closed: reason } : {}) }];
});
const byId = new Map(outposts.map((o) => [o.id, o]));
export const outpostById = (id: string) => byId.get(id);

/** Metres from the ship to the landing water or to the place itself, whichever is nearer. */
export const outpostRange = (outpost: Outpost, pos: Vec2) =>
  Math.min(distance(outpost.approach, pos), distance(outpost.pos, pos));

/** The nearest outpost that takes provisions within `metres` of the ship. */
export function outpostNear(pos: Vec2, metres = outpostRangeM) {
  let best: { outpost: Outpost; range: number } | null = null;
  for (const outpost of outposts) {
    if (outpost.closed) continue;
    const range = outpostRange(outpost, pos);
    if (range < (best?.range ?? metres)) best = { outpost, range };
  }
  return best;
}

const goodPrice = (id: string) =>
  catalogue.goods.find((g) => g.id === id)?.baseMinor ?? (tuning.baseMinor as Record<string, number>)[id]!;

/** What the people buy, in store order. The store holds twice the target; an outpost only eats, so flow is 0. */
export function outpostLines(outpost: Outpost): Record<string, Line> {
  const sober = data.withoutWine.at.includes(outpost.id);
  return Object.fromEntries(
    Object.entries(crews[crewOf(outpost)!]!.storePer100).map(([id, per100]) => {
      const good = sober && id === 'wine' ? data.withoutWine.instead : id;
      const target = Math.max(2, Math.floor((outpost.people * per100) / 200));
      return [
        good,
        {
          target,
          value: Math.floor((goodPrice(good) * (100 + data.premiumPercent)) / 100),
          flow: 0,
          swing: Math.min(data.swingPercent, tuning.stepCapPercent * target),
        },
      ];
    }),
  );
}

/** What the place keeps without the captain: its own supply boats never let a store fall lower. */
export function leanStock(outpost: Outpost, good: string, line: Line) {
  let code = 0;
  for (const c of outpost.id + good) code += c.charCodeAt(0);
  return Math.floor((2 * line.target * (leanFrom + (code % leanSpread))) / 100);
}

/** A store after its people have eaten from tick `from` to tick `to`, on fixed UTC ticks. */
export function eaten(line: Line, units: number, lean: number, from: number, to: number) {
  const ticks = data.storeDays * Math.floor(86400 / tuning.tickSeconds);
  const rations = (tick: number) => Math.floor((2 * line.target * tick) / ticks);
  return Math.max(Math.min(units, lean), units - (rations(Math.max(from, to)) - rations(from)));
}

export type OutpostState = 'short' | 'room' | 'stocked';
/** How full a store is, or all of them together. */
export function storeState(stock: number, capacity: number): OutpostState {
  const { shortBelowPercent, stockedFromPercent } = data.bands;
  if (100 * stock < shortBelowPercent * capacity) return 'short';
  return 100 * stock >= stockedFromPercent * capacity ? 'stocked' : 'room';
}
