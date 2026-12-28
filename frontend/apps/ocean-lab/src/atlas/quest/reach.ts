import crises from '@shared/data/economy/crises.json';
import { works, type End as WorkEnd, type Work } from '../calling/callingRules';
import type { Goal } from '../captainLog/logRules';

/**
 * How far the outcome of a mission reaches (docs/quest-presence.md#how-far-it-reaches). Worked out from
 * what the rules let it change, never written beside a story, so that no page can claim more than happens.
 */
export type Reach = 'self' | 'crews' | 'town';
const order: readonly Reach[] = ['self', 'crews', 'town'];

/** Every effect that an end of a commission can have. A new kind does not compile until it is rated here. */
const workEffects = {
  to: 'self',
  pay: 'self',
  calling: 'self',
  friend: 'self',
  crosses: 'self',
} as const satisfies Record<keyof WorkEnd, Reach>;

/** The farthest of these effects. One that nobody rated counts for nothing here, and fails reach.test.ts. */
export function farthest(rated: Readonly<Record<string, Reach>>, effects: readonly object[]): Reach {
  const levels = effects.flatMap((e) => Object.keys(e)).map((key) => order.indexOf(rated[key] ?? 'self'));
  return order[Math.max(0, ...levels)]!;
}
export const reachOfWork = ({ ends }: Pick<Work, 'ends'>) => farthest(workEffects, ends);
const ofWork = new Map(works.map((work) => [work.id, reachOfWork(work)]));
export const reachOfTask = ({ work }: { readonly work: string }) => ofWork.get(work) ?? 'self';
/** A crisis moves what its town pays, asks and keeps, for whoever trades there. */
export function reachOfCrisis(id: string): Reach {
  const kind = crises.kinds.find((k) => k.id === id);
  return kind && (kind.peakValuePercent || kind.betterValuePercent || kind.worseValuePercent) ? 'town' : 'self';
}
/** One fight for the crews who are there. A solo captain has a Kraken of their own. */
export const reachOfHunt = (hunt: { readonly maxParticipants: number }, shared: boolean): Reach =>
  shared && hunt.maxParticipants > 1 ? 'crews' : 'self';
/** The log is the captain's own. Only the Kraken of the shared sea is met together. */
export const reachOfGoal = ({ measure }: Pick<Goal, 'measure'>, shared: boolean): Reach =>
  shared && measure === 'kraken' ? 'crews' : 'self';

export const reachName = {
  self: 'A personal matter',
  crews: 'A hunt shared by several crews',
  town: 'A matter for the town',
} as const satisfies Record<Reach, string>;
/** For a line that has little room. */
export const reachShort = { self: 'Personal', crews: 'Several crews', town: 'One town' } as const satisfies Record<
  Reach,
  string
>;
