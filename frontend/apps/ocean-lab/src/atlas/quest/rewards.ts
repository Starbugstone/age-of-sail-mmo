import type { Moment } from '../captainLog/moments';
import type { SoloStore } from '../soloStore';

const kinds = ['silver', 'goods', 'renown', 'standing', 'skill', 'title', 'friend', 'ornament', 'regard'] as const;
/** One thing that a finished mission brought, or took. Its figure comes from what was settled. */
export interface Gain {
  readonly kind: (typeof kinds)[number];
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
const isGain = (g: Partial<Gain> | null) =>
  kinds.includes(g?.kind as Gain['kind']) && typeof g!.what === 'string' && typeof g!.where === 'string';
const readable = (m: Partial<Moment> | null | undefined) =>
  [m?.title, m?.detail, m?.reward?.key].every((words) => typeof words === 'string') &&
  Array.isArray(m!.reward!.gains) &&
  m!.reward!.gains.every(isGain);

/**
 * Rewards on their way to the captain. One waits here from the moment it is settled until it has been on
 * the screen: through a fight, a berth, a reload and a closed tab. The first tab that shows it takes it.
 */
export function rewardNotes(store: SoloStore, captain: number | null) {
  const key = rewardKey(captain);
  /** What the browser had no room for. It holds as long as the page. */
  let unsaved: Notes | undefined;
  function stored(): Notes {
    try {
      const { waiting = [], told = [], kept = [] } = JSON.parse(store.getItem(key) ?? '{}') as Partial<Notes>;
      return {
        waiting: waiting.filter(readable),
        told: [...told],
        kept: kept.filter((row) => Array.isArray(row) && readable(row[1])),
      };
    } catch {
      return { waiting: [], told: [], kept: [] };
    }
  }
  function read(): Notes {
    const saved = stored();
    if (!unsaved) return saved;
    const told = [...new Set([...saved.told, ...unsaved.told])];
    return { ...unsaved, waiting: unsaved.waiting.filter((m) => !told.includes(m.reward!.key)), told };
  }
  function save(notes: Notes) {
    try {
      store.setItem(key, JSON.stringify(notes));
      unsaved = undefined;
    } catch {
      unsaved = notes;
    }
  }
  return {
    key,
    read,
    /**
     * Writes down what is new and answers with what this page still has to show. `queue` is what waits here
     * already. A reward that only waits in another tab is shown here too: that tab may be hidden.
     */
    add(news: readonly Moment[], nowMs: number, queue: readonly Moment[] = []): readonly Moment[] {
      const notes = read();
      const known = new Set([...notes.told, ...queue.map((m) => m.reward?.key)]);
      const fresh = news.filter((m) => !m.reward || !known.has(m.reward.key));
      const waiting = new Set(notes.waiting.map((m) => m.reward!.key));
      const settled = fresh.filter((m) => m.reward && !waiting.has(m.reward.key));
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
