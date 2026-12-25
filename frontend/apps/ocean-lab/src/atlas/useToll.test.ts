import { describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { useChallengeWarning, useToll } from './useToll';

it('dismisses the former opponent but gives a new challenger eight seconds once the helm is clear', async () => {
  const challenger = ref<number>();
  const opponent = ref<number>();
  let now = 10000;
  const until = useChallengeWarning(
    () => challenger.value,
    () => opponent.value,
    () => now,
  );
  challenger.value = -101;
  await nextTick();
  expect(until.value).toBe(18000);
  opponent.value = -101;
  await nextTick();
  expect(until.value).toBe(0);
  opponent.value = undefined;
  await nextTick();
  expect(until.value).toBe(0);

  // On rejoin the result can load before the nearby ships.
  opponent.value = -101;
  await nextTick();
  challenger.value = -202;
  await nextTick();
  expect(until.value).toBe(0);
  now += 30000;
  opponent.value = undefined;
  await nextTick();
  expect(until.value).toBe(48000);
});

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

  it('gives an answer that was refused anew, under the epoch of now', async () => {
    const refused = () => Response.json({ error: { code: 'superseded', message: 'Too late.' } }, { status: 409 });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockImplementationOnce(async () => refused())
      .mockImplementation(async () => Response.json({ purseMinor: 1000 }));
    try {
      const toll = useToll();
      const demand = { status: 'open', name: 'Gull', targetId: -101, issuedMs: 10000, deadlineMs: 55000 };
      toll.sync({ ...demand, amountMinor: 500 });
      await toll.answer('pay', 1);
      await toll.answer('pay', 2);
      await toll.answer('pay', 2);
      const [lost, asked, anew] = fetchSpy.mock.calls.map(
        ([, request]) => JSON.parse(request?.body as string) as { commandId: string; epoch: number },
      );
      expect(asked).toEqual(lost);
      expect(anew!.epoch).toBe(2);
      expect(anew!.commandId).not.toBe(lost!.commandId);
      expect(toll.demand.value).toBeUndefined();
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
