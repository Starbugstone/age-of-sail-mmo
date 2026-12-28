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
    expect(next.add([paid('a'), paid('b')], 6, next.read().waiting), 'told already, and waiting here').toEqual([]);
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
  it('are shown by the tab that has them, though a hidden one wrote them down first', () => {
    const store = memoryStore();
    const [hidden, seen] = [rewardNotes(store, 12), rewardNotes(store, 12)];
    hidden.add([paid('a')], 5);
    expect(seen.add([paid('a')], 6)).toHaveLength(1);
    expect(seen.read()).toMatchObject({ waiting: [paid('a')], kept: [[5, paid('a')]] });
    seen.shown('a');
    expect(hidden.add([paid('a')], 7)).toEqual([]);
  });
  it('are told once by a page whose browser is full, and heed what another tab has told', () => {
    const store = memoryStore();
    const notes = rewardNotes(store, 12);
    const write = store.setItem;
    store.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    expect(notes.add([paid('a'), paid('b')], 5)).toHaveLength(2);
    expect(notes.read().waiting).toHaveLength(2);
    notes.shown('a');
    expect(notes.add([paid('a')], 6)).toEqual([]);
    store.setItem = write;
    rewardNotes(store, 12).shown('b');
    expect(notes.read().waiting).toEqual([]);
    notes.add([paid('c')], 7);
    expect(rewardNotes(store, 12).read()).toMatchObject({ waiting: [paid('c')], told: ['b', 'a'] });
  });
  it('are left out one by one when a gain cannot be read', () => {
    const store = memoryStore();
    const good = paid('good');
    const bad = [[null], [{}], [{ kind: 'moon', what: 'x', where: 'y' }], [{ kind: 'silver', what: 3, where: '' }]].map(
      (gains, i) => ({ ...paid('bad' + i), reward: { key: 'bad' + i, gains, next: '' } }),
    );
    store.setItem(rewardKey(12), JSON.stringify({ waiting: [...bad, good], kept: [null, [1, bad[0]], [2, good]] }));
    expect(rewardNotes(store, 12).read()).toEqual({ waiting: [good], told: [], kept: [[2, good]] });
  });
  it('open whatever is broken in the browser’s copy', () => {
    for (const text of ['{', '3', 'null', '{"waiting":3}', '{"waiting":[{}],"told":null,"kept":[[1,{}]]}']) {
      const store = memoryStore();
      store.setItem(rewardKey(12), text);
      expect(rewardNotes(store, 12).read(), text).toEqual({ waiting: [], told: [], kept: [] });
    }
  });
});
