import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inventoryPage, transferLimit } from './inventory';
import { commodities, goodsById, landFish, mass, soloInventory, soloMarket, soloTradeKey } from './markets';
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
    const transfer = { commodity: 'fresh-fish', units: 3, total: 0, epoch: 0, commandId: 'unload' };
    const after = soloMarket(store, port, { ...transfer, side: 'store' });
    expect(after.entrepot).toEqual({ 'fresh-fish': 3 });
    expect(mass(soloInventory(store).hold)).toBe(25);
    expect(transferLimit(after, 'entrepot', fish.item)).toBe(3);
    const next = soloMarket(store, port, { ...transfer, side: 'withdraw', commandId: 'reload' });
    expect(next.hold).toEqual(before.hold);
    expect(next.cost?.hold).toEqual(before.cost?.hold);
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
    expect(icons.sort()).toEqual(commodities.map((c) => c.id).sort());
  });
});
