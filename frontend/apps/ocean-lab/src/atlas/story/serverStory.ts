import type { Moves, StoryState } from './storyRules';

/** `story` in an answer of the game's server (docs/api.md#stories). */
export interface StoryNews extends Partial<Omit<StoryState, 'count'>> {
  readonly version: number;
  /** The version `done` and `finds` add to. Absent when they are whole. */
  readonly base?: number;
  readonly dress?: string;
  /** How the stories of the fleet's other captains weigh on its standing. Absent when this answer does not say. */
  readonly others?: Moves;
}
/** A captain's stories as the server last told them. */
export interface ServerStory {
  readonly version: number;
  readonly state: StoryState;
  readonly dress: string;
  readonly others: Moves;
}

/** Null when a change in between never reached this page, so it must read the stories again. */
export function applyStory(known: ServerStory | undefined, news: StoryNews): ServerStory | null {
  const { version, base, dress = '', done, finds = {}, open = null, threads = [], seaAt = 0, quayAt = 0 } = news;
  const others = news.others ?? known?.others ?? [];
  if (known && version === known.version) return news.others ? { ...known, others } : known;
  // A slow answer from before a choice: what the page has is newer.
  if (known && version < known.version) return known;
  if (!done || (base !== undefined && base !== known?.version)) return null;
  const before = base === undefined ? undefined : known?.state;
  const state: StoryState = {
    count: 0,
    open,
    threads,
    seaAt,
    quayAt,
    done: [...(before?.done ?? []), ...done],
    finds: { ...before?.finds, ...finds },
  };
  return { version, dress, state, others };
}
