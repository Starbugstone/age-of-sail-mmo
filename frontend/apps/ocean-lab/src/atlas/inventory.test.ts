import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inventoryPage, transferLimit } from './inventory';
import {
  cargoGoods,
  boardLine,
  posted,
  lotLimits,
  costAfter,
  costRecorded,
  goodsById,
  landFish,
  mass,
  nthUnit,
  paidEach,
  priceHolds,
  quote,
  soloInventory,
  soloMarket,
  soloTradeKey,
} from './markets';
import { memoryStore } from './soloStore';
import { findTowns } from './directory';

describe('Mediterranean inventory', () => {
  it('lands and transfers crates of fresh fish with known weight and cost', () => {
    const store = memoryStore();
    expect(soloInventory(store).hold).toEqual({});
    expect(store.getItem(soloTradeKey)).toBeNull();
    expect(landFish(store, 4)).toBe(100);
    const before = soloInventory(store);
    expect(before.hold).toEqual({ 'fresh-fish': 4 });
    expect(before.cost?.hold['fresh-fish']).toBe(0);
    const fish = inventoryPage(before.hold, 0).stacks[0]!;
    expect(fish).toMatchObject({ count: 4, item: { unit: 'crate', unitPlural: 'crates', unitMassKg: 25 } });
    const port = findTowns('Venice')[0]!;
    const transfer = { commodity: 'fresh-fish', units: 3, epoch: 0, commandId: 'unload' };
    const after = soloMarket(store, port, { ...transfer, side: 'store' });
    expect(after.entrepot).toEqual({ 'fresh-fish': 3 });
    expect(mass(soloInventory(store).hold)).toBe(25);
    expect(transferLimit(after, 'entrepot', fish.item)).toBe(3);
    const next = soloMarket(store, port, { ...transfer, side: 'withdraw', commandId: 'reload' });
    expect(next.hold).toEqual(before.hold);
    expect(next.cost?.hold).toEqual(before.cost?.hold);
  });
  it('keeps harder catches separate and adds their bonuses to the same live fish quote', () => {
    const store = memoryStore();
    const port = findTowns('Venice')[0]!;
    const now = Date.UTC(2026, 11, 13, 20);
    const fish = [
      ['reef', 'fresh-fish', 0],
      ['bank', 'sea-bream', 25],
      ['shoal', 'bluefin-tuna', 50],
      ['trolling-lane', 'swordfish', 100],
      ['lamp', 'shrieking-eels', 150],
    ] as const;
    for (const [kind] of fish) landFish(store, 4, kind);
    const manifest = soloInventory(store);
    expect(mass(manifest.hold)).toBe(500);
    expect(inventoryPage(manifest.hold, 0).stacks.map((s) => s.item.id)).toEqual(fish.map(([, id]) => id));
    const initial = soloMarket(store, port, undefined, now);
    const start = initial.stock['fresh-fish']!;
    let previous = 0;
    for (const [, id, bonus] of fish) {
      const line = boardLine(initial, id)!;
      const price = quote(line, start, 'sell', 3)!;
      expect(price).toBeGreaterThan(previous);
      previous = price;
      expect(posted(initial, id)!.sell).toBe(posted(initial, 'fresh-fish')!.sell + bonus);
      expect(manifest.cost!.hold[id]).toBe(0);
      const order = { commodity: id, units: 3, epoch: 0, commandId: 'fish-sale' };
      if (bonus) {
        expect(lotLimits(initial, line, goodsById.get(id)!)).toMatchObject({ buy: 0, sell: 4 });
        expect(priceHolds(line, start, 'buy', 1)).toBe(0);
        expect(nthUnit(line, start, 'buy', 1)).toBeNull();
        expect(() => soloMarket(store, port, { ...order, side: 'buy', maxTotal: 9999 }, now)).toThrow(/does not trade/);
      }
      const before = soloMarket(store, port, undefined, now);
      const stock = before.stock['fresh-fish']!;
      const total = quote(before.lines!['fresh-fish']!, stock, 'sell', 3)! + 3 * bonus;
      const sell = { ...order, side: 'sell' as const, minTotal: total };
      expect(() => soloMarket(store, port, { ...sell, minTotal: total + 1 }, now)).toThrow(/limit/);
      const after = soloMarket(store, port, sell, now);
      expect(after.purse).toBe(before.purse + total);
      expect(after.hold[id]).toBe(1);
      expect(after.stock['fresh-fish']).toBe(stock + 3);
    }
    expect(soloMarket(store, port, undefined, now).stock['fresh-fish']).toBe(start + 15);
  });
  it('shows an unrecorded paid price as zero without writing it back', () => {
    const store = memoryStore();
    // A save from before costs were kept: fish aboard, no cost record at all.
    store.setItem(soloTradeKey, JSON.stringify({ hold: { 'fresh-fish': 6 }, purse: 5000, markets: {} }));
    const legacy = soloInventory(store).cost?.hold['fresh-fish'];
    expect(legacy).toBeUndefined();
    expect(costRecorded(legacy)).toBe(false);
    expect(paidEach(legacy, 6)).toBe(0);
    expect(paidEach(null, 6)).toBe(0);
    // Reading the board writes nothing back.
    soloMarket(store, findTowns('Venice')[0]!);
    expect((JSON.parse(store.getItem(soloTradeKey)!) as { cost?: unknown }).cost).toBeUndefined();
    // A later catch counts the unrecorded fish as paid 0 and records the merged stack at 0.
    landFish(store, 2);
    const after = soloInventory(store);
    expect(after.hold['fresh-fish']).toBe(8);
    expect(after.cost?.hold['fresh-fish']).toBe(0);
    expect(paidEach(after.cost?.hold['fresh-fish'], 8)).toBe(0);
    // A recorded zero, an empty stack and a real price keep their meaning.
    expect(costRecorded(0)).toBe(true);
    expect(paidEach(0, 4)).toBe(0);
    expect(paidEach(null, 0)).toBeNull();
    expect(paidEach(undefined, 0)).toBeNull();
    expect(paidEach(930, 5)).toBe(186);
    // A catch on top of bought cargo lowers the recorded average instead of hiding it.
    expect(paidEach(930, 10)).toBe(93);
  });
  it('averages a purchase into a stack with no recorded cost as if those units cost 0', () => {
    const store = memoryStore();
    const venice = findTowns('Venice')[0]!;
    // 6 crates of fish from before costs were kept, in the hold and in the entrepôt.
    const legacy = { hold: { 'fresh-fish': 6 }, entrepot: { 'fresh-fish': 4 }, purse: 50000, markets: {} };
    store.setItem(soloTradeKey, JSON.stringify(legacy));
    const board = soloMarket(store, venice);
    expect(board.cost).toEqual({ hold: { 'fresh-fish': null }, entrepot: { 'fresh-fish': null } });
    const line = board.lines!['fresh-fish']!;
    const stock = board.stock['fresh-fish']!;
    const total = quote(line, stock, 'buy', 2)!;
    const order = {
      commodity: 'fresh-fish',
      epoch: 0,
      units: 2,
      maxTotal: total,
      side: 'buy' as const,
      commandId: 'buy-2',
    };
    const bought = soloMarket(store, venice, order);
    expect(bought.hold['fresh-fish']).toBe(8);
    expect(bought.cost?.hold['fresh-fish']).toBe(total);
    expect(paidEach(bought.cost?.hold['fresh-fish'], 8)).toBe(Math.round(total / 8));
    // The worked example: 6 unrecorded crates plus 2 bought for 400 each are 8 at 100 each.
    expect(paidEach(costAfter(null, 6, 2, 800), 8)).toBe(100);
    // Storing priced fish on unrecorded stored fish averages there too; the hold keeps its share.
    const move = { commodity: 'fresh-fish', epoch: 0, units: 4, commandId: 'store-4' };
    const stored = soloMarket(store, venice, { ...move, side: 'store' });
    const share = Math.floor((total * 4) / 8);
    expect(stored.cost).toEqual({ hold: { 'fresh-fish': total - share }, entrepot: { 'fresh-fish': share } });
    // Selling leaves a true average on what remains.
    const sale = quote(stored.lines!['fresh-fish']!, stored.stock['fresh-fish']!, 'sell', 1)!;
    const sold = soloMarket(store, venice, { ...move, units: 1, minTotal: sale, side: 'sell', commandId: 'sell-1' });
    expect(sold.cost?.hold['fresh-fish']).toBe(total - share - Math.floor((total - share) / 4));
  });
  it('keeps unrecorded cargo unrecorded until units are added to a held stack', () => {
    const store = memoryStore();
    const venice = findTowns('Venice')[0]!;
    const legacy = { hold: { glass: 5 }, entrepot: { glass: 3 }, purse: 50000, markets: {} };
    store.setItem(soloTradeKey, JSON.stringify(legacy));
    const move = { commodity: 'glass', epoch: 0, units: 2, commandId: 'store-2' };
    // Out of an unrecorded hold, into an unrecorded entrepôt: the hold stays unrecorded, the entrepôt merges at 0.
    const stored = soloMarket(store, venice, { ...move, side: 'store' });
    expect(stored.cost).toEqual({ hold: { glass: null }, entrepot: { glass: 0 } });
    // Emptying a store drops its cost; an emptied hold takes the entrepôt's recorded zero back.
    const all = soloMarket(store, venice, { ...move, units: 3, side: 'store', commandId: 'store-3' });
    expect(all.cost).toEqual({ hold: {}, entrepot: { glass: 0 } });
    const back = soloMarket(store, venice, { ...move, units: 8, side: 'withdraw', commandId: 'withdraw-8' });
    expect(back.cost).toEqual({ hold: { glass: 0 }, entrepot: {} });
    // Into an empty store, unrecorded units stay unrecorded.
    store.setItem(soloTradeKey, JSON.stringify({ hold: {}, entrepot: { silk: 3 }, purse: 50000, markets: {} }));
    const silk = soloMarket(store, venice, {
      ...move,
      commodity: 'silk',
      side: 'withdraw',
      commandId: 'withdraw-silk',
    });
    expect(silk.cost).toEqual({ hold: { silk: null }, entrepot: { silk: null } });
    expect((JSON.parse(store.getItem(soloTradeKey)!) as { cost?: unknown }).cost).toEqual({
      hold: { silk: null },
      entrepot: { silk: null },
    });
    // A known cost survives unrecorded units joining it.
    expect(costAfter(930, 5, 2, null)).toBe(930);
    expect(costAfter(null, 0, 2, null)).toBeNull();
    expect(costAfter(null, 4, 0, 0)).toBeNull();
  });
  it('packs partial stacks, pages large holdings, and bounds a transfer by weight and order size', () => {
    const first = inventoryPage({ glass: 34, grain: 67, saffron: 60000 }, 0);
    expect(first.stacks.slice(0, 4).map((s) => [s.item.id, s.index, s.count])).toEqual([
      ['grain', 0, 64],
      ['grain', 1, 3],
      ['glass', 0, 32],
      ['glass', 1, 2],
    ]);
    expect(first.stacks).toHaveLength(18);
    expect(first.total).toBe(942);
    const last = inventoryPage({ grain: 64 * 18 + 1 }, 1000);
    expect(last.page).toBe(1);
    expect(last.stacks).toMatchObject([{ count: 1, index: 18 }]);
    const spice = goodsById.get('saffron')!;
    expect(transferLimit({ hold: { saffron: 59999 }, entrepot: { saffron: 12 } }, 'entrepot', spice)).toBe(1);
    expect(transferLimit({ hold: { saffron: 60000 } }, 'hold', spice)).toBe(10000);
    expect(inventoryPage({ grain: -4, wine: Infinity, figs: 1.5 }, 0).total).toBe(0);
  });
  it('has a named square icon for every traded good', () => {
    const sprite = readFileSync(new URL('../../public/assets/cargo.svg', import.meta.url), 'utf8');
    const icons = Array.from(sprite.matchAll(/<symbol id="([^"]+)"/g), (m) => m[1]);
    expect(icons.sort()).toEqual(cargoGoods.map((c) => c.id).sort());
  });
});
