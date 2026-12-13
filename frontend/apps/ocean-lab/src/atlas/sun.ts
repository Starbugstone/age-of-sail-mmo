import { solarPosition } from '../../../../../tools/weather/solar.mjs';
import type { Vec2 } from '@aos/contracts';
import manifest from '@shared/data/world/mediterranean/manifest.json';

const north = 111320;
const east = north * Math.cos((manifest.originLat * Math.PI) / 180);
export const coordinates = (p: Vec2) => ({
  lat: manifest.originLat + p.z / north,
  lon: manifest.originLon + p.x / east,
});

export function sunlight(utcMs: number, pos: Vec2, localNorth = 0) {
  const { lat, lon } = coordinates(pos);
  const sun = solarPosition(utcMs, lat, lon);
  const c = Math.cos(localNorth),
    s = Math.sin(localNorth);
  return { ...sun, x: c * sun.x - s * sun.z, z: s * sun.x + c * sun.z };
}
export function skyPhase(elevationDeg: number) {
  return elevationDeg >= 0 ? 'Daylight' : elevationDeg >= -6 ? 'Twilight' : 'Night';
}
