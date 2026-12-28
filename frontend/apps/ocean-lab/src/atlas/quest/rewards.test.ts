import { describe, expect, it } from 'vitest';
import type { Moment } from '../captainLog/moments';
import { memoryStore } from '../soloStore';
import { KEPT, rewardKey, rewardNotes } from './rewards';

const paid = (key: string, keep = true): Moment => ({
  kind: 'paid',
  title: 'Done.',
  detail: 'Rope for Toulon',
  renown: 0,
  ...(keep && { keep }),
  reward: { key, gains: [{ kind: 'silver', what: '+97 silver', where: 'In your purse.' }], next: '' },
});
const leg: Moment = { kind: 'leg', title: 'Call at Toulon', detail: 'Next', renown: 0 };

describe('rewards on their way to the captain', () => {
  it('wait through a reload until they have been seen, and then never come again', () => {
    const store = memoryStore();
    const page = rewardNotes(store, 12);
    expect(page.add([paid('a'), leg, paid('b')], 5)).toHaveLength(3);
    const next = rewardNotes(store, 12);
    expect(next.read().waiting.map((m) => m.reward!.key)).toEqual(['a', 'b']);
    next.shown('a');
    expect(
      rewardNotes(store, 12)
        .read()
        .waiting.map((m) => m.reward!.key),
    ).toEqual(['b']);
    expect(next.add([paid('a'), paid('b')], 6), 'told already, and waiting already').toEqual([]);
  });
  it('are of one captain', () => {
    const store = memoryStore();
    rewardNotes(store, 12).add([paid('a')], 5);
    expect(rewardNotes(store, 13).read().waiting).toEqual([]);
    expect(rewardNotes(store, null).read().waiting).toEqual([]);
    expect(new Set([12, 13, null].map(rewardKey)).size).toBe(3);
  });
  it('stay in the log, the newest first and not without end', () => {
    const notes = rewardNotes(memoryStore(), 12);
    for (let i = 0; i < KEPT + 5; i++) notes.add([paid('p' + i), paid('g' + i, false)], i);
    const { kept } = notes.read();
    expect(kept).toHaveLength(KEPT);
    expect([kept[0]![0], kept[0]![1].reward!.key]).toEqual([KEPT + 4, 'p' + (KEPT + 4)]);
  });
  it('open whatever is broken in the browser’s copy', () => {
    for (const text of ['{', '3', 'null', '{"waiting":3}', '{"waiting":[{}],"told":null,"kept":[[1,{}]]}']) {
      const store = memoryStore();
      store.setItem(rewardKey(12), text);
      expect(rewardNotes(store, 12).read(), text).toEqual({ waiting: [], told: [], kept: [] });
    }
  });
});
