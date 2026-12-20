import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NAMEPLATE_RULES,
  layoutNameplates,
  loadNameplateFilter,
  nameplateSpoken,
  parseNameplateFilter,
  rangeOpacity,
  saveNameplateFilter,
  type NameplateCandidate,
} from './nameplates';

const rules = DEFAULT_NAMEPLATE_RULES;

function ship(actorId: number, patch: Partial<NameplateCandidate> = {}): NameplateCandidate {
  return {
    actorId,
    kind: 'captain',
    name: `Captain ${actorId}`,
    rangeM: 500,
    // Spread out horizontally by default, so nothing overlaps unless a test says so.
    screen: { x: 100 + actorId * 200, y: 300 },
    widthPx: 120,
    heightPx: 22,
    shipOpacity: 1,
    shipVisible: true,
    ...patch,
  };
}

const ids = (labels: { actorId: number }[]) => labels.map((l) => l.actorId);

describe('rangeOpacity', () => {
  it('is full to 2 km, fades linearly and is gone at 3 km', () => {
    expect(rangeOpacity(0, rules, false)).toBe(1);
    expect(rangeOpacity(2000, rules, false)).toBe(1);
    expect(rangeOpacity(2250, rules, false)).toBeCloseTo(0.75);
    expect(rangeOpacity(2500, rules, false)).toBeCloseTo(0.5);
    expect(rangeOpacity(2999, rules, false)).toBeCloseTo(0.001);
    expect(rangeOpacity(3000, rules, false)).toBe(0);
    expect(rangeOpacity(6000, rules, false)).toBe(0);
  });

  it('switches at the middle of the band, without a gradual fade, under reduced motion', () => {
    expect(rangeOpacity(2000, rules, true)).toBe(1);
    expect(rangeOpacity(2499, rules, true)).toBe(1);
    expect(rangeOpacity(2500, rules, true)).toBe(0);
    for (const m of [0, 1000, 2100, 2400, 2600, 2900]) expect([0, 1]).toContain(rangeOpacity(m, rules, true));
  });

  it('refuses nonsense ranges', () => {
    expect(rangeOpacity(Number.NaN, rules, false)).toBe(0);
    expect(rangeOpacity(-1, rules, false)).toBe(0);
  });
});

describe('layoutNameplates', () => {
  it('keeps names visible and resolves overlap after moving them in from the screen edges', () => {
    const ships = [
      ship(1, { screen: { x: 2, y: 120 } }),
      ship(2, { screen: { x: 138, y: 120 } }),
      ship(3, { screen: { x: 319, y: 120 } }),
    ];
    const shown = layoutNameplates(ships, 'all', { viewportWidth: 320 });
    expect(shown.map((p) => [p.actorId, p.x])).toEqual([
      [1, 64],
      [3, 256],
    ]);
    expect(layoutNameplates(ships, 'all', { viewportWidth: 120 })).toEqual([]);
  });

  it('hides the whole name when its top edge would run behind the combat warning', () => {
    const ships = [ship(1, { screen: { x: 87, y: 90 } }), ship(2, { screen: { x: 87, y: 113 } })];
    expect(ids(layoutNameplates(ships, 'all', { reservedTopPx: 88 }))).toEqual([2]);
  });

  it('labels captains by name and guests by label with the guest tag', () => {
    const labels = layoutNameplates([ship(1), ship(2, { kind: 'guest', name: 'Guest 4821' })], 'all');
    expect(labels).toEqual([
      { actorId: 1, text: 'Captain 1', guest: false, x: 300, y: 300, opacity: 1 },
      { actorId: 2, text: 'Guest 4821', guest: true, x: 500, y: 300, opacity: 1 },
    ]);
    expect(nameplateSpoken('guest', 'Guest 4821')).toBe('Guest 4821 (guest)');
    expect(nameplateSpoken('captain', '  Ada \n Lovelace ')).toBe('Ada Lovelace');
    expect(nameplateSpoken('captain', 'Ada', true)).toBe('Ada (away)');
  });

  it('applies the All / Captains only / Off preference', () => {
    const fleet = [ship(1), ship(2, { kind: 'guest' })];
    expect(ids(layoutNameplates(fleet, 'all'))).toEqual([1, 2]);
    expect(ids(layoutNameplates(fleet, 'captains'))).toEqual([1]);
    expect(layoutNameplates(fleet, 'off')).toEqual([]);
  });

  it('orders nearest first and keeps at most 12', () => {
    const fleet = Array.from({ length: 20 }, (_, i) =>
      ship(i + 1, { rangeM: 2000 - i * 50, screen: { x: i * 130, y: 300 } }),
    );
    const labels = layoutNameplates(fleet, 'all');
    expect(labels).toHaveLength(12);
    expect(ids(labels)).toEqual([20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9]);
  });

  it('drops the farther of two overlapping labels and keeps ones that only touch the margin apart', () => {
    const near = ship(1, { rangeM: 800, screen: { x: 400, y: 300 } });
    const far = ship(2, { rangeM: 900, screen: { x: 450, y: 310 } });
    const clear = ship(3, { rangeM: 1000, screen: { x: 400 + 120 + 2 * rules.marginPx + 1, y: 300 } });
    expect(ids(layoutNameplates([far, clear, near], 'all'))).toEqual([1, 3]);
    // The dropped label does not block a third one that only overlaps it.
    const behindFar = ship(4, { rangeM: 950, screen: { x: 560, y: 310 } });
    expect(ids(layoutNameplates([near, far, behindFar], 'all'))).toEqual([1, 4]);
  });

  it('a dropped overlap frees a slot under the cap for a farther, clear label', () => {
    const fleet = [
      ...Array.from({ length: 12 }, (_, i) => ship(i + 1, { rangeM: 100 + i, screen: { x: 300, y: 300 } })),
      ship(50, { rangeM: 1500, screen: { x: 900, y: 300 } }),
    ];
    expect(ids(layoutNameplates(fleet, 'all'))).toEqual([1, 50]);
  });

  it('breaks equal ranges by actor id, so the choice does not flicker', () => {
    const a = ship(7, { rangeM: 500, screen: { x: 300, y: 300 } });
    const b = ship(3, { rangeM: 500, screen: { x: 310, y: 300 } });
    expect(ids(layoutNameplates([a, b], 'all'))).toEqual([3]);
    expect(ids(layoutNameplates([b, a], 'all'))).toEqual([3]);
  });

  it('lets a live ship win an overlap with an away ship, however near the away ship is', () => {
    const away = ship(3, { rangeM: 0, screen: { x: 300, y: 300 }, away: true });
    const guest = ship(14, { kind: 'guest', rangeM: 0, screen: { x: 300, y: 300 } });
    expect(ids(layoutNameplates([away, guest], 'all'))).toEqual([14]);
    const clear = ship(5, { rangeM: 100, screen: { x: 900, y: 300 }, away: true });
    expect(ids(layoutNameplates([away, guest, clear], 'all'))).toEqual([14, 5]);
  });

  it('fades between 2 and 3 km and multiplies the ship fade', () => {
    const [label] = layoutNameplates([ship(1, { rangeM: 2500, shipOpacity: 0.5 })], 'all');
    expect(label?.opacity).toBeCloseTo(0.25);
    expect(layoutNameplates([ship(1, { rangeM: 3000 })], 'all')).toEqual([]);
    expect(layoutNameplates([ship(1, { rangeM: 2500 })], 'all', { reducedMotion: true })).toEqual([]);
    expect(layoutNameplates([ship(1, { rangeM: 2400 })], 'all', { reducedMotion: true })[0]?.opacity).toBe(1);
  });

  it('hides labels off screen, beyond range, on ships not drawn, on departed ships and on the own ship', () => {
    expect(layoutNameplates([ship(1, { screen: null })], 'all')).toEqual([]);
    expect(layoutNameplates([ship(1, { rangeM: 7000 })], 'all')).toEqual([]);
    expect(layoutNameplates([ship(1, { shipVisible: false })], 'all')).toEqual([]);
    expect(layoutNameplates([ship(1, { shipOpacity: 0 })], 'all')).toEqual([]);
    expect(ids(layoutNameplates([ship(1), ship(2)], 'all', { selfActorId: 2 }))).toEqual([1]);
  });
});

describe('the stored preference', () => {
  it('defaults to All for anything unknown or unreadable', () => {
    expect(parseNameplateFilter('captains')).toBe('captains');
    expect(parseNameplateFilter('off')).toBe('off');
    expect(parseNameplateFilter('everyone')).toBe('all');
    expect(parseNameplateFilter(null)).toBe('all');
    expect(loadNameplateFilter(null)).toBe('all');
    expect(
      loadNameplateFilter({
        getItem: () => {
          throw new Error('SecurityError');
        },
      }),
    ).toBe('all');
  });

  it('round-trips through storage and survives a storage that throws', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    saveNameplateFilter(storage, 'captains');
    expect(data.get('aos.nameplates')).toBe('captains');
    expect(loadNameplateFilter(storage)).toBe('captains');
    expect(() =>
      saveNameplateFilter(
        {
          setItem: () => {
            throw new Error('QuotaExceeded');
          },
        },
        'off',
      ),
    ).not.toThrow();
  });
});
