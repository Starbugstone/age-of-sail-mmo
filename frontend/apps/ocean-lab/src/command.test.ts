import { describe, expect, it } from 'vitest';
import {
  LabTradeAuthority,
  loadLabTradeData,
  type LabCommand,
  type LabResult,
  type LabShipProbe,
  type TradeReceipt,
  type TradeRequest,
} from '@aos/trade-lab';
import { settle, useCommand } from './command';

const data = loadLabTradeData();
const velastra = data.settlement('velastra')!;
const probe: LabShipProbe = {
  reading: () => ({ pos: { ...velastra.harbour }, speedMs: 0, anchored: false }),
  simTimeSec: () => 0,
  capacityKg: () => 120000,
  calendar: () => ({ season: 'summer', dayPhase: 'day' }),
  feedingBout: () => false,
};

/** Answers trades later, the way a server-backed authority will: one deferred result per call. */
class DeferredMarket {
  readonly waiting: Array<(result: LabResult<TradeReceipt>) => void> = [];
  readonly requests: TradeRequest[] = [];
  trade(req: TradeRequest): LabCommand<TradeReceipt> {
    this.requests.push(req);
    return new Promise((resolve) => this.waiting.push(resolve));
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('settle', () => {
  it('runs the continuation in the same tick for a plain result', () => {
    const order: string[] = [];
    const out = settle({ ok: false, reason: 'no' } as LabResult<null>, (r) => {
      order.push('settled');
      return r.ok;
    });
    order.push('after');
    expect(out).toBe(false);
    expect(order).toEqual(['settled', 'after']);
  });

  it('waits for a promise and returns one', async () => {
    const order: string[] = [];
    const out = settle(Promise.resolve(3), (n) => {
      order.push('settled');
      return n * 2;
    });
    order.push('after');
    expect(out).toBeInstanceOf(Promise);
    expect(await out).toBe(6);
    expect(order).toEqual(['after', 'settled']);
  });

  it('keeps the lab authority synchronous end to end', () => {
    const lab = new LabTradeAuthority(data, probe, null);
    const docked = settle(lab.dock(), (r) => r);
    expect(docked).toMatchObject({ ok: true, receipt: { settlementId: 'velastra' } });
    expect(settle(lab.showGuide(false), (r) => r.ok)).toBe(true);
    expect(settle(lab.setLook(), (r) => r.ok)).toBe(true);
    expect(lab.snapshot().captain.guide).toBe(false);
    expect(lab.snapshot().lastMessage).toBe('Docked at Velastra.');
  });
});

describe('useCommand', () => {
  it('shows a lab result in the same tick and never marks it pending', () => {
    const lab = new LabTradeAuthority(data, probe, null);
    lab.dock();
    const { pending, run } = useCommand();
    let receipt = '';
    run(
      () => lab.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 2 }),
      (r) => (receipt = r.ok ? r.message : r.reason),
    );
    expect(pending.value).toBe(false);
    expect(receipt).toMatch(/Bought 2/);
  });

  it('holds a market order as pending, ignores repeat clicks and shows the server answer', async () => {
    const market = new DeferredMarket();
    const { pending, run } = useCommand();
    const receipts: string[] = [];
    const buy = () =>
      run(
        () => market.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 2 }),
        (r) => receipts.push(r.ok ? r.message : r.reason),
      );
    buy();
    buy();
    expect(pending.value).toBe(true);
    expect(market.requests).toHaveLength(1);
    expect(receipts).toEqual([]);
    market.waiting[0]!({ ok: false, reason: 'Not enough silver.' });
    await flush();
    expect(pending.value).toBe(false);
    expect(receipts).toEqual(['Not enough silver.']);
    buy();
    expect(market.requests).toHaveLength(2);
  });

  it('does nothing without a lab', () => {
    const { pending, run } = useCommand();
    let called = false;
    run<LabResult<null>>(
      () => undefined,
      () => (called = true),
    );
    expect(pending.value).toBe(false);
    expect(called).toBe(false);
  });
});
