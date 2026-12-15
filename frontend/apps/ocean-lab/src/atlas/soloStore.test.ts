import { describe, expect, it, vi } from 'vitest';
import { findTowns } from './directory';
import { quote, savedCargoKg, soloMarket } from './markets';
import { memoryStore } from './soloStore';

describe('solo store', () => {
  it('keeps a guest voyage in the page and never touches localStorage', ({ onTestFinished }) => {
    const localStorage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('localStorage', localStorage);
    onTestFinished(() => void vi.unstubAllGlobals());
    // Merchant calls move solo stock with the clock (merchantSupply.ts): pin it and quote from the board.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 15, 12) });
    onTestFinished(() => void vi.useRealTimers());

    const venice = findTowns('Venice')[0]!;
    const store = memoryStore();
    const board = soloMarket(store, venice);
    const total = quote(board.lines!.grain!, board.stock.grain!, 'buy', 5)!;
    const after = soloMarket(store, venice, {
      commandId: 'x',
      commodity: 'grain',
      side: 'buy',
      units: 5,
      maxTotal: total,
      epoch: 0,
    });
    expect(after.purse).toBe(board.purse - total);
    expect(after.hold.grain).toBe(5);
    expect(savedCargoKg(store)).toBeGreaterThan(0);
    expect(localStorage.getItem).not.toHaveBeenCalled();
    expect(localStorage.setItem).not.toHaveBeenCalled();

    // Another page (a reload) starts afresh.
    expect(soloMarket(memoryStore(), venice).hold).toEqual({});
  });
});
