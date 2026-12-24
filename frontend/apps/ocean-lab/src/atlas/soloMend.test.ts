import { describe, expect, it } from 'vitest';
import { readSoloLog, soloLogKey } from './captainLog/soloLog';
import { emptyLog } from './captainLog/logRules';
import { readSoloCompany, soloCompanyKey } from './company/soloCompany';
import { soloInventory, soloTradeKey } from './markets';
import { mendSaves, soloStoryKey } from './soloMend';
import { memoryStore } from './soloStore';
import { readTrade } from './soloTrade';

const mend = (key: string, text: string) => {
  const store = memoryStore();
  store.setItem(key, text);
  return { store, told: mendSaves(store), copy: store.getItem(key + '.damaged-1') };
};

describe('a damaged save', () => {
  it.each([
    [{ hold: { wine: 3 }, markets: {} }, 'silver', { purse: 0, hold: { wine: 3 } }],
    [{ purse: 5000, hold: ['wine'], markets: {} }, 'cargo aboard', { purse: 5000, hold: {} }],
    [{ purse: 5000, hold: { wine: 3, silk: -1 }, markets: {} }, 'cargo aboard', { purse: 5000, hold: { wine: 3 } }],
    [{ purse: 5000, hold: { wine: 3 } }, 'town stocks', { purse: 5000, hold: { wine: 3 } }],
  ])('keeps what can be read of %j, and a copy', (bad, name, kept) => {
    const text = JSON.stringify(bad);
    const { store, told, copy } = mend(soloTradeKey, text);
    expect(told).toContain(name);
    expect(copy).toBe(text);
    expect(soloInventory(store)).toMatchObject(kept);
    expect(mendSaves(store), 'once').toBe('');
  });

  it('keeps every part beside the damaged one', () => {
    const whole = {
      purse: 5000,
      entrepot: { silk: 2 },
      markets: { 'gn-1/grain': { units: 3, tick: 9 } },
      cost: { hold: { wine: 60 }, entrepot: { silk: null } },
      shipyard: [{ item: 'sweeps', commandId: 'fitted-before-01', port: 'gn-1', total: 5500 }],
      standing: { sequence: 1 },
      extra: 'keep',
    };
    const { store } = mend(soloTradeKey, JSON.stringify({ ...whole, hold: [] }));
    expect(readTrade(store)).toEqual({ ...whole, hold: {} });
  });

  it('begins a new voyage only when nothing can be read, and never drops an earlier copy', () => {
    const { store, told, copy } = mend(soloTradeKey, '{"purse":70');
    expect(told).toContain('everything');
    expect(copy).toBe('{"purse":70');
    expect(soloInventory(store)).toEqual(soloInventory(memoryStore()));
    store.setItem(soloTradeKey, '[]');
    mendSaves(store);
    expect([1, 2].map((n) => store.getItem(soloTradeKey + '.damaged-' + n))).toEqual(['{"purse":70', '[]']);
  });

  it('sets an unreadable log, crew or story aside before it begins again', () => {
    for (const key of [soloLogKey, soloCompanyKey, soloStoryKey]) {
      const { store, told, copy } = mend(key, '{"entries":');
      expect(copy).toBe('{"entries":');
      expect(told).toMatch(/log|officers|stories/);
      expect(readSoloLog(store)).toEqual(emptyLog());
      expect(readSoloCompany(store).crew).toEqual([]);
    }
  });

  it('is left alone when there is no room for a copy', () => {
    const items = { [soloTradeKey]: '{"markets":{}}' };
    const full = {
      getItem: (key: string) => (items as Record<string, string>)[key] ?? null,
      setItem: () => {
        throw new DOMException('Full', 'QuotaExceededError');
      },
    };
    expect(mendSaves(full)).toContain('no room');
  });
});

it('writes nothing for a sound voyage, a new one or one from an older release', () => {
  for (const items of [
    {},
    { [soloTradeKey]: '{"purse":1,"hold":{"wine":0},"markets":{},"cost":{"hold":{"wine":null}}}' },
    { [soloCompanyKey]: '{"rev":3,"crew":["cook"],"xp":{"cook":1}}', [soloStoryKey]: '{"seed":4}' },
    { [soloLogKey]: '{"counters":{},"entries":[],"hailed":[]}' },
  ]) {
    const kept = Object.entries(items);
    const store = {
      getItem: (key: string) => (items as Record<string, string>)[key] ?? null,
      setItem: () => expect.unreachable(),
    };
    expect(mendSaves(store), JSON.stringify(kept)).toBe('');
  }
});
