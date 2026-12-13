import { describe, expect, it } from 'vitest';
import { captainCache, forgetCaptains, takeDemoNotice, type CacheStorage } from './captainCache';

const DEMO_SAVE = 'aos.tradeLab.v1';

/** A Storage that fails the test if anything touches the offline demo's save. */
function storage(initial: Record<string, string> = {}): CacheStorage & { map: Map<string, string> } {
  const map = new Map(Object.entries(initial));
  const guard = (key: string) => {
    if (key === DEMO_SAVE) throw new Error('the online build touched the demo save');
  };
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (key) => (guard(key), map.get(key) ?? null),
    setItem: (key, value) => (guard(key), map.set(key, value), undefined),
    removeItem: (key) => (guard(key), map.delete(key), undefined),
  };
}

const captain = {
  revision: 2,
  name: 'Ada',
  createdAt: '2026-12-13T10:00:00Z',
  look: { skin: 'Honey' },
  guide: { enabled: true, oilUnits: 0, storedOilUnits: 0, profitMinor: 0 },
  purseMinor: 30000,
  ship: { activeHull: 'hero-merchant', owned: ['hero-merchant'], capacityKg: 120000, holdMassKg: 0 },
  hold: { salt: 3 },
  entrepot: {},
  berth: null,
};

describe('captainCache', () => {
  it('keeps one entry per account and reads back what it wrote', () => {
    const s = storage();
    captainCache(s, 7).write({ captain, features: { trade: true } });
    captainCache(s, 7).writeVoyage({ clockSec: 12, voyage: { region: 'lab-region' } });
    expect([...s.map.keys()].sort()).toEqual(['aos.online.captain.v1.7', 'aos.online.voyage.v1.7']);
    expect(captainCache(s, 7).read()).toEqual({ captain, features: { trade: true } });
    expect(captainCache(s, 7).readVoyage()).toEqual({ clockSec: 12, voyage: { region: 'lab-region' } });
    expect(captainCache(s, 8).read()).toBeNull();
  });

  it('drops writes after sign-out closes it', () => {
    const s = storage();
    const cache = captainCache(s, 7);
    cache.close();
    cache.write({ captain, features: {} });
    cache.writeVoyage({ clockSec: 1, voyage: null });
    expect(s.map.size).toBe(0);
  });

  it('ignores damaged or forged entries', () => {
    const s = storage({
      'aos.online.captain.v1.7': JSON.stringify({ v: 1, captain: { ...captain, purseMinor: -5 }, features: {} }),
      'aos.online.voyage.v1.7': '{not json',
    });
    expect(captainCache(s, 7).read()).toBeNull();
    expect(captainCache(s, 7).readVoyage()).toBeNull();
  });

  it('forgets other accounts, or every account on sign-out, and leaves the demo save alone', () => {
    const s = storage({
      'aos.online.captain.v1.7': '{}',
      'aos.online.voyage.v1.7': '{}',
      'aos.online.captain.v1.8': '{}',
      'aos.online.voyage.v1.8': '{}',
      'aos.online.demoNotice.v1': '1',
      [DEMO_SAVE]: 'offline progress',
    });
    forgetCaptains(s, 7);
    expect([...s.map.keys()].sort()).toEqual([
      'aos.online.captain.v1.7',
      'aos.online.demoNotice.v1',
      'aos.online.voyage.v1.7',
      DEMO_SAVE,
    ]);
    forgetCaptains(s, null);
    expect([...s.map.keys()].sort()).toEqual(['aos.online.demoNotice.v1', DEMO_SAVE]);
    expect(s.map.get(DEMO_SAVE)).toBe('offline progress');
  });

  it('shows the demo notice once per browser', () => {
    const s = storage();
    expect(takeDemoNotice(s)).toBe(true);
    expect(takeDemoNotice(s)).toBe(false);
    expect(takeDemoNotice(null)).toBe(false);
  });
});
