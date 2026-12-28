import type { Vec2 } from '@aos/contracts';
import { clearStreet, validPortPosition, type StreetPlan } from './paths';

export type Promenade = readonly [number, number, number, number];

export function promenades(streets: StreetPlan): Promenade[] {
  const routes: { track: Promenade; length: number; middle: Vec2 }[] = [];
  // People may arrive on either side of the gangway during a visit. Keep foot traffic clear from the start.
  const clear = (p: Vec2) =>
    (p.z > 1.3 || Math.abs(p.x) > 4) &&
    validPortPosition(p, streets) &&
    streets.stops.every((stop) => Math.hypot(p.x - stop.x, p.z - stop.z) > 2.2);
  function scan(horizontal: boolean, at: number) {
    const point = (n: number) => (horizontal ? { x: n, z: at } : { x: at, z: n });
    const limit = horizontal ? 30 : 25;
    let start = horizontal ? -30 : -3;
    for (let i = start; i <= limit; i++) {
      if (i < limit && clear(point(i))) continue;
      if (i - start >= 7) {
        const a = point(start),
          b = point(i - 1);
        if (clearStreet(a, b, streets))
          routes.push({ track: [a.x, a.z, b.x, b.z], length: i - start - 1, middle: point((start + i - 1) / 2) });
      }
      start = i + 1;
    }
  }
  for (let z = -2; z <= 24; z += 1.5) scan(true, z);
  for (let x = -29; x <= 29; x += 1.5) scan(false, x);
  const choices: typeof routes = [];
  for (const route of routes.sort((a, b) => b.length - a.length)) {
    const { x, z } = route.middle;
    if (choices.some(({ middle: p }) => Math.hypot(p.x - x, p.z - z) < 3)) continue;
    choices.push(route);
    if (choices.length === 17) break;
  }
  return choices.map((c) => c.track);
}
