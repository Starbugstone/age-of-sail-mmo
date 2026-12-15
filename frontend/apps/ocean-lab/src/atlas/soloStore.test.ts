import { describe, expect, it, vi } from 'vitest';
import { findTowns } from './directory';
import { savedCargoKg, soloMarket } from './markets';
import { memoryStore } from './soloStore';

describe('solo store', () => {
  it('keeps a guest voyage in the page and never touches localStorage', ({ onTestFinished }) => {
    const localStorage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('localStorage', localStorage);
    onTestFinished(() => void vi.unstubAllGlobals());

    const venice = findTowns('Venice')[0]!;
    const store = memoryStore();
    const board = soloMarket(store, venice);
    const total = 930; // 5 grain at Venice's target stock (markets.test.ts)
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
