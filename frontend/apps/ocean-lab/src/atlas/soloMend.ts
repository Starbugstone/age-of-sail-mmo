import { soloLogKey } from './captainLog/soloLog';
import { soloCompanyKey } from './company/soloCompany';
import { together, type SoloStore } from './soloStore';
import { inspect, record, soloTradeKey } from './soloTrade';

/** Here because the stories load later (story/soloStory.ts). */
export const soloStoryKey = 'maestrale.captain.story.v1';

const named = (row: unknown) => record(row) && typeof row.kind === 'string' && typeof row.id === 'string';
const tables = (saved: Record<string, unknown>, names: string[]) =>
  names.every((name) => saved[name] === undefined || record(saved[name]));
const lists = (saved: Record<string, unknown>, names: string[]) =>
  names.every((name) => saved[name] === undefined || Array.isArray(saved[name]));
/** The other saves of a voyage: whole, or begun again. Leave out what an older release did not write. */
const books: readonly [key: string, name: string, sound: (saved: Record<string, unknown>) => boolean][] = [
  [
    soloLogKey,
    'the captain’s log',
    (s) => record(s.counters) && Array.isArray(s.entries) && s.entries.every(named) && Array.isArray(s.hailed),
  ],
  [soloCompanyKey, 'officers', (s) => lists(s, ['crew', 'met']) && tables(s, ['xp', 'forks'])],
  [
    soloStoryKey,
    'stories',
    (s) =>
      tables(s, ['state']) && (!record(s.state) || (lists(s.state, ['done', 'threads']) && tables(s.state, ['finds']))),
  ],
];
function readable(text: string | null, sound: (saved: Record<string, unknown>) => boolean) {
  try {
    const saved: unknown = JSON.parse(text ?? 'null');
    return saved === null || (record(saved) && sound(saved));
  } catch {
    return false;
  }
}

function setAside(store: SoloStore, key: string) {
  let n = 1;
  while (store.getItem(key + '.damaged-' + n) !== null) n++;
  store.setItem(key + '.damaged-' + n, store.getItem(key)!);
}
/**
 * Checks a solo voyage's saves once, as the game opens. A damaged save keeps every part that can be
 * read, and the original stays beside it under `<key>.damaged-1`, `-2` and so on. Answers with what to
 * tell the captain, or nothing.
 */
export function mendSaves(store: SoloStore): string {
  try {
    const lost = together(store, (draft) => {
      const trade = inspect(draft.getItem(soloTradeKey));
      if (trade.lost.length) {
        setAside(draft, soloTradeKey);
        draft.setItem(soloTradeKey, JSON.stringify(trade.save));
      }
      const unread = books.filter(([key, , sound]) => !readable(draft.getItem(key), sound));
      for (const [key] of unread) {
        setAside(draft, key);
        draft.setItem(key, 'null');
      }
      return [...trade.lost, ...unread.map(([, name]) => name)];
    });
    if (!lost.length) return '';
    return `Part of your saved voyage was damaged and could not be read: ${lost.join(', ')}. The rest is as you left it. A copy of the damaged save stays in this browser.`;
  } catch {
    return 'Your saved voyage is damaged, and this browser has no room to repair it. Free some storage for this site, then reload. Nothing was changed.';
  }
}
