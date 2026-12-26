import { computed, effectScope, nextTick, ref, shallowRef } from 'vue';
import type { Vec2 } from '@aos/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { editedPicks } from './course';
import { CourseMemory, forgetCourse } from './courseMemory';
import { reading } from './readingFixture';
import type { Reading } from './sailing';
import { memoryStore, type SoloStore } from './soloStore';
import { useSeaFlow } from './useSeaFlow';

const bank = { id: 'b', name: 'Bank', method: 'anchor' } as unknown as Reading['activeGround'];
const shoal = { id: 's', name: 'Shoal', method: 'hove-to' } as unknown as Reading['activeGround'];
const far = [{ x: 0, z: 9000 }];

describe('carrying on from one tap', () => {
  let now = 0;
  const ship = shallowRef<Reading>();
  const docked = ref(false),
    docking = ref(false),
    onChart = ref(false);
  const game = {
    stop: vi.fn(),
    anchor: vi.fn(() => Promise.resolve()),
    fish: vi.fn(() => Promise.resolve()),
    plot: vi.fn((_p: unknown, _append?: boolean) => Promise.resolve(true)),
  };
  const dock = vi.fn(() => Promise.resolve());
  let flow: ReturnType<typeof useSeaFlow>;
  async function report(overrides: Partial<Reading>, ms = 200) {
    ship.value = reading({ utcMs: (now += ms), ...overrides });
    await nextTick();
    await Promise.resolve();
  }
  const kinds = () => flow.actions.value.map((a) => a.kind);

  beforeEach(async () => {
    vi.clearAllMocks();
    now = 0;
    docked.value = docking.value = onChart.value = false;
    flow = useSeaFlow({ ship, docked: computed(() => docked.value), docking, onChart, game: () => game, dock });
    await report({ range: 4000 });
  });

  it('stops the ship, waits for the way to come off and docks once', async () => {
    await report({ sails: 'full', speed: 6 });
    flow.give('moor');
    expect(game.stop).toHaveBeenCalledOnce();
    // The same reading published again still shows the old sails: not a new order.
    await report({ sails: 'full', speed: 6 }, 0);
    await report({ speed: 4 });
    expect(kinds()).toEqual(['moor']);
    expect(dock).not.toHaveBeenCalled();
    await report({ speed: 0.8 });
    await report({ speed: 0.7 });
    expect(dock).toHaveBeenCalledOnce();
  });

  it('gives way to the captain’s own order and to a quay out of reach', async () => {
    for (const change of [{ sails: 'reefed' as const }, { rowing: true }, { range: 480 }]) {
      flow.give('moor');
      await report({ speed: 3, ...change });
      await report({ speed: 0.5 });
      expect(dock).not.toHaveBeenCalled();
    }
  });

  it('weighs anchor before docking', async () => {
    await report({ anchored: true });
    flow.give('moor');
    await report({ anchored: true });
    expect(game.anchor).toHaveBeenCalledOnce();
    await report({ anchored: true, weighing: true });
    await report({ anchored: true, weighing: true });
    expect(game.anchor).toHaveBeenCalledOnce();
    await report({});
    expect(dock).toHaveBeenCalledOnce();
  });

  it('stops, anchors on a bank and casts', async () => {
    const at = { range: 4000, activeGround: bank, fishOnceStopped: true };
    await report({ ...at, sails: 'full', speed: 5 });
    expect(kinds()).toEqual(['net']);
    flow.give('net');
    await report({ ...at, speed: 2 });
    expect(game.anchor).not.toHaveBeenCalled();
    await report({ ...at, speed: 0.9 });
    expect(game.anchor).toHaveBeenCalledOnce();
    await report({ ...at, anchored: true, canFish: true, fishOnceStopped: false });
    expect(game.fish).toHaveBeenCalledOnce();
  });

  it('casts over a shoal without an anchor', async () => {
    const at = { range: 4000, activeGround: shoal, fishOnceStopped: true };
    flow.give('net');
    await report({ ...at, speed: 2 });
    await report({ ...at, canFish: true, fishOnceStopped: false });
    expect(game.anchor).not.toHaveBeenCalled();
    expect(game.fish).toHaveBeenCalledOnce();
  });

  it('tries the anchor once: a refusal ends the order', async () => {
    const at = { range: 4000, activeGround: bank, fishOnceStopped: true };
    flow.give('net');
    for (let i = 0; i < 4; i++) await report(at);
    expect(game.anchor).toHaveBeenCalledOnce();
    expect(kinds()).toEqual(['net']);
    expect(flow.actions.value[0]!.disabled).toBe(false);
  });

  it('takes up a course dropped by a touch of the helm, through the marks still ahead', async () => {
    const marks = [
      { x: 0, z: 4000 },
      { x: 0, z: 9000 },
    ];
    await report({ range: 4000, target: marks[0], legs: marks, picks: [{ x: 0, z: -500 }, ...marks] });
    await report({ range: 4000 });
    expect(kinds()).toEqual(['course']);
    await flow.resume();
    expect(game.plot.mock.calls).toEqual([
      [marks[0], false],
      [marks[1], true],
    ]);
    await report({ range: 4000, target: marks[0], legs: marks, picks: marks });
    expect(kinds()).toEqual([]);
  });

  /** A new page: the last one no longer writes to the store. */
  let page = effectScope();
  const load = (store: SoloStore) => {
    page.stop();
    page = effectScope();
    flow = page.run(() =>
      useSeaFlow({ ship, docked: computed(() => docked.value), docking, onChart, game: () => game, dock, store }),
    )!;
  };
  const saved = 'maestrale.mediterranean.solo.course.v1';

  it('offers the course again after a reload, and forgets it once it has ended', async () => {
    const store = memoryStore();
    load(store);
    await report({ range: 4000 });
    expect(kinds()).toEqual([]);
    await report({ range: 4000, target: far[0], legs: far, picks: far });
    load(store);
    await report({ range: 4000 });
    expect(kinds()).toEqual(['course']);
    await flow.resume();
    expect(game.plot).toHaveBeenLastCalledWith(far[0], false);
    await report({ range: 4000, target: far[0], legs: far, picks: far });
    await report({ range: 4000, message: 'At destination' });
    load(store);
    await report({ range: 4000 });
    expect(kinds()).toEqual([]);
  });

  it('sails a dragged mark in its place after a reload', async () => {
    const [a, b, c] = [
      { x: 0, z: 4000 },
      { x: 0, z: 9000 },
      { x: 500, z: 4500 },
    ] as const;
    const store = memoryStore();
    load(store);
    const picks = editedPicks([a, b], [c, b], 0, true, [a, b]);
    await report({ range: 4000, target: c, legs: [c, b], picks });
    load(store);
    await report({ range: 4000 });
    await flow.resume();
    expect(game.plot.mock.calls).toEqual([
      [c, false],
      [b, true],
    ]);
  });

  it('does not go back to a mark already passed on a route that calls there twice', async () => {
    const [a, b] = [
      { x: 0, z: 4000 },
      { x: 0, z: 9000 },
    ] as const;
    const store = memoryStore();
    load(store);
    await report({ range: 4000, target: a, legs: [a, b, a], picks: [a, b, a] });
    await report({ range: 4000, target: b, legs: [b, a], picks: [a, b, a] });
    load(store);
    await report({ range: 4000 });
    await flow.resume();
    expect(game.plot.mock.calls).toEqual([
      [b, false],
      [a, true],
    ]);
  });

  it('leaves the newer course of another tab in the store when its own offer ends', async () => {
    const store = memoryStore();
    const [a, b] = [new CourseMemory(store), new CourseMemory(store)];
    const [mine, theirs] = [far, [{ x: 9000, z: 0 }]];
    const at = (utcMs: number, legs: typeof far, z = 0) =>
      reading({ utcMs, pos: { x: 0, z }, range: 4000, legs, picks: legs, target: legs[0] ?? null });
    a.observe(at(0, mine), false);
    a.observe(at(200, []), false);
    expect(a.lost).toBeDefined();
    b.observe(at(300, theirs), false);
    // The first tab drifts on, and then its offer ends.
    a.observe(at(400, [], 300), false);
    a.observe(at(3_600_000, [], 300), false);
    expect(a.lost).toBeUndefined();
    load(store);
    await report({ range: 4000 });
    await flow.resume();
    expect(game.plot.mock.calls).toEqual([[theirs[0], false]]);
  });

  describe('with a second tab', () => {
    const theirs = [{ x: 9000, z: 0 }];
    let store = memoryStore();
    let [a, b] = [new CourseMemory(store), new CourseMemory(store)];
    beforeEach(() => {
      store = memoryStore();
      [a, b] = [new CourseMemory(store), new CourseMemory(store)];
    });
    const sails = (tab: CourseMemory, legs: readonly Vec2[], z = 0, more: Partial<Reading> = {}) =>
      tab.observe(
        reading({ utcMs: (now += 200), pos: { x: 0, z }, range: 4000, legs, picks: legs, target: legs[0], ...more }),
        false,
      );
    /** The course a page loaded now takes up, for a ship at `z`. */
    async function reloaded(z = 0) {
      load(store);
      await report({ range: 4000, pos: { x: 0, z } });
      game.plot.mockClear();
      await flow.resume();
      return game.plot.mock.calls.map(([stop]) => stop);
    }

    it('takes the newest order, though the older tab sails on', async () => {
      sails(a, far);
      sails(b, theirs);
      for (const z of [300, 150, 400]) sails(a, far, z);
      expect(await reloaded()).toEqual(theirs);
    });

    it('takes a course that the older tab dropped and took up again', async () => {
      sails(a, far);
      sails(b, theirs);
      sails(a, []);
      sails(a, a.lost!.stops.slice());
      expect(await reloaded()).toEqual(far);
    });

    it('takes a course that the older tab edited, resumed or ordered again', async () => {
      const [edited, again] = [[{ x: 500, z: 4000 }, ...far], [...far]];
      sails(a, far);
      sails(b, theirs);
      sails(a, edited);
      const kept = store.getItem(saved)!;
      expect(await reloaded()).toEqual(edited);
      store.setItem(saved, kept);
      sails(b, [...theirs]);
      expect(await reloaded()).toEqual(theirs);
      store.setItem(saved, kept);
      sails(b, theirs, 0, { picks: theirs, paused: true });
      sails(b, theirs, 0, { picks: theirs });
      expect(await reloaded()).toEqual(theirs);
      sails(a, again);
      expect(await reloaded()).toEqual(far);
    });

    it('is not blocked by the newer course of a tab that is gone', async () => {
      sails(a, far);
      sails(b, theirs);
      for (const z of [300, 600, 900]) sails(a, far, z);
      expect(await reloaded(900)).toEqual(far);
    });

    it('keeps its order over the older one when the clock goes back', async () => {
      now = 1_000_000;
      sails(a, far);
      now = 0;
      sails(b, theirs);
      expect(await reloaded()).toEqual(theirs);
    });

    it('takes out only its own course when that has ended', async () => {
      sails(a, far);
      sails(b, theirs);
      sails(b, [], 0, { message: 'At destination' });
      expect(await reloaded()).toEqual(far);
    });

    describe('when another page was loaded and closed', () => {
      const [w1, w2] = [
        { x: 0, z: 4000 },
        { x: 0, z: 9000 },
      ];
      const route = [w1, w2];
      const opened = () => sails(new CourseMemory(store), []);

      it('leaves no copy of a course that is finished, cancelled or given up', () => {
        for (const end of [
          () => sails(a, [], 0, { message: 'At destination' }),
          () => a.observe(reading({ utcMs: (now += 200) }), true),
          () => {
            sails(a, []);
            now += 3_600_000;
            sails(a, []);
          },
        ]) {
          sails(a, route);
          opened();
          end();
          opened();
          expect(store.getItem(saved)).toBe('');
        }
      });

      it('does not send her back to a mark already passed', async () => {
        sails(a, route);
        opened();
        sails(a, [w2], 0, { picks: route });
        opened();
        expect(await reloaded()).toEqual([w2]);
      });

      it('keeps a course under way, however little she moves', async () => {
        sails(a, far);
        const held = store.getItem(saved);
        opened();
        expect(store.getItem(saved)).toBe(held);
        // The other page sails a course of its own to its end.
        sails(b, []);
        sails(b, theirs);
        opened();
        sails(b, [], 0, { message: 'At destination' });
        // The tab that still sails hers writes it again, though she lies where she lay.
        sails(a, far);
        expect(await reloaded()).toEqual(far);
        // Even one that was taken out is written at the next reading.
        forgetCourse(store);
        sails(a, far, 20);
        expect(await reloaded(20)).toEqual(far);
      });

      it('keeps the course of a paused tab, which does not move', async () => {
        const paused = { picks: far, paused: true };
        sails(a, far, 0, paused);
        opened();
        sails(b, theirs);
        sails(b, [], 0, { message: 'At destination' });
        expect(await reloaded()).toEqual(far);
        forgetCourse(store);
        sails(a, far, 0, paused);
        expect(await reloaded()).toEqual(far);
      });

      it('keeps it beside any number of courses of closed tabs, and sweeps those out in time', async () => {
        sails(a, far);
        for (let i = 1; i <= 9; i++) sails(new CourseMemory(store), [{ x: 9000, z: i }], 60_000);
        expect(await reloaded()).toEqual(far);
        now += 31 * 86_400_000;
        sails(a, far, 300);
        expect(JSON.parse(store.getItem(saved)!)).toHaveLength(1);
      });

      it('takes out an offer that ran out, but not a course that another tab sails on', () => {
        sails(a, far);
        sails(b, []);
        sails(a, far, 300);
        now += 3_600_000;
        sails(b, []);
        expect(JSON.parse(store.getItem(saved)!)).toHaveLength(1);
        // Nobody sails this one any more.
        const c = new CourseMemory(store);
        sails(c, [], 300);
        now += 3_600_000;
        sails(c, [], 300);
        expect(store.getItem(saved)).toBe('');
      });

      it('makes a course taken up from the offer a new order in place of the old one', async () => {
        sails(a, route);
        const c = new CourseMemory(store);
        sails(c, []);
        sails(c, c.lost!.stops);
        expect(JSON.parse(store.getItem(saved)!)).toHaveLength(1);
        sails(c, [w2], 0, { picks: route });
        opened();
        sails(c, [], 0, { message: 'At destination' });
        expect(await reloaded()).toEqual([]);
      });
    });

    it('forgets a dropped course once the one that replaced it was taken up after a reload', async () => {
      sails(a, far);
      sails(a, theirs);
      expect(a.lost?.stops).toEqual(far);
      const c = new CourseMemory(store);
      sails(c, []);
      expect(c.lost?.stops).toEqual(theirs);
      sails(c, theirs);
      sails(c, [], 0, { message: 'At destination' });
      expect(await reloaded()).toEqual([]);
    });

    it('forgets an offer passed over for another course, also when that is under way at a reload', async () => {
      sails(a, far);
      const c = new CourseMemory(store);
      sails(c, []);
      sails(c, theirs);
      const d = new CourseMemory(store);
      sails(d, []);
      sails(d, theirs);
      sails(d, [], 0, { message: 'At destination' });
      expect(await reloaded()).toEqual([]);
    });

    it('keeps a dropped course again when the tap that replaced it is cancelled', async () => {
      const tap = [{ x: 300, z: 0 }];
      sails(a, far);
      sails(a, tap);
      expect(await reloaded()).toEqual(tap);
      sails(a, []);
      expect(await reloaded()).toEqual(far);
    });

    it('ends an offer it has read with the first order given here', async () => {
      sails(a, far);
      const c = new CourseMemory(store);
      sails(c, []);
      expect(c.lost?.stops).toEqual(far);
      sails(c, theirs);
      expect(c.lost).toBeUndefined();
      // She arrives while the offer would still have stood.
      sails(c, [], 0, { message: 'At destination' });
      sails(c, []);
      expect(c.lost).toBeUndefined();
      expect(await reloaded()).toEqual([]);
    });

    it('leaves the order of a tab that sails on to that tab, after a short tap here', async () => {
      const [route, tap] = [[{ x: 0, z: 4000 }, ...far], [{ x: 300, z: 0 }]];
      sails(a, route);
      const c = new CourseMemory(store);
      sails(c, []);
      sails(c, tap);
      // The other tab passes a mark meanwhile.
      sails(a, far, 0, { picks: route });
      sails(c, []);
      expect(c.lost).toBeUndefined();
      expect(await reloaded()).toEqual(far);
      // Neither writes over the other from then on.
      const write = vi.spyOn(store, 'setItem');
      for (let i = 0; i < 5; i++) {
        sails(a, far, 0, { picks: route });
        sails(c, []);
      }
      expect(write).not.toHaveBeenCalled();
      sails(a, [], 0, { message: 'At destination' });
      sails(c, []);
      expect(c.lost).toBeUndefined();
      expect(await reloaded()).toEqual([]);
    });

    it('leaves nothing of a course taken up from a tab that was closed later', async () => {
      const route = [{ x: 0, z: 4000 }, ...far];
      sails(a, route);
      sails(b, []);
      sails(a, route, 300);
      // The marks are plotted one by one.
      sails(b, route.slice(0, 1), 300);
      sails(b, route, 300);
      expect(b.lost).toBeUndefined();
      sails(b, [], 300, { message: 'At destination' });
      expect(await reloaded(300)).toEqual([]);
    });

    it('offers what the other tab still has to sail, and nothing once that has ended', () => {
      const route = [{ x: 0, z: 4000 }, ...far];
      for (const end of [{ message: 'At destination' }, { legs: theirs, picks: theirs, target: theirs[0]! }]) {
        sails(a, route);
        const c = new CourseMemory(store);
        sails(c, []);
        expect(c.lost?.stops).toEqual(route);
        sails(a, far, 0, { picks: route });
        sails(c, []);
        expect(c.lost?.stops).toEqual(far);
        sails(a, [], 0, end);
        sails(c, []);
        expect(c.lost).toBeUndefined();
      }
    });

    it('keeps an order given after the one it read had ended, when the clock went back', async () => {
      now = 1_000_000;
      sails(b, theirs);
      now = 0;
      sails(a, far);
      const c = new CourseMemory(store);
      sails(c, []);
      sails(a, [], 0, { message: 'At destination' });
      const mine = [{ x: -9000, z: 0 }];
      sails(c, mine);
      expect(await reloaded()).toEqual(mine);
    });

    it('does not bring back a dropped course after a new start', async () => {
      sails(a, far);
      sails(a, []);
      forgetCourse(store);
      sails(a, [], 300);
      expect(await reloaded(300)).toEqual([]);
    });
  });

  it('forgets a course to a fishing ground like any other once it has ended', async () => {
    // The log's "Fish at ..." plots the bank itself, with its name and more.
    const ground = { ...far[0]!, id: 'b', name: 'Bank', fish: ['sardine'] };
    const store = memoryStore();
    load(store);
    await report({ range: 4000, target: ground, legs: [ground], picks: [ground] });
    load(store);
    await report({ range: 4000 });
    expect(kinds()).toEqual(['course']);
    await report({ range: 4000 }, 3_600_000);
    expect(kinds()).toEqual([]);
    load(store);
    await report({ range: 4000 });
    expect(kinds()).toEqual([]);
  });

  it('offers the course only where the ship left it', async () => {
    const store = memoryStore();
    const course = { range: 4000, target: far[0], legs: far, picks: far };
    load(store);
    await report(course);
    for (let z = 100; z <= 2000; z += 100) await report({ ...course, pos: { x: 0, z } });
    load(store);
    await report({ range: 4000, pos: { x: 0, z: 2000 } });
    expect(kinds()).toEqual(['course']);
    load(store);
    await report({ range: 4000, pos: { x: 60_000, z: 0 } });
    expect(kinds()).toEqual([]);
    // That may have been a second tab: a page that loads takes nothing out.
    load(store);
    await report({ range: 4000, pos: { x: 0, z: 2000 } });
    expect(kinds()).toEqual(['course']);
  });

  it('forgets the course when another voyage begins', async () => {
    const store = memoryStore();
    load(store);
    await report({ range: 4000, target: far[0], legs: far, picks: far });
    forgetCourse(store);
    load(store);
    await report({ range: 4000 });
    expect(kinds()).toEqual([]);
  });

  it('forgets the course on a new start from the chart, also for the next page', async () => {
    const store = memoryStore();
    load(store);
    await report({ range: 4000, target: far[0], legs: far, picks: far });
    // The chart has closed again before the next reading shows her at the new port.
    flow.forget();
    await report({ range: 320, pos: { x: 300, z: 0 } });
    expect(kinds()).not.toContain('course');
    load(store);
    await report({ range: 4000, pos: { x: 300, z: 0 } });
    expect(kinds()).toEqual([]);
  });

  it('starts without a course when any field of the saved one is wrong', async () => {
    const good = { name: 'Chioggia', stops: far, at: { x: 0, z: 0 } };
    const store = memoryStore();
    const offered = async (save: string) => {
      store.setItem(saved, save);
      load(store);
      await report({ range: 4000 });
      return kinds();
    };
    expect(await offered(JSON.stringify(good))).toEqual(['course']);
    for (const wrong of [
      ...['', 5, null, undefined, {}].map((name) => ({ ...good, name })),
      ...[null, 5, 'bad', {}, [], [null], [{}], [far[0], null], [{ x: 1 }], [{ x: '1', z: 2 }], [[1, 2]]].map(
        (stops) => ({
          ...good,
          stops,
        }),
      ),
      ...[undefined, null, 5, {}, { x: 0 }, { x: null, z: 0 }].map((at) => ({ ...good, at })),
      null,
      [],
      'x',
    ])
      expect(await offered(JSON.stringify(wrong)), JSON.stringify(wrong)).toEqual([]);
    expect(await offered('{"name":')).toEqual([]);
  });

  it('remembers a course replaced by a stray tap, for a while', async () => {
    await report({ range: 4000, target: far[0], legs: far, picks: far });
    const tap = [{ x: 300, z: 0 }];
    await report({ range: 4000, target: tap[0], legs: tap, picks: tap });
    expect(kinds()).toEqual(['course']);
    await report({ range: 4000, target: tap[0], legs: tap, picks: tap }, 46_000);
    expect(kinds()).toEqual([]);
  });

  it('does not offer a course that ended, was changed on the chart or was nearly run', async () => {
    const course = { range: 4000, target: far[0], legs: far, picks: far };
    for (const end of [{ message: 'At destination' }, { message: 'Course blocked. Plot a closer waypoint.' }]) {
      await report(course);
      await report({ range: 4000, ...end });
      expect(kinds()).toEqual([]);
    }
    await report(course);
    onChart.value = true;
    await report({ range: 4000 });
    onChart.value = false;
    await report({ range: 4000 });
    expect(kinds()).toEqual([]);
    const near = [{ x: 0, z: 400 }];
    await report({ range: 4000, target: near[0], legs: near, picks: near });
    await report({ range: 4000 });
    expect(kinds()).toEqual([]);
  });
});
