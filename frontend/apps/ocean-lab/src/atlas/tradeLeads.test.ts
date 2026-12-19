import { describe, expect, it, vi } from 'vitest';
import { towns } from './directory';
import { bestBuyers, candidatesFor, ladderProceeds } from './leads';
import { HarbourBusy, OrderRefused, requestLeads } from './marketRequest';
import { goodsById, lotLimits, profile, quote, soloListing, soloMarket, soloStocks, soloTradeKey } from './markets';
import { guestMarkets, guestOffers } from './guestMarkets';
import { memoryStore } from './soloStore';
import { parseLeads, soloLeadBook, useTradeLeads, type LeadBook } from './tradeLeads';

// The docs/api.md "Trade leads" example, as the server answers it.
const answer = {
  leads: {
    port: 'gn-3164603',
    tick: 998142,
    surveyedAtMs: 1797161400000,
    serverTimeMs: 1797162210000,
    limits: { rangeKm: 1500, evaluate: 40, nearby: 10, keep: 3 },
    buy: {
      glass: [
        {
          port: 'gn-2995469',
          km: 655,
          sell: 1287,
          roomBand: 'plenty',
          units: 44,
          cost: 29763,
          proceeds: 57581,
          profit: 27818,
          cap: 44,
          ladder: [
            [1, 1286],
            [2, 2571],
            [5, 6420],
            [10, 12820],
            [20, 25570],
            [44, 57581],
          ],
        },
      ],
    },
    held: {
      'olive-oil': [
        {
          port: 'gn-3190261',
          km: 419,
          sell: 300,
          roomBand: 'plenty',
          units: 60,
          cost: null,
          proceeds: 17799,
          profit: null,
          cap: 60,
          ladder: [
            [1, 300],
            [60, 17799],
          ],
        },
      ],
    },
  },
};

describe('online leads', () => {
  it('reads the server’s answer, with the survey’s age', () => {
    const book = parseLeads(answer, 5)!;
    expect(book.readAtMs).toBe(5);
    expect(book.rangeKm).toBe(1500);
    expect(book.surveyAgeMs).toBe(810000);
    expect(book.buy.glass![0]).toMatchObject({ port: 'gn-2995469', units: 44, profit: 27818 });
    expect(ladderProceeds(book.buy.glass![0]!.ladder, 44)).toBe(57581);
    expect(book.held['olive-oil']![0]).toMatchObject({ cost: null, profit: null, proceeds: 17799 });
  });
  it('preserves observation attribution (sourceRef) on parsed buyers', () => {
    const tagged = structuredClone(answer) as unknown as {
      leads: { buy: { glass: Record<string, unknown>[] } };
    };
    Object.assign(tagged.leads.buy.glass[0]!, {
      observedAt: 1797161400000,
      serverTimeMs: 1797162210000,
      source: 'hail',
      sourceRef: 'San Marco',
    });
    const book = parseLeads(tagged, 5)!;
    expect(book.buy.glass![0]).toMatchObject({
      observedAt: 1797161400000,
      serverTimeMs: 1797162210000,
      source: 'hail',
      sourceRef: 'San Marco',
    });
  });
  it('drops malformed buyers and unknown goods, and refuses what is not a lead book', () => {
    const bad = structuredClone(answer) as unknown as { leads: Record<string, Record<string, unknown[]>> };
    bad.leads.buy!.glass!.push({ port: 'x', km: 'far' });
    bad.leads.buy!['unobtainium'] = [];
    const book = parseLeads(bad)!;
    expect(book.buy.glass).toHaveLength(1);
    expect(book.buy).not.toHaveProperty('unobtainium');
    expect(parseLeads({ board: {} })).toBeNull();
    expect(parseLeads({ leads: { buy: [] } })).toBeNull();
    expect(parseLeads(null)).toBeNull();
  });
  it('requests GET /api/v1/markets/{port}/leads and fails on a refusal', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(answer), { status: 200 }));
    const book = await requestLeads('gn-3164603', fetchImpl);
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/markets/gn-3164603/leads');
    expect(init.method).toBe('GET');
    expect(book.buy.glass![0]!.units).toBe(44);
    const missing = vi.fn(
      async () => new Response('{"error":{"code":"not_found","message":"No route."}}', { status: 404 }),
    );
    await expect(requestLeads('gn-3164603', missing as unknown as typeof fetch)).rejects.toThrow('No route.');
    const odd = vi.fn(async () => new Response('{"hello":1}', { status: 200 }));
    await expect(requestLeads('gn-3164603', odd as unknown as typeof fetch)).rejects.toThrow(
      'Trade leads unavailable.',
    );
  });
  it('treats a busy harbour (429) as worth retrying, not as a refusal', async () => {
    // A market order keeps its command id after a 429: an earlier attempt may have filled.
    const busy = vi.fn(
      async () => new Response('{"error":{"code":"busy","message":"Please wait before refreshing."}}', { status: 429 }),
    );
    const sent = requestLeads('gn-3164603', busy);
    await expect(sent).rejects.toBeInstanceOf(HarbourBusy);
    await expect(sent).rejects.not.toBeInstanceOf(OrderRefused);
  });
});

describe('useTradeLeads', () => {
  const venice = towns.find((t) => t.name === 'Venice')!;
  const board = { hold: {}, purse: 30000, stock: {} };
  it('loads the online book after a board read and keeps the ledger usable when it fails', async () => {
    const book = parseLeads(answer)!;
    const request = vi.fn<(port: string) => Promise<LeadBook>>().mockResolvedValueOnce(book);
    const leads = useTradeLeads({ online: true, store: memoryStore(), town: venice, request });
    expect(leads.status.value).toBe('idle');
    const read = leads.refresh(board);
    expect(leads.status.value).toBe('loading');
    await read;
    expect(request).toHaveBeenCalledWith(venice.id);
    expect(leads.status.value).toBe('ready');
    expect(leads.book.value).toBe(book);
    request.mockRejectedValueOnce(Error('404'));
    await leads.refresh(board);
    expect(leads.status.value).toBe('unavailable');
    expect(leads.book.value).toBeNull();
  });
  it('keeps only the newest answer', async () => {
    const older = parseLeads(answer, 1)!,
      newer = parseLeads(answer, 2)!;
    let release: (b: LeadBook) => void = () => {};
    const request = vi
      .fn<(port: string) => Promise<LeadBook>>()
      .mockReturnValueOnce(new Promise((r) => (release = r)))
      .mockResolvedValueOnce(newer);
    const leads = useTradeLeads({ online: true, store: memoryStore(), town: venice, request });
    const first = leads.refresh(board);
    await leads.refresh(board);
    release(older);
    await first;
    expect(leads.book.value).toBe(newer);
  });
});

describe('solo leads', () => {
  const now = Date.UTC(2026, 11, 15, 9, 5);
  const byName = (name: string) => towns.find((t) => t.name === name)!;
  it('ranks the same buyers as the shared algorithm over the save', async () => {
    const store = memoryStore();
    const venice = byName('Venice');
    const board = soloMarket(store, venice, undefined, now);
    const book = await soloLeadBook(store, venice, board, now);
    expect(Object.keys(book.buy).sort()).toEqual(Object.keys(board.lines!).sort());
    expect(book.surveyAgeMs).toBeNull();
    const id = 'glass';
    const saved = soloStocks(store);
    const line = board.lines![id]!;
    const expected = bestBuyers(
      { kind: 'buy', listing: { line, stock: board.stock[id]! }, cap: lotLimits(board, line, goodsById.get(id)!).buy },
      candidatesFor(
        venice,
        towns,
        (t) => profile(t).goods.includes(id),
        (t) => soloListing(t, id, saved[t.id + '/' + id], now),
      ),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(book.buy[id]).toEqual(expected);
  });
  it('prices a stack aboard against its recorded cost, or by proceeds when unrecorded', async () => {
    const store = memoryStore();
    store.setItem(
      soloTradeKey,
      JSON.stringify({
        purse: 30000,
        hold: { salt: 40, 'fresh-fish': 6, 'shrieking-eels': 6 },
        cost: { hold: { salt: 4000, 'shrieking-eels': 0 }, entrepot: {} },
        markets: {},
      }),
    );
    const sete = byName('Sète');
    const board = soloMarket(store, sete, undefined, now);
    const book = await soloLeadBook(store, sete, board, now);
    for (const b of book.held['fresh-fish'] ?? []) {
      expect(b.cost).toBeNull();
      expect(b.profit).toBeNull();
    }
    for (const b of book.held.salt ?? []) expect(b.profit).toBe(b.proceeds - b.cost!);
    expect(book.buy['shrieking-eels']).toBeUndefined();
    expect(book.held['shrieking-eels']?.length).toBeGreaterThan(0);
    for (const b of book.held['shrieking-eels']!) {
      const { line, stock } = soloListing(
        towns.find((t) => t.id === b.port)!,
        'fresh-fish',
        undefined,
        now,
      );
      expect(b.profit).toBe(quote(line, stock, 'sell', b.units)! + 150 * b.units);
    }
    // Same quay, tick and save: the memo answers without recomputing.
    expect(await soloLeadBook(store, sete, board, now + 1000)).toBe(book);
  });
  it('recomputes after a trade changes the save', async () => {
    const store = memoryStore();
    const venice = byName('Venice');
    const before = await soloLeadBook(store, venice, soloMarket(store, venice, undefined, now), now);
    const line = soloMarket(store, venice, undefined, now).lines!.grain!;
    const total = quote(line, soloMarket(store, venice, undefined, now).stock.grain!, 'buy', 5)!;
    const after = soloMarket(
      store,
      venice,
      { commandId: 'a', commodity: 'grain', side: 'buy', units: 5, epoch: 0, maxTotal: total },
      now,
    );
    const book = await soloLeadBook(store, venice, after, now);
    expect(book).not.toBe(before);
    expect(Object.keys(book.held)).toEqual(['grain']);
  });
  it('computes buy leads on remote observed ports for shared guests and preserves sourceRef', async () => {
    const store = memoryStore();
    const venice = byName('Venice');
    const trieste = byName('Trieste');
    const data = {
      serverTimeMs: now,
      entries: {
        [venice.id]: { observedAt: now - 60000, source: 'docked' as const, sourceRef: null, goods: {} },
        [trieste.id]: { observedAt: now - 120000, source: 'hail' as const, sourceRef: 'La Speranza', goods: {} },
      },
    };
    const markets = guestMarkets(data, store);
    expect(guestOffers(markets, 'grain')).toContainEqual(
      expect.objectContaining({ port: trieste.id, source: 'hail', sourceRef: 'La Speranza' }),
    );
    const remoteBoard = {
      hold: {},
      purse: 30000,
      stock: {},
      lines: undefined,
      quotes: data.entries[venice.id]!.goods,
      guestMarkets: markets,
      observedAt: data.entries[venice.id]!.observedAt,
      source: data.entries[venice.id]!.source,
      serverTimeMs: now,
    };
    const book = await soloLeadBook(store, venice, remoteBoard, now);
    const buyers = Object.values(book.buy).flat();
    expect(buyers.length).toBeGreaterThan(0);
    for (const buyer of buyers) {
      expect(buyer.port).toBe(trieste.id);
      expect(buyer.source).toBe('hail');
      expect(buyer.sourceRef).toBe('La Speranza');
    }
  });
});
