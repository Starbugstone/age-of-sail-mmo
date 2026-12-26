import { afterEach, describe, expect, it, vi } from 'vitest';
import { easedView, Glide, goalPlace } from './chartMotion';

const from = { center: { x: 1000, z: -4000 }, spanM: 80000, rotationRad: 0 };

describe('an easing zoom', () => {
  it('starts and ends at the two views and keeps the anchored place on its pixel', () => {
    // 190 px left of the middle of a chart 800 px wide, and 210 px above it.
    const under = ({ center, spanM }: typeof from) => {
      const perPx = spanM / 800;
      return { x: center.x - 190 * perPx, z: center.z + 210 * perPx };
    };
    const place = under(from);
    const to = { ...from, center: { x: place.x + 190 * 50, z: place.z - 210 * 50 }, spanM: 40000 };
    expect(easedView(from, to, 0)).toEqual(from);
    expect(easedView(from, to, 1).spanM).toBeCloseTo(to.spanM);
    for (const t of [0.2, 0.5, 0.9]) {
      const held = under(easedView(from, to, t));
      expect(held.x).toBeCloseTo(place.x, 3);
      expect(held.z).toBeCloseTo(place.z, 3);
    }
  });
  it('moves without a change of scale', () => {
    const middle = easedView(from, { ...from, center: { x: 5000, z: 0 } }, 0.5);
    expect(middle.spanM).toBeCloseTo(from.spanM);
    expect(middle.center.x).toBeGreaterThan(3000);
    expect(middle.center.x).toBeLessThan(5000);
  });
});

describe('a glide', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  function flick(step: number, pause = 0) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) =>
      setTimeout(() => run(performance.now()), 16),
    );
    vi.stubGlobal('cancelAnimationFrame', clearTimeout);
    const moved: number[] = [];
    const glide = new Glide((dx) => moved.push(dx));
    for (let i = 0; i < 5; i++) glide.track(step, 0, i * 16);
    glide.release(64 + pause);
    return { glide, moved, total: () => moved.reduce((a, b) => a + b, 0) };
  }
  it('runs on in the direction of the flick, slowing to a stop', () => {
    const { moved, total } = flick(16);
    vi.advanceTimersByTime(3000);
    // One pixel a millisecond, spent over the 240 ms decay.
    expect(total()).toBeGreaterThan(200);
    expect(total()).toBeLessThan(241);
    expect(moved[0]!).toBeGreaterThan(moved.at(-1)!);
    const { length } = moved;
    vi.advanceTimersByTime(500);
    expect(moved).toHaveLength(length);
  });
  it('stays put after a slow drag or a pause before the release, and stops under a finger', () => {
    for (const { moved } of [flick(2), flick(16, 200)]) {
      vi.advanceTimersByTime(500);
      expect(moved).toHaveLength(0);
    }
    const { glide, moved } = flick(16);
    vi.advanceTimersByTime(60);
    glide.stop();
    const { length } = moved;
    vi.advanceTimersByTime(500);
    expect(moved).toHaveLength(length);
  });
});

describe('the goal’s mark on a phone’s chart', () => {
  // The chart of a phone held sideways, 740 by 360: buttons along its lower edge, the plates above them at the sides.
  const [w, h] = [728, 168];
  /** The middle of the mark's disc. */
  const disc = ({ x, y }: { x: number; y: number }) => ({ x, y: y - 27 });
  it('stands on its place while that is in the open', () => {
    expect(goalPlace({ x: 420, y: 60 }, { x: 420, y: 140 }, w, h)).toEqual({ x: 420, y: 60, aside: false, foot: 118 });
  });
  it('stays above the buttons, and above the plates at the sides, and says that it stands aside', () => {
    expect(goalPlace({ x: 420, y: 160 }, undefined, w, h)).toMatchObject({ x: 420, y: 112, aside: true });
    expect(goalPlace({ x: 100, y: 160 }, undefined, w, h)).toMatchObject({ x: 100, y: 60, aside: true });
    expect(goalPlace({ x: 700, y: 100 }, undefined, w, h)).toMatchObject({ x: 700, y: 60, aside: true });
  });
  it('leaves the ship to be read', () => {
    const ship = { x: 368, y: 87 };
    const at = { x: 349, y: 166 };
    const mark = goalPlace(at, ship, w, h);
    const { x, y } = disc(mark);
    expect(Math.hypot(x - ship.x, y - ship.y)).toBeGreaterThanOrEqual(33.9);
    expect(mark.y).toBeLessThanOrEqual(112);
    expect(mark.aside).toBe(true);
    // The place itself is under the buttons.
    expect(mark.foot).toBeGreaterThan(y);
    expect(mark.foot).toBeLessThan(at.y);
  });
  it('keeps clear of the ship beside the plates too, and all of it on the sheet', () => {
    for (let x = 0; x <= w; x += 2)
      for (const [dx, dy] of [
        [0, -27],
        [12, -40],
        [-12, -40],
        [19, -79],
        [-25, -60],
      ] as const)
        for (const y of [0, 8, 50, 100, 160]) {
          const ship = { x: x + dx, y: y + dy };
          const mark = goalPlace({ x, y }, ship, w, h);
          const from = `at ${x}, ${y}, ship ${dx}, ${dy}`;
          expect(Math.hypot(mark.x - ship.x, disc(mark).y - ship.y), from).toBeGreaterThanOrEqual(33.9);
          expect(mark.x, from).toBeGreaterThanOrEqual(22);
          expect(disc(mark).y, from).toBeGreaterThanOrEqual(22);
          expect(mark.x, from).toBeLessThanOrEqual(w - 22);
        }
  });
  it('moves smoothly under a dragged chart, but for a hop past the ship', () => {
    const ship = { x: 19, y: -79 };
    const hops: number[][] = [];
    for (const y of [70, 100, 166])
      for (let x = 0, last = goalPlace({ x, y }, { x: ship.x, y: y + ship.y }, w, h); x <= w; x++) {
        const next = goalPlace({ x, y }, { x: x + ship.x, y: y + ship.y }, w, h);
        const hop = Math.round(Math.hypot(next.x - last.x, next.y - last.y));
        if (hop >= 5) hops.push([y, x, hop]);
        // The arrow ends there.
        expect(Math.abs(next.foot - last.foot), `foot at ${x}, ${y}`).toBeLessThan(5);
        last = next;
      }
    // [y, x, px]. Clear of the ship and on the sheet come first: it passes to her other side at the
    // edge, and slips past her where the plates begin.
    expect(hops).toEqual([
      [100, 37, 63],
      [100, 308, 17],
      [166, 569, 22],
    ]);
  });
});
