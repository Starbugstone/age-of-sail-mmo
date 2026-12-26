import { inspectCalling } from './calling/soloCalling';
import { inspectLog, soloLogKey } from './captainLog/soloLog';
import { inspectCompany, soloCompanyKey } from './company/soloCompany';
import { soloCallingKey } from './company/traits';
import type { Found } from './soloRead';
import { journalKey, pageOnly, readJournal, together, type SoloStore } from './soloStore';
import { inspect, soloTradeKey } from './soloTrade';
import { inspectStory, soloStoryKey } from './story/storySave';

/** The records of a voyage, each with the check that its own reader uses. */
const books: readonly [key: string, inspect: (saved: string | null) => Found<unknown>][] = [
  [soloTradeKey, inspect],
  [soloLogKey, inspectLog],
  [soloCompanyKey, inspectCompany],
  [soloCallingKey, inspectCalling],
  [soloStoryKey, inspectStory],
];

/** Where the original goes: the first free `<key>.damaged-1`, `-2` and so on. */
function aside(store: SoloStore, key: string) {
  let n = 1;
  while (store.getItem(key + '.damaged-' + n) !== null) n++;
  return key + '.damaged-' + n;
}
/**
 * Checks a solo voyage's saves once, as the game opens. A damaged save keeps every part that can be
 * read, and the original stays beside it. Answers with the store to sail on and what to tell the
 * captain, or nothing. Without room for the repair, the voyage goes on in this page and the browser's
 * saves are left as they are.
 */
export function mendSaves(store: SoloStore): { store: SoloStore; told: string } {
  const mended = new Map<string, string>();
  const lost: string[] = [];
  const journal = store.getItem(journalKey);
  const torn = !readJournal(journal);
  if (torn) lost.push('your last deed');
  for (const [key, check] of books) {
    const saved = store.getItem(key);
    const found = check(saved);
    if (!found.lost.length) continue;
    mended.set(aside(store, key), saved!);
    mended.set(key, JSON.stringify(found.save));
    lost.push(...found.lost);
  }
  if (!lost.length) return { store, told: '' };
  const damage = `Part of your saved voyage was damaged and could not be read: ${lost.join(', ')}.`;
  try {
    if (torn) {
      store.setItem(aside(store, journalKey), journal!);
      store.setItem(journalKey, '');
    }
    together(store, (draft) => mended.forEach((value, key) => draft.setItem(key, value)));
    return { store, told: `${damage} The rest is as you left it. A copy of the damaged save stays in this browser.` };
  } catch {
    if (torn)
      try {
        store.setItem(journalKey, journal!);
      } catch {
        /* It never moved. */
      }
    mended.set(journalKey, '');
    return {
      store: pageOnly(store, mended),
      told: `${damage} This browser has no room to repair it, so nothing you do now is saved, and your saved voyage stays as it was. Free some storage for this site, then reload.`,
    };
  }
}
