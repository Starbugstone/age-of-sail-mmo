import { describe, expect, it, vi } from 'vitest';
import { useToll } from './useToll';

describe('useToll', () => {
  it('tracks settled demands per patrol so settling a newer patrol does not hide an older open demand', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ purseMinor: 25000 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    try {
      const toll = useToll();
      const patrolA = {
        status: 'open',
        targetId: -101,
        name: 'Black Gull',
        issuedMs: 10000,
        deadlineMs: 55000,
        amountMinor: 500,
        safe: [],
      };
      const patrolB = {
        status: 'open',
        targetId: -202,
        name: 'Red Falcon',
        issuedMs: 20000,
        deadlineMs: 65000,
        amountMinor: 600,
        safe: [],
      };

      toll.sync(patrolB);
      expect(toll.demand.value?.targetId).toBe(-202);
      await toll.answer('pay', 1);
      expect(toll.demand.value).toBeUndefined();
      expect(toll.safe.value).toEqual([-202]);

      // Stale replay of patrol B stays suppressed.
      toll.sync(patrolB);
      expect(toll.demand.value).toBeUndefined();

      // Earlier open demand from patrol A is still shown because it belongs to a different patrol.
      toll.sync({ ...patrolA, safe: [-202] });
      expect(toll.demand.value).toMatchObject({ targetId: -101, issuedMs: 10000 });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('keeps simultaneous patrols distinct while the first answer is in flight', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ purseMinor: 1000 }));
    try {
      const toll = useToll();
      const demand = { status: 'open', name: 'Gull', issuedMs: 10000, deadlineMs: 55000, amountMinor: 500 };
      toll.sync({ ...demand, targetId: -101 });
      const first = toll.answer('pay', 1);
      toll.sync({ ...demand, name: 'Falcon', targetId: -202 });
      await first;
      expect(toll.demand.value?.targetId).toBe(-202);
      await toll.answer('pay', 1);
      const ids = fetchSpy.mock.calls.map(
        ([, request]) => (JSON.parse(request?.body as string) as { commandId: string }).commandId,
      );
      expect(new Set(ids).size).toBe(2);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
