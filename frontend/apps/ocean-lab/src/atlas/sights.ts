import type { Vec2 } from '@aos/contracts';
import type { LabelBox } from './chart';
import type { OutpostNews } from './outpostStores';
import { pointOfInterestLabels, pointsOfInterest, type PointOfInterest } from './pointsOfInterest';

/** Beyond this width the marks would only hide the ports they belong to. */
export const sightSpanM = 700_000;
/** From here in, a mark carries its name when there is room for it. */
const namedSpanM = 90_000;
const half = 12;

export interface SightMark {
  place: PointOfInterest;
  x: number;
  y: number;
  title: string;
  name: string;
  /** What the captain knows of the needs of a place that takes provisions. */
  needs?: OutpostNews;
}

/**
 * The named lights, forts and ruins to draw on the chart: each on its place, or just beside it when a
 * port's name or mark is there. Lighthouses are placed first. A mark with no room waits for a closer look.
 */
export function sightMarks(
  spanM: number,
  w: number,
  h: number,
  project: (p: Vec2) => { x: number; y: number },
  labels: readonly LabelBox[] = [],
  chosen?: string,
  needs?: (id: string) => OutpostNews | undefined,
): SightMark[] {
  if (!w || !h || spanM > sightSpanM) return [];
  const taken: LabelBox[] = [...labels];
  const box = (x: number, y: number, right = half): LabelBox => ({
    l: x - half,
    r: x + right,
    t: y - half,
    b: y + half,
  });
  const free = (a: LabelBox) => !taken.some((b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t);
  const rank = (p: PointOfInterest) => (p.id === chosen ? 0 : p.kind === 'lighthouse' ? 1 : 2);
  const marks: SightMark[] = [];
  for (const place of [...pointsOfInterest].sort((a, b) => rank(a) - rank(b))) {
    const at = project(place.pos);
    if (at.x < half || at.y < half || at.x > w - half || at.y > h - half) continue;
    const spot = [
      [0, 0],
      [0, -24],
      [24, 0],
      [-24, 0],
      [0, 24],
    ]
      .map(([dx, dy]) => ({ x: at.x + dx!, y: at.y + dy! }))
      .find(({ x, y }) => free(box(x, y)));
    if (!spot && place.id !== chosen) continue;
    const { x, y } = spot ?? at;
    const wide = box(x, y, half + 8 + place.name.length * 7);
    const named = spanM <= namedSpanM && wide.r < w && free(wide);
    taken.push(named ? wide : box(x, y));
    const news = needs?.(place.id);
    marks.push({
      place,
      x,
      y,
      ...(news ? { needs: news } : {}),
      title: [place.name, pointOfInterestLabels[place.kind], news?.short].filter(Boolean).join(' · '),
      name: named ? place.name : '',
    });
  }
  return marks;
}
