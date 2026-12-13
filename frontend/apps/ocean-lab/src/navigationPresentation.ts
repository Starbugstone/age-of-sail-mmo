import { METRES_PER_NM, type ChartPlace, type Vec2 } from '@aos/contracts';

export type Tack = 'port' | 'starboard';

/** Wind from starboard is positive. Keep the last tack head to wind or near a dead run. */
export function currentTack(previous: Tack | null, signedWindAngle: number, inIrons: boolean): Tack | null {
  const deadRun = Math.abs(signedWindAngle) >= Math.PI - (3 * Math.PI) / 180;
  if (inIrons || deadRun) return previous;
  return signedWindAngle > 0 ? 'starboard' : 'port';
}

export function waypointTitle(pos: Vec2, places: ReadonlyArray<Pick<ChartPlace, 'name' | 'pos'>>): string {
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
