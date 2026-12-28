import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindWaterInput, LONG_PRESS_MS } from './waterInput';

// Plain Node cannot load the components beside the gesture in @aos/ui.
vi.mock('../../../packages/ui/src/ChartCanvas.vue', () => ({ default: {} }));
vi.mock('../../../packages/ui/src/CompassRose.vue', () => ({ default: {} }));
vi.mock('../../../packages/ui/src/ActionSlot.vue', () => ({ default: {} }));
vi.mock('../../../packages/ui/src/HelpNote.vue', () => ({ default: {} }));
vi.mock('../../../packages/ui/src/UiIcon.vue', () => ({ default: {} }));

const pointer = (type: string, x: number, y: number, timeStamp: number, extra: Record<string, unknown> = {}) => {
  const event = new Event(type);
  const fields = {
    pointerId: 1,
    isPrimary: true,
    pointerType: 'touch',
    button: 0,
    buttons: 1,
    shiftKey: false,
    clientX: x,
    clientY: y,
    timeStamp,
    ...extra,
  };
  for (const [key, value] of Object.entries(fields)) Object.defineProperty(event, key, { value });
  return event;
};

describe('touch and mouse on the sea', () => {
  const canvas = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: () => undefined,
  });
  const rig = {
    grab: vi.fn(() => false),
    orbit: vi.fn(),
    fling: vi.fn((_yaw: number, _tilt: number) => undefined),
    pinchZoom: vi.fn(),
    freeLook: false,
    sent: 0,
  };
  const pick = vi.fn();
  const hail = vi.fn((_x: number, _y: number, _touch: boolean) => false);
  let release: () => void;
  const send = (...args: Parameters<typeof pointer>) => canvas.dispatchEvent(pointer(...args));

  beforeEach(() => {
    vi.useFakeTimers();
    release = bindWaterInput(canvas as unknown as HTMLCanvasElement, rig, pick, hail);
  });
  afterEach(() => {
    release();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('plots on a tap, even when the fingertip rolls a little', () => {
    send('pointerdown', 100, 100, 1000);
    send('pointermove', 107, 105, 1040);
    send('pointerup', 107, 105, 1080);
    expect(pick).toHaveBeenCalledExactlyOnceWith(107, 105, false);
    expect(rig.orbit).not.toHaveBeenCalled();
  });

  it('forgets the speed of a hand whose view was sent elsewhere under it', () => {
    send('pointerdown', 100, 100, 1000);
    for (let i = 1; i <= 5; i++) send('pointermove', 100 + 10 * i, 100, 1000 + 8 * i);
    rig.sent++; // C or V
    send('pointermove', 150, 102, 1050);
    send('pointerup', 150, 102, 1060);
    expect(rig.fling.mock.lastCall![0]).toBeCloseTo(0);

    send('pointerdown', 100, 100, 2000);
    for (let i = 1; i <= 5; i++) send('pointermove', 100 + 10 * i, 100, 2000 + 8 * i);
    rig.sent++;
    send('pointerup', 150, 100, 2050);
    expect(rig.fling).toHaveBeenLastCalledWith(0, 0);
  });

  it('orbits on a drag, runs on after a flick and never plots', () => {
    send('pointerdown', 100, 100, 1000);
    for (let i = 1; i <= 6; i++) send('pointermove', 100 + 20 * i, 102, 1000 + 16 * i);
    send('pointerup', 220, 102, 1100);
    expect(pick).not.toHaveBeenCalled();
    const turned = rig.orbit.mock.calls.reduce((sum: number, [yaw]) => sum + (yaw as number), 0);
    expect(turned).toBeCloseTo(-0.6);
    const [yaw, tilt] = rig.fling.mock.calls[0]!;
    expect(yaw).toBeLessThan(-2);
    expect(tilt).toBe(0);
  });

  it('stands still when the hand stops before letting go', () => {
    send('pointerdown', 100, 100, 1000);
    for (let i = 1; i <= 6; i++) send('pointermove', 100 + 20 * i, 100, 1000 + 16 * i);
    send('pointerup', 220, 100, 1400);
    expect(rig.fling).toHaveBeenCalledExactlyOnceWith(0, 0);
  });

  it('looks up at once through the captain’s own eyes', () => {
    rig.freeLook = true;
    send('pointerdown', 100, 100, 1000);
    send('pointermove', 130, 110, 1016);
    rig.freeLook = false;
    expect(rig.orbit.mock.lastCall![1]).toBeCloseTo(10 * 0.0032);
  });

  it('tilts only once a drag clearly rises or falls', () => {
    send('pointerdown', 100, 100, 1000);
    send('pointermove', 130, 110, 1016);
    expect(rig.orbit.mock.lastCall![1]).toBe(0);
    send('pointermove', 132, 150, 1032);
    expect(rig.orbit.mock.lastCall![1]).toBeCloseTo(40 * 0.0032);
  });

  it('only stops the view when a tap lands on a glide', () => {
    rig.grab.mockReturnValueOnce(true);
    send('pointerdown', 100, 100, 1000);
    send('pointerup', 100, 100, 1050);
    expect(pick).not.toHaveBeenCalled();
  });

  it('asks about a ship on a long press and plots nothing', () => {
    send('pointerdown', 100, 100, 1000);
    vi.advanceTimersByTime(LONG_PRESS_MS + 1);
    expect(hail).toHaveBeenCalledExactlyOnceWith(100, 100, true);
    send('pointerup', 100, 100, 1600);
    expect(pick).not.toHaveBeenCalled();
  });

  it('zooms with two fingers without turning, plotting or asking', () => {
    send('pointerdown', 100, 100, 1000);
    send('pointerdown', 200, 100, 1010, { pointerId: 2, isPrimary: false });
    send('pointermove', 250, 100, 1030, { pointerId: 2, isPrimary: false });
    vi.advanceTimersByTime(LONG_PRESS_MS + 1);
    send('pointerup', 250, 100, 1700, { pointerId: 2, isPrimary: false });
    send('pointerup', 100, 100, 1710);
    expect(rig.pinchZoom).toHaveBeenCalledOnce();
    for (const other of [rig.orbit, rig.fling, pick, hail]) expect(other).not.toHaveBeenCalled();
  });
});
