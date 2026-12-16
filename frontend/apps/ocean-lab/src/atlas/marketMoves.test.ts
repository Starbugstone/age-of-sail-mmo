import { describe, expect, it, vi } from 'vitest';
import {
  ago,
  awaySummary,
  describe as describeMove,
  fetchMoves,
  goodsPhrase,
  markSeen,
  newestId,
  notices,
  parseMove,
  parseMovesAnswer,
  percent,
  reason,
  saveWatch,
  type Mine,
} from './marketMoves';

const order = {
  kind: 'order',
  id: 7,
  atMs: 1_765_800_000_000,
  port: 'gn-3164603',
  portName: 'Venice',
  commodity: 'grain',
  side: 'sell',
  units: 600,
  priceBefore: 194,
  priceAfter: 171,
  moveBp: -1185,
  captain: 'Rossi',
  own: false,
};
const mine: Mine = { watch: ['salt'], carried: ['grain'], seenId: 3, name: 'Bianchi', away: null };
const answer = {
  moves: [order],
  mine: { ...mine, away: { entries: [order], more: true } },
  limits: { watch: 8, thresholdBp: 400 },
  serverTimeMs: 1_765_800_600_000,
};

describe('market moves feed', () => {
  it('reads the documented answer and drops kinds it does not know', () => {
    const parsed = parseMovesAnswer({ ...answer, moves: [order, { ...order, id: 8, kind: 'riot' }] });
    expect(parsed?.moves).toHaveLength(1);
    expect(parsed?.mine?.away).toEqual({ entries: [expect.objectContaining({ id: 7, side: 'sell' })], more: true });
    expect(parsed?.watchLimit).toBe(8);
    expect(parseMovesAnswer({ ...answer, mine: null })?.mine).toBeNull();
    expect(parseMovesAnswer({ ...answer, serverTimeMs: '1' })).toBeNull();
    expect(parseMovesAnswer({ ...answer, mine: { ...mine, watch: 'salt' } })).toBeNull();
  });

  it('rejects malformed orders and keeps the event slot for world events', () => {
    expect(parseMove({ ...order, units: 0 })).toBeNull();
    expect(parseMove({ ...order, side: 'store' })).toBeNull();
    expect(parseMove({ ...order, captain: 4 })).toBeNull();
    expect(parseMove({ ...order, port: null })).toBeNull();
    expect(
      parseMove({ kind: 'event', id: 9, atMs: 1, port: null, portName: null, commodity: 'grain', moveBp: 900 }),
    ).toEqual({ kind: 'event', id: 9, atMs: 1, port: null, portName: null, commodity: 'grain', moveBp: 900 });
  });

  it('names the captain by default and a merchant after an opt-out', () => {
    const move = parseMove(order)!;
    expect(describeMove(move)).toBe('Captain Rossi sold 600 sacks of grain at Venice: price −12%');
    expect(describeMove(parseMove({ ...order, captain: null })!)).toBe(
      'A merchant sold 600 sacks of grain at Venice: price −12%',
    );
    expect(describeMove(parseMove({ ...order, own: true, side: 'buy', moveBp: 520 })!)).toBe(
      'You bought 600 sacks of grain at Venice: price +5%',
    );
    expect(
      describeMove(
        parseMove({ kind: 'event', id: 9, atMs: 1, port: null, portName: null, commodity: 'salt', moveBp: -800 })!,
      ),
    ).toBe('The Mediterranean · Salt: price −8%');
    const event = {
      kind: 'harvest-failure',
      label: 'Harvest failure',
      region: 'sicily',
      regionName: 'Sicily and Malta',
      startMs: 0,
      endMs: 49 * 3_600_000,
      valuePercent: 30,
      targetPercent: -40,
    };
    const harvest = {
      kind: 'event',
      id: 10,
      atMs: 0,
      port: null,
      portName: null,
      commodity: 'grain',
      moveBp: 3000,
      event,
    };
    const parsed = parseMove(harvest)!;
    expect(describeMove(parsed)).toBe('Harvest failure · Sicily and Malta: grain prices +30% for about 2 days');
    expect(
      describeMove(parseMove({ ...harvest, commodity: 'glass', event: { ...event, endMs: 20 * 3_600_000 } })!),
    ).toBe('Harvest failure · Sicily and Malta: Venetian glass prices +30% for about 20 h');
    // A malformed detail falls back to the generic wording rather than dropping the entry.
    expect(describeMove(parseMove({ ...harvest, event: { ...event, label: 3 } })!)).toBe(
      'The Mediterranean · Grain: price +30%',
    );
    expect(reason(parsed, { watch: ['grain'], carried: [], seenId: null, name: null, away: null })).toBe('watched');
  });

  it('formats goods, percentages and ages in plain words', () => {
    expect(goodsPhrase('glass', 12)).toBe('12 crates of Venetian glass');
    expect(goodsPhrase('olive-oil', 1)).toBe('1 jar of olive oil');
    expect(goodsPhrase('mystery', 3)).toBe('3 × mystery');
    expect([percent(-1185), percent(500), percent(-49)]).toEqual(['−12%', '+5%', '−<1%']);
    const now = 10 * 86_400_000;
    expect([ago(now - 30_000, now), ago(now - 12 * 60_000, now), ago(now - 3 * 3_600_000, now)]).toEqual([
      'just now',
      '12 min ago',
      '3 h ago',
    ]);
    expect(ago(now - 3 * 86_400_000, now)).toBe('3 days ago');
    expect(ago(now + 5000, now)).toBe('just now');
  });

  it('flags carried goods before watched goods and never the captain’s own orders', () => {
    const grain = parseMove(order)!;
    const salt = parseMove({ ...order, id: 8, commodity: 'salt' })!;
    const wine = parseMove({ ...order, id: 9, commodity: 'wine' })!;
    expect([reason(grain, mine), reason(salt, mine), reason(wine, mine)]).toEqual(['carried', 'watched', null]);
    expect(reason(grain, { ...mine, watch: ['grain'] })).toBe('carried');
    expect(reason(parseMove({ ...order, own: true })!, mine)).toBeNull();
    expect(reason(grain, null)).toBeNull();
    expect(notices([grain, wine, salt], mine, 7).map((m) => m.id)).toEqual([8]);
    expect(notices([grain, wine, salt], mine, 0).map((m) => m.id)).toEqual([8, 7]);
    expect(newestId([grain, wine, salt])).toBe(9);
    expect(newestId([])).toBe(0);
  });

  it('sums up what moved while the captain was away', () => {
    const move = parseMove(order)!;
    expect(awaySummary(null)).toBe('');
    expect(awaySummary({ ...mine, away: { entries: [], more: false } })).toBe('');
    expect(awaySummary({ ...mine, away: { entries: [move], more: false } })).toBe(
      'While you were away: 1 market move in goods you carry or watch',
    );
    expect(awaySummary({ ...mine, away: { entries: [move, move], more: true } })).toBe(
      'While you were away: 2+ market moves in goods you carry or watch',
    );
  });

  it('calls the documented endpoints and never marks an empty feed as seen', async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const reply = (body: unknown, status = 200) =>
      vi.fn((url: string, init?: RequestInit) => {
        calls.push([url, init]);
        return Promise.resolve(new Response(JSON.stringify(body), { status }));
      }) as unknown as typeof fetch;
    expect((await fetchMoves(true, reply(answer))).moves).toHaveLength(1);
    expect(calls[0]![0]).toBe('/api/v1/markets/moves?away=1');
    expect((await saveWatch(['salt'], reply({ mine }))).watch).toEqual(['salt']);
    expect(calls[1]![1]).toMatchObject({ method: 'PUT', body: '{"goods":["salt"]}' });
    await markSeen(0, reply({}));
    expect(calls).toHaveLength(2);
    await markSeen(7, reply({ seenId: 7 }));
    expect(calls[2]).toEqual(['/api/v1/markets/moves/seen', expect.objectContaining({ body: '{"throughId":7}' })]);
    await expect(
      saveWatch(['x'], reply({ error: { code: 'unknown_goods', message: 'Unknown commodity.' } }, 422)),
    ).rejects.toThrow('Unknown commodity.');
    await expect(fetchMoves(false, reply({ moves: 'none' }))).rejects.toThrow('Market moves unavailable.');
  });
});
