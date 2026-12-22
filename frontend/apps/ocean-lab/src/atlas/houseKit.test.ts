import { expect, it } from 'vitest';
import { Masonry } from '../port/masonry';
import type { Style } from '../port/district';
import { traditions, storeys, roof, lights, hasBay, oriel, columns } from './houseKit';
import { styles } from './townStyles';

function sample(style: Style, r: number) {
  const t = traditions[style],
    p = styles[style],
    m = new Masonry();
  const w = 10 * t.width,
    d = 9,
    y = storeys(t, 3) * 3.1 + 0.5;
  roof(m, t, p, p.plaster[0]!, p.tiles, w, d, y, r < p.flatRoof, r, 1, 0);
  m.place(0, -d / 2, 0, () => {
    if (hasBay(t, r)) oriel(m, t, p, p.plaster[0]!, w, 3.3, y, r, true);
    else lights(m, t, p, w, columns(t, 3), y - 2.7, true, true);
  });
  return Masonry.pack([m]).positions;
}
it('gives each tradition a distinct profile without relying on colour', () => {
  const shapes = new Set<string>();
  for (const style of Object.keys(traditions) as Style[]) {
    const samples = [0.12, 0.46, 0.81].map((r) => sample(style, r));
    shapes.add(samples.join('|'));
    for (const points of samples) {
      expect(points.every(Number.isFinite)).toBe(true);
      for (let i = 0; i < points.length; i += 3) {
        if (Math.abs(points[i]!) > 5.36 || points[i + 2]! < -5.8 || points[i + 2]! > 4.86)
          throw Error(style + ' exceeds its plot');
      }
    }
  }
  expect(shapes.size).toBe(16);
});

it('keeps roof fittings out of the middle distance and preserves the main roof profile', () => {
  for (const style of Object.keys(traditions) as Style[]) {
    const t = traditions[style],
      p = styles[style];
    for (const r of [0.12, 0.46, 0.81]) {
      const build = (lod: number) => {
        const m = new Masonry();
        roof(m, t, p, p.plaster[0]!, p.tiles, 9, 8, 7, r < p.flatRoof, r, 1, lod);
        return Masonry.pack([m]).positions;
      };
      const near = build(0),
        distant = build(1);
      expect(distant.length, style).toBeLessThanOrEqual(near.length);
      expect(distant.length / 12, style).toBeLessThanOrEqual(24);
      expect(distant.slice(0, 48)).toEqual(near.slice(0, 48));
    }
  }
});
