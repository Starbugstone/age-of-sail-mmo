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

const lastMove = (moves: Moves) => moves.at(-1)?.[0] ?? -Infinity;

/** Null when a change in between never reached this page, so it must read the stories again. */
export function applyStory(known: ServerStory | undefined, news: StoryNews): ServerStory | null {
  const { version, base, dress = '', done, finds = {}, open = null, threads = [], seaAt = 0, quayAt = 0 } = news;
  const others = news.others ?? known?.others ?? [];
  if (known && version === known.version) return news.others ? { ...known, others } : known;
  // A slow answer from before a choice: what the page has of this captain is newer. The other captains'
  // choices have no part in the version, so what it tells of them may still be news.
  if (known && version < known.version)
    return news.others && lastMove(news.others) > lastMove(known.others) ? { ...known, others: news.others } : known;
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
