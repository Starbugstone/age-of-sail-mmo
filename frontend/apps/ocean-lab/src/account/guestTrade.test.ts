import { describe, expect, it, vi } from 'vitest';
import type { ShipMotionState } from '@aos/contracts';
import { dayPhaseAt } from '@aos/wildlife';
import { GUEST_HULL_REFUSAL, guestTradeFactory, memoryStorage } from './guestTrade';

const velastra = { x: 125, z: 43 };
const atBerth = (): ShipMotionState => ({
  pos: { ...velastra },
  headingRad: Math.PI / 2,
  speedMs: 0,
  yawRateRadS: 0,
  sails: 'furled',
  sailFill: 0,
  grounded: false,
});
const options = {
  motion: atBerth,
  timeSec: () => 0,
  calendar: () => ({ season: 'summer' as const, dayPhase: dayPhaseAt(10) }),
  feedingBout: () => false,
};

describe('guest trade', () => {
  it('plays the demo rules in memory and never touches localStorage', ({ onTestFinished }) => {
    const localStorage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('window', { localStorage });
    onTestFinished(() => void vi.unstubAllGlobals());

    const trade = guestTradeFactory(options);
    expect(trade.snapshot().authority).toBe('lab');
    expect(trade.dock('velastra')).toMatchObject({ ok: true });
    const bought = trade.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 10 });
    expect(bought).toMatchObject({ ok: true });
    trade.persist();
    expect(trade.snapshot().hold.usedKg).toBeGreaterThan(0);
    expect(localStorage.getItem).not.toHaveBeenCalled();
    expect(localStorage.setItem).not.toHaveBeenCalled();

    // A second voyage (a reload) starts afresh.
    expect(guestTradeFactory(options).snapshot().hold.usedKg).toBe(0);
  });

  it('refuses a new hull, which would reload the page and end the voyage', () => {
    vi.stubGlobal('window', {});
    const trade = guestTradeFactory(options);
    void trade.dock('velastra');
    expect(trade.outfit('three-mast-trader')).toEqual({ ok: false, reason: GUEST_HULL_REFUSAL });
    vi.unstubAllGlobals();
  });

  it('keeps values only for the life of the store', () => {
    const a = memoryStorage();
    a.setItem('k', 'v');
    expect(a.getItem('k')).toBe('v');
    a.removeItem('k');
    expect(a.getItem('k')).toBeNull();
    expect(memoryStorage().getItem('k')).toBeNull();
  });
});
