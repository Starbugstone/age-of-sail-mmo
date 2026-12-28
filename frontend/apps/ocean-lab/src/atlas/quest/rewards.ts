import type { Moment } from '../captainLog/moments';
import { keepNote, type SoloStore } from '../soloStore';

/** One thing that a finished mission brought, or took. Its figure comes from what was settled. */
export interface Gain {
  readonly kind: 'silver' | 'goods' | 'renown' | 'standing' | 'skill' | 'title' | 'friend' | 'ornament' | 'regard';
  readonly what: string;
  /** Where the captain finds it. */
  readonly where: string;
  readonly loss?: true;
}
/** What a finished mission brought (docs/quest-presence.md#the-reward). */
export interface Reward {
  /** Names this very settlement, so that it is shown once in every tab and after a reload. */
  readonly key: string;
  readonly gains: readonly Gain[];
  readonly next: string;
}
/** A reward that the log keeps, with the time it was settled. */
export type Kept = readonly [atMs: number, moment: Moment];

interface Notes {
  /** Settled, and not yet seen. */
  readonly waiting: readonly Moment[];
  readonly told: readonly string[];
  readonly kept: readonly Kept[];
}
const TOLD = 60;
export const KEPT = 30;
export const rewardKey = (captain: number | null) => 'maestrale.captain.rewards.v1.' + (captain ?? 'solo');
const readable = (m: Moment | undefined) => typeof m?.title === 'string' && Array.isArray(m.reward?.gains);

/**
 * Rewards on their way to the captain. One waits here from the moment it is settled until it has been on
 * the screen: through a fight, a berth, a reload and a closed tab. The first tab that shows it takes it.
 */
export function rewardNotes(store: SoloStore, captain: number | null) {
  const key = rewardKey(captain);
  function read(): Notes {
    try {
      const { waiting = [], told = [], kept = [] } = JSON.parse(store.getItem(key) ?? '{}') as Partial<Notes>;
      return { waiting: waiting.filter(readable), told: [...told], kept: kept.filter(([, m]) => readable(m)) };
    } catch {
      return { waiting: [], told: [], kept: [] };
    }
  }
  const save = (notes: Notes) => keepNote(store, key, JSON.stringify(notes));
  return {
    key,
    read,
    /** Writes down what is new and answers with what is still to be shown. Other news passes through. */
    add(news: readonly Moment[], nowMs: number): readonly Moment[] {
      const notes = read();
      const known = new Set([...notes.told, ...notes.waiting.map((m) => m.reward!.key)]);
      const fresh = news.filter((m) => !m.reward || !known.has(m.reward.key));
      const settled = fresh.filter((m) => m.reward);
      if (settled.length)
        save({
          ...notes,
          waiting: [...notes.waiting, ...settled],
          kept: [
            ...settled
              .filter((m) => m.keep)
              .map((m): Kept => [nowMs, m])
              .reverse(),
            ...notes.kept,
          ].slice(0, KEPT),
        });
      return fresh;
    },
    shown(reward: string) {
      const notes = read();
      if (notes.told.includes(reward)) return;
      save({
        ...notes,
        waiting: notes.waiting.filter((m) => m.reward!.key !== reward),
        told: [...notes.told, reward].slice(-TOLD),
      });
    },
  };
}
export type RewardNotes = ReturnType<typeof rewardNotes>;
