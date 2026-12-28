import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { drawInset, questSpot, type ShipMark } from './chart';

// The package's index also brings its .vue parts, which only the app's build reads.
vi.mock('@aos/ui', () => ({
  worldToCanvas: (p: Point, { center, spanM }: { center: Point; spanM: number }, w: number, h: number) => ({
    x: w / 2 + ((p.x - center.x) * w) / spanM,
    y: h / 2 - ((p.z - center.z) * w) / spanM,
  }),
}));
type Point = { x: number; z: number };

const size = 200;
const calls: [name: string, ...args: unknown[]][] = [];
/** A 2D context that notes what is asked of it, and hands out blank pixels. */
function fakeCanvas() {
  const canvas = {
    width: 0,
    height: 0,
    clientWidth: size,
    clientHeight: size,
    getBoundingClientRect: () => ({ width: size, height: size }),
    getContext: () => ctx,
  };
  const pixels = (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
  const own: Record<string, unknown> = { canvas };
  const ctx: unknown = new Proxy(own, {
    get: (_, name: string) =>
      own[name] ??
      ((...args: unknown[]) => {
        calls.push([name, ...args]);
        if (name === 'getImageData') return pixels(args[2] as number, args[3] as number);
        if (name === 'createImageData') return pixels(args[0] as number, args[1] as number);
        if (name === 'measureText') return { width: 10 };
        return undefined;
      }),
  });
  return canvas as unknown as HTMLCanvasElement;
}
const at = (name: string, x: number, y: number) =>
  calls.some(([called, a, b]) => called === name && Math.abs(Number(a) - x) < 0.01 && Math.abs(Number(b) - y) < 0.01);

const pos = { x: -227000, z: 827000 };
const view = { center: pos, spanM: 4000, rotationRad: 0 };
const ship: ShipMark = {
  pos,
  headingRad: 0.4,
  utcMs: Date.UTC(2026, 5, 1, 12),
  target: { x: pos.x + 1000, z: pos.z },
  contacts: [
    { x: pos.x - 1000, z: pos.z, name: 'Santa Rita' },
    { x: pos.x, z: pos.z + 1000, name: 'Falcon', passage: { faction: 'Pirates' } },
    { x: pos.x + 100, z: pos.z, name: 'Alongside' },
  ],
};

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('HTMLCanvasElement', class {});
  vi.stubGlobal('document', { createElement: fakeCanvas });
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
      closePath() {}
      rect() {}
      addPath() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

it('draws the ship, her course and the ships in sight on the small chart', () => {
  drawInset(fakeCanvas(), view, ship);
  expect(at('arc', 50, 100)).toBe(true); // the merchant, 1000 m west
  expect(at('moveTo', 100, 50 - 5.5)).toBe(true); // the pirate's red triangle, north
  expect(at('arc', 105, 100)).toBe(false); // too near to show beside the ship
  expect(at('arc', 150, 100)).toBe(true); // the stop, east
  expect(at('translate', 100, 100)).toBe(true); // the ship herself
});

it('draws again only when something on it moved', () => {
  const canvas = fakeCanvas();
  drawInset(canvas, view, ship);
  calls.length = 0;
  drawInset(canvas, view, { ...ship });
  expect(calls).toEqual([]);
  drawInset(canvas, view, { ...ship, contacts: [{ x: pos.x - 500, z: pos.z, name: 'Santa Rita' }] });
  expect(at('arc', 75, 100)).toBe(true);
});

it('keeps the sign of a far quest inside the brass, on its bearing', () => {
  for (const [x, y] of [
    [9000, 9000],
    [-9000, 400],
    [85, -9000],
  ] as const) {
    const round = questSpot({ x, y }, 170, 170, true);
    expect(Math.hypot(round.x - 85, round.y - 85) + 8).toBeLessThan(85);
    expect(Math.atan2(round.y - 85, round.x - 85)).toBeCloseTo(Math.atan2(y - 85, x - 85));
    const square = questSpot({ x, y }, 300, 120, false);
    expect(square.x >= 8 && square.x <= 292 && square.y >= 8 && square.y <= 112).toBe(true);
  }
  expect(questSpot({ x: 90, y: 60 }, 170, 170, true)).toEqual({ x: 90, y: 60 });
});
