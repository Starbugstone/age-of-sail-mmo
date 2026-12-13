import { describe, expect, it } from 'vitest';
import commoditiesJson from '@shared/data/economy/commodities.json';
import groundsJson from '@shared/data/economy/fishing-grounds.json';
import tradeJson from '@shared/data/economy/lab-trade.json';
import settlementsJson from '@shared/data/economy/settlements.json';
import { MAX_MINOR, prepareTradeLab, type TradeLabSources } from './data';
import {
  cargoLoadFraction,
  checkDock,
  executeTrade,
  formatMoney,
  freshSave,
  holdMassKg,
  MAX_TRADE_UNITS,
  quoteTrade,
  type TradeLabSave,
  type TradeRequest,
} from './rules';
import { BRIG_KG, data, lcg, moored, torre, velastra } from './testSupport';

const sources = (): TradeLabSources =>
  structuredClone({
    settlements: settlementsJson,
    commodities: commoditiesJson,
    trade: tradeJson,
    grounds: groundsJson,
  }) as TradeLabSources;

const docked = (at: string, save = freshSave(data)): TradeLabSave => ({ ...save, dockedAt: at });
const at = (s: typeof velastra) => moored(s.harbour);
const buy = (commodityId: string, quantity: number): TradeRequest => ({ side: 'buy', commodityId, quantity });
const sell = (commodityId: string, quantity: number): TradeRequest => ({ side: 'sell', commodityId, quantity });

describe('lab trade data', () => {
  it('loads seven commodities, two settlements and a currency in silver', () => {
    expect(data.commodities.map((c) => c.id)).toEqual([
      'grain',
      'olive-oil',
      'wine',
      'salt',
      'timber',
      'fresh-fish',
      'salted-fish',
    ]);
    expect(data.settlements.map((s) => s.name)).toEqual(['Velastra', 'Torre Grigia']);
    expect(formatMoney(data.startingPurseMinor, data.currency)).toBe('300.00 silver');
  });

  it('gives each settlement its trade identity: cheap exports, dear imports', () => {
    for (const s of data.settlements) {
      const other = data.settlements.find((o) => o.id !== s.id)!;
      // Every export bought here sells at a profit in the other port.
      for (const id of s.exports) expect(data.price(other.id, id)!.sell).toBeGreaterThan(data.price(s.id, id)!.buy);
    }
    // Torre Grigia pays best for fresh fish.
    const fish = data.settlements.map((s) => data.price(s.id, 'fresh-fish')!.sell);
    expect(Math.max(...fish)).toBe(data.price('torre-grigia', 'fresh-fish')!.sell);
  });

  it('rejects a price that would allow a same-port profit, unknown ids and bad numbers', () => {
    const bad = (mutate: (s: TradeLabSources & Record<string, never>) => void) => {
      const s = sources() as TradeLabSources & Record<string, never>;
      mutate(s);
      return () => prepareTradeLab(s);
    };
    expect(bad(() => {})).not.toThrow();
    expect(bad((s) => ((s.trade.prices.velastra!.salt as { sell: number }).sell = 240))).toThrow(RangeError);
    expect(bad((s) => ((s.trade.prices.velastra!.salt as { buy: number }).buy = 240.5))).toThrow(RangeError);
    expect(bad((s) => delete (s.trade.prices.velastra as Record<string, unknown>).wine)).toThrow(RangeError);
    expect(bad((s) => ((s.commodities.commodities[0] as { unitMassKg: number }).unitMassKg = 0))).toThrow(RangeError);
    expect(bad((s) => ((s.commodities.commodities[1] as { id: string }).id = 'grain'))).toThrow(RangeError);
    expect(bad((s) => ((s.settlements.settlements[0]!.imports as string[])[0] = 'gold'))).toThrow(RangeError);
    expect(bad((s) => ((s.trade.fishing as { minCastSec: number }).minCastSec = 600))).toThrow(RangeError);
    expect(bad((s) => ((s.grounds.grounds[0]!.catches[0] as { commodityId: string }).commodityId = 'pearls'))).toThrow(
      RangeError,
    );
  });
});

describe('docking', () => {
  const kn = (v: number) => moored(velastra.harbour, v);

  it('docks within the radius below 1 kn, or anchored there at any speed', () => {
    expect(checkDock(data, kn(0.99))).toEqual({ ok: true, settlementId: 'velastra' });
    expect(checkDock(data, kn(1)).ok).toBe(false);
    expect(checkDock(data, moored(velastra.harbour, 3, true))).toEqual({ ok: true, settlementId: 'velastra' });
    const edge = { x: velastra.harbour.x + velastra.dockRadiusM, z: velastra.harbour.z };
    expect(checkDock(data, moored(edge)).ok).toBe(true);
    expect(checkDock(data, moored({ ...edge, x: edge.x + 0.01 })).ok).toBe(false);
  });

  it('names the settlement it refuses and rejects unknown ids', () => {
    expect(checkDock(data, kn(4))).toEqual({ ok: false, reason: 'Slow below 1 kn or anchor to dock at Velastra.' });
    expect(checkDock(data, at(velastra), 'torre-grigia')).toEqual({
      ok: false,
      reason: 'Sail within 120 m of the Torre Grigia anchorage to dock.',
    });
    expect(checkDock(data, at(velastra), 'atlantis').ok).toBe(false);
    expect(checkDock(data, moored({ x: 0, z: -1470 }))).toEqual({ ok: false, reason: 'No harbour in reach.' });
  });
});

describe('trading at fixed prices', () => {
  it('buys and sells in whole minor units and conserves funds and cargo per trade', () => {
    const before = docked('velastra');
    const bought = executeTrade(data, before, buy('olive-oil', 7), at(velastra), BRIG_KG);
    if (!bought.ok) throw new Error(bought.reason);
    expect(bought.receipt).toMatchObject({ unitPriceMinor: 180, totalMinor: 1260, purseAfterMinor: 30000 - 1260 });
    expect(bought.save.purseMinor + bought.receipt.totalMinor).toBe(before.purseMinor);
    expect(bought.save.hold).toEqual({ 'olive-oil': 7 });
    expect(bought.receipt.text).toBe('Bought 7 jars of olive oil for 12.60 silver at Velastra.');
    expect(before).toEqual(docked('velastra')); // the input save is never mutated

    const sold = executeTrade(data, docked('torre-grigia', bought.save), sell('olive-oil', 7), at(torre), BRIG_KG);
    if (!sold.ok) throw new Error(sold.reason);
    expect(sold.save.purseMinor).toBe(30000 - 1260 + 7 * 265);
    expect(sold.save.hold).toEqual({});
    expect(sold.receipt.text).toBe('Sold 7 jars of olive oil and received 18.55 silver at Torre Grigia.');
  });

  it('never profits from a same-port round trip, at any quantity or commodity', () => {
    for (const s of data.settlements)
      for (const c of data.commodities)
        for (const q of [1, 2, 3, 7, 99, 100]) {
          const start = { ...docked(s.id), purseMinor: 1_000_000 };
          const a = executeTrade(data, start, buy(c.id, q), at(s), BRIG_KG);
          if (!a.ok) throw new Error(a.reason);
          const b = executeTrade(data, a.save, sell(c.id, q), at(s), BRIG_KG);
          if (!b.ok) throw new Error(b.reason);
          expect(b.save.purseMinor).toBeLessThan(start.purseMinor);
          expect(b.save.hold).toEqual({});
        }
  });

  it('property: any trade sequence in one port that ends with the starting hold loses money', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rand = lcg(seed);
      for (const s of data.settlements) {
        let save = docked(s.id);
        let traded = false;
        for (let i = 0; i < 40; i++) {
          const c = data.commodities[Math.floor(rand() * data.commodities.length)]!;
          const q = 1 + Math.floor(rand() * 20);
          const r = executeTrade(data, save, rand() < 0.55 ? buy(c.id, q) : sell(c.id, q), at(s), BRIG_KG);
          if (!r.ok) continue;
          traded = true;
          expect(Number.isSafeInteger(r.save.purseMinor) && r.save.purseMinor >= 0).toBe(true);
          expect(holdMassKg(data, r.save.hold)).toBeLessThanOrEqual(BRIG_KG);
          save = r.save;
        }
        for (const [id, n] of Object.entries(save.hold)) {
          const r = executeTrade(data, save, sell(id, n), at(s), BRIG_KG);
          if (!r.ok) throw new Error(r.reason);
          save = r.save;
        }
        expect(save.hold).toEqual({});
        if (traded) expect(save.purseMinor).toBeLessThan(data.startingPurseMinor);
      }
    }
  });

  it('refuses without changing anything: funds, hold space, cargo held, quantity, dock', () => {
    const save = docked('velastra');
    const refused = (req: TradeRequest, s = save, ship = at(velastra), kg = BRIG_KG) => {
      const r = executeTrade(data, s, req, ship, kg);
      expect(r.ok).toBe(false);
      return r.ok ? '' : r.reason;
    };
    expect(refused(buy('timber', 79))).toBe('Not enough silver: 300.20 silver needed.');
    expect(executeTrade(data, save, buy('timber', 78), at(velastra), BRIG_KG).ok).toBe(true);
    expect(refused(sell('wine', 1))).toBe('The hold carries 0 casks of wine.');
    for (const q of [0, -1, 1.5, Number.NaN, MAX_TRADE_UNITS + 1])
      expect(refused(buy('grain', q))).toBe('Trade between 1 and 10000 units.');
    expect(refused(buy('pearls', 1))).toBe('Unknown commodity pearls.');
    expect(refused(buy('grain', 1), freshSave(data))).toBe('Dock at a settlement to trade.');
    // Docked, but the authority's own ship has since sailed off.
    expect(refused(buy('grain', 1), save, moored({ x: 0, z: -1470 }))).toBe(
      'Sail within 120 m of the Velastra anchorage to dock.',
    );
    expect(refused(buy('grain', 1), save, moored(velastra.harbour, 5))).toBe(
      'Slow below 1 kn or anchor to dock at Velastra.',
    );
  });

  it('refuses a sale that would lift the purse past the ceiling', () => {
    const laden = (purseMinor: number) => ({ ...docked('torre-grigia'), purseMinor, hold: { 'olive-oil': 7 } });
    const atCeiling = executeTrade(data, laden(MAX_MINOR - 1855), sell('olive-oil', 7), at(torre), BRIG_KG);
    expect(atCeiling).toMatchObject({ ok: true, save: { purseMinor: MAX_MINOR, hold: {} } });
    const over = laden(MAX_MINOR - 1854);
    expect(executeTrade(data, over, sell('olive-oil', 7), at(torre), BRIG_KG)).toEqual({
      ok: false,
      reason: 'Make room in your purse for the sale.',
    });
    expect(executeTrade(data, over, sell('olive-oil', 6), at(torre), BRIG_KG).ok).toBe(true);
  });

  it('fills the hold exactly to capacity and no further', () => {
    const rich = { ...docked('torre-grigia'), purseMinor: 10_000_000 };
    // 120,000 kg of 50 kg sacks of salt is exactly 2,400 sacks.
    const full = executeTrade(data, rich, buy('salt', 2400), at(torre), BRIG_KG);
    if (!full.ok) throw new Error(full.reason);
    expect(holdMassKg(data, full.save.hold)).toBe(BRIG_KG);
    expect(cargoLoadFraction(data, full.save.hold, BRIG_KG)).toBe(1);
    const over = executeTrade(data, full.save, buy('fresh-fish', 1), at(torre), BRIG_KG);
    expect(over).toEqual({ ok: false, reason: 'The hold has room for 0 baskets.' });
    const lateen = executeTrade(data, rich, buy('wine', 213), at(torre), 17000);
    expect(lateen).toEqual({ ok: false, reason: 'The hold has room for 212 casks.' });
  });

  it('quotes the same integer total the trade then charges', () => {
    for (const s of data.settlements)
      for (const c of data.commodities) {
        const q = quoteTrade(data, s.id, buy(c.id, 13));
        const t = executeTrade(data, docked(s.id), buy(c.id, 13), at(s), BRIG_KG);
        if (!q.ok || !t.ok) continue;
        expect(t.receipt.totalMinor).toBe(q.totalMinor);
        expect(q.totalMinor).toBe(13 * data.price(s.id, c.id)!.buy);
      }
  });

  it('maps cargo mass to the sailing load fraction', () => {
    expect(cargoLoadFraction(data, {}, BRIG_KG)).toBe(0);
    expect(cargoLoadFraction(data, { grain: 1200 }, BRIG_KG)).toBe(0.5);
    expect(cargoLoadFraction(data, { grain: 99999 }, BRIG_KG)).toBe(1);
  });
});
