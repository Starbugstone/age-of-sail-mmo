import type { Hit } from './chart';
export function chartMarker(hits: readonly Hit[], x: number, y: number) {
  return hits.find((hit) => {
    const dx = Math.abs(x - hit.x),
      dy = Math.abs(y - hit.y);
    return (hit.square ? Math.max(dx, dy) : Math.hypot(dx, dy)) <= hit.radius;
  })?.place;
}
