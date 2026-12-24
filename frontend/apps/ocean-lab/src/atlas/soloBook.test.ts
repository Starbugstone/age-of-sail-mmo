import { describe, expect, it } from 'vitest';
import { towns } from './directory';
import { posted, quote, soloMarket, type Board } from './markets';
import { learnPrices, soloBook, soloBookKey, startingPorts } from './soloBook';
import { memoryStore, type SoloStore } from './soloStore';

const at = Date.parse('2026-06-21T12:10:00Z');
const hour = 3_600_000;
const venice = towns.find((t) => t.name === 'Venice')!;
const split = towns.find((t) => t.name === 'Split')!;

describe('solo market book', () => {
  it('starts with home, three large ports well apart and the town next door', () => {
    const { book } = soloBook(memoryStore(), at);
    expect(Object.keys(book.entries).sort()).toEqual(startingPorts().sort());
    const names = startingPorts().map((id) => towns.find((t) => t.id === id)!.name);
    expect(names).toEqual(['Venice', 'Piran', 'Pula', 'Rimini', 'Chioggia']);
    expect(Object.values(book.entries).every((e) => e.source === 'seeded' && e.observedAt === at)).toBe(true);
    expect(book.entries[split.id]).toBeUndefined();
  });

  it('learns a port by docking and by hailing, and survives a reload', () => {
    const store = memoryStore();
    expect(learnPrices(store, split.id, 'hail', at - 2 * hour, at, 'Red Egret')).toBe('new');
    expect(learnPrices(store, split.id, 'docked', at)).toBe('newer');
    const reloaded = memoryStore();
    reloaded.setItem(soloBookKey, store.getItem(soloBookKey)!);
    const { book, markets } = soloBook(reloaded, at + hour);
    expect(book.entries[split.id]).toMatchObject({ observedAt: at, source: 'docked' });
    const live = soloMarket(store, split, undefined, at);
    for (const good of Object.keys(live.lines!)) {
      expect(book.entries[split.id]!.goods[good]).toEqual(posted(live, good));
      expect(posted(markets[split.id]!, good)).toEqual(posted(live, good));
    }
  });

  it('keeps the newer sighting when older news arrives', () => {
    const store = memoryStore();
    learnPrices(store, split.id, 'docked', at);
    expect(learnPrices(store, split.id, 'hail', at - hour, at, 'Red Egret')).toBe('known');
    expect(soloBook(store, at).book.entries[split.id]!.source).toBe('docked');
  });

  it('keeps remote prices frozen while the market moves on', () => {
    const store = memoryStore();
    learnPrices(store, split.id, 'docked', at);
    const before = soloBook(store, at).book.entries[split.id]!.goods;
    const board: Board = soloMarket(store, split, undefined, at + 60_000);
    const [good, line] = Object.entries(board.lines!).find(([id]) => board.stock[id]! > 20)!;
    const maxTotal = quote(line, board.stock[good]!, 'buy', 10)!;
    soloMarket(
      store,
      split,
      { commandId: 'a', epoch: 0, side: 'buy', commodity: good, units: 10, maxTotal },
      at + 60_000,
    );
    expect(soloBook(store, at + 5 * hour).book.entries[split.id]!.goods).toEqual(before);
    // A merchant who left before that order cannot be placed in time any more.
    expect(learnPrices(store, split.id, 'hail', at - 2 * hour, at + hour, 'Red Egret')).toBe('known');
  });

  it('lasts for the voyage when the browser refuses to store it', () => {
    const blocked: SoloStore = {
      getItem: () => null,
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(learnPrices(blocked, split.id, 'docked', at)).toBe('new');
    expect(soloBook(blocked, at).book.entries[split.id]!.source).toBe('docked');
  });
});
