import { guestMarkets } from './guestMarkets';
import type { MarketBook } from './marketBook';
import { read } from './marketRequest';
import type { Board } from './markets';
import { soloBook } from './soloBook';
import type { SoloStore } from './soloStore';

/** Whose market book this voyage reads (docs/economy.md#market-book). */
export type BookOwner = {
  /** A signed-in captain: the fleet's book on the server. */
  online: boolean;
  /** The shared sea. A guest's session keeps the visits; the prices come from the guest's own economy. */
  sharedSea: boolean;
  store: SoloStore;
};
export type Knowledge = { book: MarketBook; markets?: Record<string, Board> };

/** Everything the captain knows of the world's markets, by visiting ports and hailing ships. */
export async function readKnowledge({ online, sharedSea, store }: BookOwner, now = Date.now()): Promise<Knowledge> {
  if (!online && !sharedSea) return soloBook(store, now);
  const book = await read<MarketBook>('market-book');
  return online ? { book } : { book, markets: guestMarkets(book, store) };
}
