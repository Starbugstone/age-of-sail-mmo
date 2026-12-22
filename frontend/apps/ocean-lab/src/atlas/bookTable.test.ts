import { describe, expect, it } from 'vitest';
import { bookRows } from './bookTable';
import { since, sourceText } from './marketBook';
import { towns } from './directory';

const [a, b, c, d] = towns;
const quote = (buy: number, sell: number, residentsOnly = false) => ({
  buy,
  sell,
  residentsOnly,
  stockBand: 'plenty' as const,
  roomBand: 'plenty' as const,
});
const entry = (observedAt: number, goods: Record<string, ReturnType<typeof quote>>) => ({
  observedAt,
  source: 'docked',
  goods,
});

describe('the market book table', () => {
  it('lists the newest news first and points out what is cheap and dear', () => {
    const rows = bookRows({
      serverTimeMs: 100,
      entries: {
        [a!.id]: entry(10, { grain: quote(100, 90), salt: quote(200, 190) }),
        [b!.id]: entry(30, { grain: quote(205, 195), salt: quote(200, 190) }),
        [c!.id]: entry(20, { grain: quote(300, 290) }),
        'gn-0': entry(40, { grain: quote(1, 1) }),
      },
    });
    expect(rows.map((r) => r.id)).toEqual([b!.id, c!.id, a!.id]);
    expect(rows[2]).toMatchObject({ cheap: { id: 'grain', price: 100 }, dear: null });
    expect(rows[1]).toMatchObject({ cheap: null, dear: { id: 'grain', price: 290 } });
    // Two ports are too few to call salt cheap or dear.
    expect(rows[0]).toMatchObject({ cheap: null, dear: null });
  });

  it('never recommends buying what the residents keep', () => {
    const rows = bookRows({
      serverTimeMs: 100,
      entries: {
        [a!.id]: entry(1, { grain: quote(100, 90, true) }),
        [b!.id]: entry(1, { grain: quote(300, 290) }),
        [c!.id]: entry(1, { grain: quote(300, 290) }),
        [d!.id]: entry(1, { grain: quote(300, 290) }),
      },
    });
    const kept = rows.find((r) => r.id === a!.id)!;
    expect(kept.cheap).toBeNull();
    expect(kept.goods[0]).toMatchObject({ buy: null, sell: 90 });
  });

  it('says when and how news arrived', () => {
    const hour = 3_600_000;
    expect([since(0, 0), since(0, 42 * 60_000), since(0, 3 * hour), since(0, 50 * hour)]).toEqual([
      'just now',
      '42 min ago',
      '3 h ago',
      '2 d ago',
    ]);
    expect(sourceText('docked')).toBe('seen in port');
    expect(sourceText('hail', 'Red Egret')).toBe('from Red Egret');
    expect(sourceText('seeded')).toBe('from your first charts');
  });
});
