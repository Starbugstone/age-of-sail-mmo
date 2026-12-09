import { describe, expect, it } from 'vitest';
import { PointerGesture } from './pointerGesture';

const touch = (pointerId: number, clientX: number, clientY: number) => ({
  pointerId,
  clientX,
  clientY,
  isPrimary: pointerId === 1,
  pointerType: 'touch',
  button: 0,
});

describe('canvas pointer gestures', () => {
  it('scales by the ratio of successive distances and follows the midpoint', () => {
    const gesture = new PointerGesture();
    gesture.start(touch(1, 10, 20));
    gesture.start(touch(2, 10, 40));
    expect(gesture.move(touch(2, 10, 60))).toEqual({
      kind: 'pinch',
      zoom: { factor: 0.5, from: { x: 10, y: 30 }, to: { x: 10, y: 40 } },
    });
    expect(gesture.move(touch(2, 10, 40))).toEqual({
      kind: 'pinch',
      zoom: { factor: 2, from: { x: 10, y: 40 }, to: { x: 10, y: 30 } },
    });
  });

  it.each([true, false])('keeps a pinch from becoming a tap after the other pointer leaves (%s)', (cancelled) => {
    const gesture = new PointerGesture();
    const first = touch(1, 100, 100);
    const second = touch(2, 150, 100);
    gesture.start(first);
    gesture.move(touch(1, 120, 100));
    gesture.start(second);
    expect(gesture.end(second, cancelled)).toBeUndefined();
    expect(gesture.move(touch(1, 121, 100))).toEqual({ kind: 'drag', dx: 1, dy: 0 });
    expect(gesture.end(first, false)).toBe('cancel');
    gesture.start(first);
    expect(gesture.end(first, false)).toBe('tap');
  });

  it('suppresses a stationary pinch and a drag that returns to the start', () => {
    const gesture = new PointerGesture();
    const first = touch(1, 100, 100);
    const second = touch(2, 150, 100);
    gesture.start(first);
    gesture.start(second);
    expect(gesture.end(first, false)).toBeUndefined();
    expect(gesture.end(second, false)).toBe('cancel');

    gesture.start(first);
    gesture.move(touch(1, 130, 100));
    gesture.move(first);
    expect(gesture.end(first, false)).toBe('drag');
    gesture.start(first);
    expect(gesture.end(first, true)).toBe('cancel');
  });
});
