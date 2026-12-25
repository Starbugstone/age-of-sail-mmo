import { describe, expect, it } from 'vitest';
import { towns } from './directory';
import type { Buyer } from './leads';
import {
  bulkSummary,
  chipParts,
  deskLayout,
  pillParts,
  typedUnits,
  buyerDestination,
  fillStamp,
  leadValue,
  noLeadNote,
  offerEnded,
  pickLead,
  presets,
  priceMoveText,
  quayAdvice,
  quayPoint,
  quayStatus,
  rankByLead,
  roleOf,
  signed,
  silver,
  tonnes,
  versusAverage,
} from './tradeDesk';

const venice = towns.find((t) => t.name === 'Venice')!;
const buyer = (port: string, km: number, profit: number | null, proceeds = 10000): Buyer => ({
  port,
  km,
  sell: 300,
  roomBand: 'plenty',
  units: 10,
  cost: profit === null ? null : proceeds - profit,
  proceeds,
  profit,
  cap: 20,
  ladder: [
    [1, 1100],
    [10, proceeds],
    [20, proceeds + 5000],
  ],
});

describe('amounts', () => {
  it('reads soldi as silver with a true minus sign', () => {
    expect(silver(29763)).toBe('297.63');
    expect(signed(27661)).toBe('+276.61');
    expect(signed(-120)).toBe('−1.20');
    expect(signed(0)).toBe('±0.00');
    expect(tonnes(120000 - 4300)).toBe('115.7');
  });
});

describe('quay status', () => {
  const at = quayPoint(venice);
  it('opens trading only moored: furled, under 1 kn, within 475 m', () => {
    expect(quayStatus({ pos: at, headingRad: 0, target: null, speed: 0, sails: 'furled' }, venice, false)).toEqual({
      open: true,
      pill: 'Moored · trading open',
      reasons: [],
    });
    const away = quayStatus(
      { pos: { x: at.x + 2300, z: at.z }, headingRad: 0, target: null, speed: 5, sails: 'full' },
      venice,
      true,
    );
    expect(away.open).toBe(false);
    expect(away.pill).toBe('Prices only · trade at the quay');
    expect(away.reasons).toEqual([
      'come within 475 m (1.2 nm away)',
      'slow below 1 kn',
      'furl sails',
      'rejoin the shared sea',
    ]);
    expect(quayAdvice(away)).toBe(
      'To trade here, come within 475 m (1.2 nm away) · slow below 1 kn · furl sails · rejoin the shared sea.',
    );
    expect(quayStatus(undefined, venice, false).reasons).toEqual(['bring your ship to the quay']);
  });
});

describe('ledger wording', () => {
  it('tags the role of a good here', () => {
    const market = { supply: 'salt', demand: 'wine', makes: ['glass'], wants: ['spices'] };
    expect(['salt', 'wine', 'glass', 'spices', 'grain'].map((id) => roleOf(market, id))).toEqual([
      'Local export',
      'Local import',
      'Made here',
      'Wanted here',
      null,
    ]);
  });
  it('compares the posted mid price with the map average in words and arrows', () => {
    const q = { buy: 210, sell: 190, stockBand: 'plenty', roomBand: 'plenty' } as const;
    expect(versusAverage(q, 300)).toMatchObject({ band: 'below', pct: -33, chip: '▼ 33% below' });
    expect(versusAverage(q, 160)).toMatchObject({ band: 'above', chip: '▲ 25% above' });
    expect(versusAverage(q, 202)).toMatchObject({ band: 'near', chip: '≈ Near average' });
    expect(versusAverage(q, undefined)).toBeNull();
  });
  it('says why a good has no lead', () => {
    expect(noLeadNote('Wanted here', 900, true, 'sack')).toBe('Dear here: a place to sell, not buy');
    expect(noLeadNote('Local import', 900, true, 'sack')).toBe('Dear here: a place to sell, not buy');
    expect(noLeadNote(null, 900, false, 'sack')).toBe('No room or silver for one sack');
    expect(noLeadNote('Made here', 900, true, 'sack')).toBe('No profitable buyer you know within 486 nm');
  });
});

describe('leads', () => {
  const far = buyer('far', 656, 27661),
    near = buyer('near', 44, 9000),
    unknown = buyer('unknown', 100, null, 15000);
  it('picks the most silver for a trip and the most silver per km for short hops', () => {
    expect(pickLead([near, far], 'trip')).toBe(far);
    expect(pickLead([near, far], 'hop')).toBe(near);
    expect(pickLead([], 'trip')).toBeNull();
    expect(pickLead([buyer('loss', 10, -5)], 'trip')).toBeNull();
  });
  it('values a stack of unknown cost by its proceeds', () => {
    expect(leadValue(unknown)).toBe(15000);
    expect(pickLead([far, unknown], 'trip')).toBe(far);
  });
  it('ranks goods by their lead, then the goods without one by name', () => {
    const rows = [
      { name: 'Wine', lead: null },
      { name: 'Glass', lead: far },
      { name: 'Grain', lead: near },
      { name: 'Copper', lead: null },
    ];
    expect(rankByLead(rows, 'trip').map((r) => r.name)).toEqual(['Glass', 'Grain', 'Copper', 'Wine']);
    expect(rankByLead(rows, 'hop').map((r) => r.name)).toEqual(['Grain', 'Glass', 'Copper', 'Wine']);
  });
  it('reads a lead buyer’s proceeds for any quantity from its ladder', () => {
    const d = buyerDestination(far);
    expect(d.proceeds(10)).toBe(10000);
    expect(d.proceeds(1)).toBe(1100);
    // Past the buyer's room the proceeds stay flat.
    expect(d.proceeds(40)).toBe(15000);
    expect(d).toMatchObject({ port: 'far', km: 656, cap: 20, best: 10, estimate: false });
  });
});

describe('order slip', () => {
  it('offers Best, Half and Max when buying, All when selling', () => {
    expect(presets('buy', 239, 44)).toEqual([
      { label: 'Best 44', units: 44, best: true },
      { label: 'Half', units: 119 },
      { label: 'Max 239', units: 239 },
    ]);
    expect(presets('sell', 60, 60)).toEqual([
      { label: 'Half', units: 30 },
      { label: 'All 60', units: 60 },
    ]);
    expect(presets('buy', 1, null)).toEqual([{ label: 'Max 1', units: 1 }]);
    expect(presets('buy', 0, 3)).toEqual([]);
  });
  it('summarises the average price and the bulk move', () => {
    expect(bulkSummary(5, 930, 186)).toMatchObject({ average: 186, note: 'posted price' });
    expect(bulkSummary(600, 121200, 186).note).toBe('+8.6% bulk');
    expect(bulkSummary(10, 1800, 190).note).toBe('−5.3% bulk');
  });
  it('words a price move with its percentage', () => {
    expect(priceMoveText(29763, 30520)).toBe('Price moved: 297.63 → 305.20 (+2.5%).');
    expect(priceMoveText(17799, 17500)).toBe('Price moved: 177.99 → 175.00 (−1.7%).');
  });
  it('stamps a fill with what changed', () => {
    expect(fillStamp('buy', 44, null, 0)).toBe('+44 aboard');
    expect(fillStamp('sell', 60, 2314, 17799)).toBe('+23.14');
    expect(fillStamp('sell', 6, null, 900)).toBe('+9.00');
  });
});

describe('desk layout', () => {
  it('lets width alone choose one pane or two, and height alone the density', () => {
    // 14 px type: one pane up to 504 px wide, short up to 364 px high.
    expect(deskLayout(390, 844, 14)).toEqual({ single: true, short: false, compact: true });
    expect(deskLayout(504, 844, 14).single).toBe(true);
    expect(deskLayout(505, 844, 14).single).toBe(false);
    // Phone landscape is short but wide: it stays split.
    expect(deskLayout(640, 320, 14)).toEqual({ single: false, short: true, compact: true });
    expect(deskLayout(854, 392, 14)).toEqual({ single: false, short: false, compact: false });
    expect(deskLayout(1120, 720, 14)).toEqual({ single: false, short: false, compact: false });
  });
  it('scales with the interface type size and ignores an unmeasured box', () => {
    expect(deskLayout(560, 800, 16.8).single).toBe(true);
    expect(deskLayout(0, 0, 14)).toEqual({ single: false, short: false, compact: false });
    expect(deskLayout(390, 844, 0).single).toBe(true);
  });
});

describe('typed quantity', () => {
  it('follows the suggestion until the captain types', () => {
    expect(typedUnits(null, 12)).toBe(12);
    expect(typedUnits('7', 12)).toBe(7);
    expect(typedUnits(7, 12)).toBe(7);
  });
  it('reads a cleared or unfinished field as no quantity, not the suggestion', () => {
    expect(typedUnits('', 12)).toBeNaN();
    expect(typedUnits('1.5', 12)).toBeNaN();
    expect(typedUnits('abc', 12)).toBeNaN();
  });
});

describe('versus chip parts', () => {
  it('keeps the arrow and the figure when the word is dropped', () => {
    expect(chipParts('▼ 36% below')).toEqual(['▼ 36%', ' below']);
    expect(chipParts('▲ 5% above')).toEqual(['▲ 5%', ' above']);
    expect(chipParts('≈ Near average')).toEqual(['≈ Near', ' average']);
    expect(chipParts('Near')).toEqual(['Near', '']);
  });
});

describe('quay pill parts', () => {
  it('splits the short word from the rest without changing the text', () => {
    for (const pill of ['Moored · trading open', 'Prices only · trade at the quay']) {
      const [short, rest] = pillParts(pill);
      expect(short + rest).toBe(pill);
      expect(short).not.toContain('·');
    }
    expect(pillParts('Moored')).toEqual(['Moored', '']);
  });
});

describe('an open price offer', () => {
  const buy = { to: 1500, order: { side: 'buy', units: 5 } };
  it('stands while a reloaded board still quotes its price', () => {
    expect(offerEnded({ total: 1500, most: 9 }, buy)).toBeNull();
    // Away from the quay the board has no live prices to compare.
    expect(offerEnded(null, buy)).toBeNull();
  });
  it('ends when the price moves again, either way', () => {
    expect(offerEnded({ total: 1600, most: 9 }, buy)).toMatch(/^The price moved again\./);
    expect(offerEnded({ total: 1400, most: 9 }, buy)).toMatch(/^The price moved again\./);
    const sell = { to: 900, order: { side: 'sell', units: 5 } };
    expect(offerEnded({ total: 850, most: 5 }, sell)).toMatch(/^The price moved again\./);
  });
  it('ends when the units no longer fit, and says how many do', () => {
    expect(offerEnded({ total: null, most: 3 }, buy)).toContain('You can now buy 3 at most.');
    expect(offerEnded({ total: 1500, most: 4 }, buy)).toContain('You can now buy 4 at most.');
  });
});
