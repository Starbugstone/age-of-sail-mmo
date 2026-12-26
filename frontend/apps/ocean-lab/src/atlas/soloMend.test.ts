import { describe, expect, it } from 'vitest';
import { readSoloLog, soloLogKey } from './captainLog/soloLog';
import { readSoloCalling } from './calling/soloCalling';
import { emptyRecord } from './calling/callingRules';
import { emptyLog } from './captainLog/logRules';
import { readSoloCompany, soloCompanyKey } from './company/soloCompany';
import { soloCallingKey } from './company/traits';
import { soloInventory, soloTradeKey } from './markets';
import { mendSaves } from './soloMend';
import { memoryStore } from './soloStore';
import { readTrade } from './soloTrade';
import { savedRefits } from './shipyard';
import { readSoloStory } from './story/soloStory';
import { soloStoryKey } from './story/storySave';
import { deeds } from './story/outlook';
import { met } from './story/storyRules';

const mend = (key: string, text: string) => {
  const store = memoryStore();
  store.setItem(key, text);
  return { store, told: mendSaves(store).told, copy: store.getItem(key + '.damaged-1') };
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
    expect(mendSaves(store).told, 'once').toBe('');
  });

  it('keeps every part beside the damaged one', () => {
    const whole = {
      purse: 5000,
      entrepot: { silk: 2 },
      markets: { 'gn-1/grain': { units: 3, tick: 9 } },
      cost: { hold: { wine: 60 }, entrepot: { silk: null } },
      shipyard: [{ item: 'sweeps', commandId: 'fitted-before-01', port: 'gn-1', total: 5500 }],
      standing: { sequence: 1, reputation: 5, appliedAtMs: 0, paid: 0, recent: [] },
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

  it.each(['{"entries":', 'null'])('sets a record that holds only %s aside before it begins again', (text) => {
    for (const key of [soloTradeKey, soloLogKey, soloCompanyKey, soloStoryKey, soloCallingKey]) {
      const { store, told, copy } = mend(key, text);
      expect(copy).toBe(text);
      expect(told).toMatch(/everything|log|officers|stories|callings/);
      expect(mendSaves(store).told, 'once').toBe('');
      expect(soloInventory(store)).toEqual(soloInventory(memoryStore()));
      expect(readSoloLog(store)).toEqual(emptyLog());
      expect(readSoloCompany(store).crew).toEqual([]);
      expect(readSoloCalling(store).record).toEqual(emptyRecord);
    }
  });

  const trade = { purse: 5000, hold: { wine: 3 }, markets: {} };
  const gun = (item: string) => ({ item, commandId: 'fitted', port: 'gn-1', total: 1 });
  const prize = { rewardSilver: 120, rewardPerExtraSilver: 0, maxParticipants: 1 };
  const window = { name: 'Ring', x: 0, z: 0, startsMs: 1.5, endsMs: 9, radiusM: 720, ...prize };
  const hunt = { kraken: 0, window, limitSec: 720, reserve: 0, battle: { guns: {} } };
  it.each([
    ['the hunt', { kraken: { rests: { 1: 7.5 }, hunt: {} } }, { kraken: { rests: { 1: 7.5 } } }],
    ['the hunt', { kraken: { hunt: { ...hunt, window: 3 } } }, { kraken: {} }],
    ['when the Kraken returns', { kraken: { rests: { 0: 'x' }, hunt } }, { kraken: { rests: {}, hunt } }],
    [
      'standing',
      { standing: { sequence: 4, reputation: -30, appliedAtMs: 'x', paid: 1, recent: [] } },
      { standing: { sequence: 4, reputation: -30, appliedAtMs: 0, paid: 1, recent: [] } },
    ],
    ['cargo aboard', { hold: { wine: 3, ambrosia: 2 } }, { hold: { wine: 3 } }],
    [
      'news',
      { crisis: { cycle: 'x', units: 3, thanked: [9, 'gn-1'] } },
      { crisis: { cycle: 0, units: 0, thanked: [9, 'gn-1'] } },
    ],
  ])('finds what the rules cannot read in %s: %j', (name, bad, kept) => {
    const { store, told } = mend(soloTradeKey, JSON.stringify({ ...trade, ...bad }));
    expect(told).toContain(name);
    expect(readTrade(store)).toMatchObject({ purse: 5000, hold: { wine: 3 }, ...kept });
    if (
      'hunt' in ((bad as { kraken?: object }).kraken ?? {}) &&
      !('hunt' in ((kept as { kraken: object }).kraken ?? {}))
    )
      expect(readTrade(store)).not.toHaveProperty('kraken.hunt');
  });

  it.each([
    [
      [{ item: 'gun-6-1' }, gun('gun-4-2'), gun('sweeps'), gun('gun-6-3')],
      ['gun-4-1', 'sweeps', 'gun-6-2'],
    ],
    [
      [gun('gun-4-1'), 7, gun('gun-6-3')],
      ['gun-4-1', 'gun-6-2'],
    ],
    [
      [gun('gun-4-1'), gun('gun-6-2'), { item: 'canvas' }],
      ['gun-4-1', 'gun-6-2'],
    ],
  ])('loses only the damaged refit of %j', (shipyard, kept) => {
    const { store, told } = mend(soloTradeKey, JSON.stringify({ ...trade, shipyard }));
    expect(savedRefits(store)).toEqual(kept);
    expect(told).toContain('refits');
    expect(mendSaves(store).told).toBe('');
  });

  it('keeps the other officers, their wages and what they learnt', () => {
    const book = {
      rev: 3,
      crew: ['cook', 'missing', 'gunner'],
      met: ['cook', 7],
      xp: { cook: 4, gunner: -1, missing: 9 },
      forks: { cook: 1, gunner: 6 },
      owed: 700,
      unpaid: true,
      port: 'gn-1',
      finds: 2,
      paid: 5,
    };
    const { store } = mend(soloCompanyKey, JSON.stringify(book));
    const kept = { crew: ['cook', 'gunner'], met: ['cook'], xp: { cook: 4 }, forks: { cook: 1 } };
    expect(readSoloCompany(store)).toEqual({ ...book, ...kept, traits: [] });
    const debt = mend(soloCompanyKey, JSON.stringify({ ...book, crew: ['cook'], owed: -700 }));
    expect(debt.told).toContain('the wages you owe');
    expect(readSoloCompany(debt.store)).toMatchObject({ crew: ['cook'], owed: 0, unpaid: false });
  });

  it('keeps the other pages of the log', () => {
    const good = { kind: 'port', id: 'gn-1', at: 1, near: null };
    const goal = { kind: 'goal', id: 'first-sail', at: 2, near: 'gn-1' };
    const log = {
      counters: { hails: 3, nights: 'x' },
      entries: [good, null, { kind: 'port' }, goal],
      hailed: [{ ship: -4, at: 5 }, 9],
    };
    const { store } = mend(soloLogKey, JSON.stringify(log));
    const { counters, entries, hailed } = readSoloLog(store);
    expect({ counters, hailed }).toEqual({ counters: { hails: 3 }, hailed: [{ ship: -4, at: 5 }] });
    expect([...entries.values()]).toEqual([good, goal]);
  });

  it('keeps finished stories finished', () => {
    const told = ['town-crisis', 'helped', 0, 5, 'gn-1'];
    const thread = { id: 'lamps-court', port: 'gn-1', place: null, from: 0, until: null, missed: null };
    const state = {
      count: 'x',
      open: { id: 'a' },
      threads: [thread, { ...thread, place: 'nowhere' }],
      done: [told, ['lamps-court', 3, 0, 5, 'gn-1'], 'x'],
      finds: { 'gn-1': 4, 'gn-2': null },
      seaAt: 7,
    };
    const { store } = mend(soloStoryKey, JSON.stringify({ seed: 5, dress: 9, state }));
    const story = readSoloStory(store);
    expect(story).toMatchObject({ seed: 5, dress: '' });
    expect(story.state).toMatchObject({ count: 0, open: null, threads: [thread], finds: { 'gn-1': 4 }, seaAt: 7 });
    expect(story.state.done).toHaveLength(2);
    expect(['town-crisis', 'lamps-court'].every((id) => met(story.state, id))).toBe(true);
    expect(deeds(story.state).map((d) => d.row[0])).toEqual(['town-crisis']);
  });

  it('is left alone when there is no room for a copy', () => {
    const items = { [soloTradeKey]: '{"markets":{}}' };
    const full = {
      getItem: (key: string) => (items as Record<string, string>)[key] ?? null,
      setItem: () => {
        throw new DOMException('Full', 'QuotaExceededError');
      },
    };
    expect(mendSaves(full).told).toContain('no room');
  });
});

it('writes nothing for a sound voyage, a new one or one from an older release', () => {
  for (const items of [
    {},
    { [soloTradeKey]: '{"purse":1,"hold":{"wine":0},"markets":{},"cost":{"hold":{"wine":null}}}' },
    { [soloCompanyKey]: '{"rev":3,"crew":["cook"],"xp":{"cook":1}}', [soloStoryKey]: '{"seed":4}' },
    { [soloLogKey]: '{"counters":{},"entries":[],"hailed":[]}' },
    { [soloCallingKey]: '{"record":{"rev":1,"xp":{"trader":2},"traits":["penfriends"]},"task":{"rev":3,"now":null}}' },
  ]) {
    const kept = Object.entries(items);
    const store = {
      getItem: (key: string) => (items as Record<string, string>)[key] ?? null,
      setItem: () => expect.unreachable(),
    };
    expect(mendSaves(store).told, JSON.stringify(kept)).toBe('');
  }
});
