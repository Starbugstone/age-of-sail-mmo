import { METRES_PER_NM, type ChartPlace, type Vec2 } from '@aos/contracts';

export function waypointTitle(pos: Vec2, places: ReadonlyArray<ChartPlace>): string {
  let nearest = 100;
  let title = 'Waypoint';
  for (const place of places) {
    const distance = Math.hypot(pos.x - place.pos.x, pos.z - place.pos.z);
    if (distance < nearest) {
      nearest = distance;
      title = place.name;
    }
  }
  return title;
}

export function nauticalDistance(distanceM: number): string {
  return `${(distanceM / METRES_PER_NM).toFixed(2)} nm`;
}
