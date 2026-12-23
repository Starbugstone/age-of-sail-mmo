import { afterEach, describe, expect, it, vi } from 'vitest';
import { canvasToWorld, transformChart } from '../../../../packages/ui/src/chartView';
import { easedView, Glide } from './chartMotion';

const from = { center: { x: 1000, z: -4000 }, spanM: 80000, rotationRad: 0 };

describe('an easing zoom', () => {
  it('starts and ends at the two views and keeps the anchored place on its pixel', () => {
    const anchor = { x: 210, y: 90 };
    const to = transformChart(from, { factor: 0.5, from: anchor, to: anchor }, 800, 600, 8000, 4e6);
    expect(easedView(from, to, 0)).toEqual(from);
    expect(easedView(from, to, 1).spanM).toBeCloseTo(to.spanM);
    const place = canvasToWorld(anchor.x, anchor.y, from, 800, 600);
    for (const t of [0.2, 0.5, 0.9]) {
      const held = canvasToWorld(anchor.x, anchor.y, easedView(from, to, t), 800, 600);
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
