import type { Vec2 } from '@aos/contracts';
import manifest from '@shared/data/world/mediterranean/manifest.json';

export const metresNorth = 111320;
export const metresEast = metresNorth * Math.cos((manifest.originLat * Math.PI) / 180);
export const atCoordinates = (lon: number, lat: number): Vec2 => ({
  x: (lon - manifest.originLon) * metresEast,
  z: (lat - manifest.originLat) * metresNorth,
});
export const engraverFont = "'Libre Caslon Text', Georgia, serif";

/** Name, longitude and latitude of its middle, width in degrees of longitude, tilt and bend in radians, pixels per degree at which it shows. */
type SeaName = [string, number, number, number, number, number, number, number];
const seas: readonly SeaName[] = [
  ['MEDITERRANEAN SEA', 27.1, 33.35, 10.2, 0.03, -0.3, 0, 70],
  ['BLACK SEA', 33.4, 43.1, 5.4, -0.04, 0.3, 0, 1e9],
  ['BALEARIC SEA', 5.6, 39.6, 5, -0.5, -0.35, 24, 1e9],
  ['TYRRHENIAN SEA', 12.1, 39.75, 4.2, -0.1, 0.5, 24, 1e9],
  ['ADRIATIC SEA', 16.05, 42.75, 4.4, 0.72, 0.18, 24, 1e9],
  ['IONIAN SEA', 18.6, 37.9, 2.7, 0.12, -0.3, 40, 1e9],
  ['AEGEAN SEA', 25, 38.75, 2.1, 1.05, 0.3, 40, 1e9],
  ['LEVANTINE SEA', 31, 33.4, 4.6, 0.02, -0.3, 70, 1e9],
  ['ALBORAN SEA', -3.1, 35.95, 2.5, -0.03, 0.2, 40, 1e9],
  ['LIGURIAN SEA', 8.75, 43.55, 1.9, -0.1, 0.4, 60, 1e9],
  ['SEA OF MARMARA', 28.2, 40.72, 1.5, 0, 0.12, 90, 1e9],
  ['GULF OF LION', 4.2, 42.75, 1.9, 0.1, 0.35, 60, 1e9],
  ['GULF OF SIRTE', 18.2, 31.7, 2.8, 0.05, -0.4, 40, 1e9],
  ['SEA OF CRETE', 25, 35.85, 1.9, 0, -0.1, 70, 1e9],
  ['LIBYAN SEA', 22.4, 33.1, 3, 0.1, -0.25, 70, 1e9],
  ['STRAIT OF SICILY', 11.6, 36.95, 1.6, 0.75, 0.15, 90, 1e9],
];

export interface Letter {
  char: string;
  x: number;
  y: number;
  angle: number;
}
export interface PlacedName {
  size: number;
  letters: Letter[];
}

/** The names of the seas at this scale, each letter set on its curve, in pixels from `project`. */
export function seaNames(
  pxPerM: number,
  project: (p: Vec2) => { x: number; y: number },
  width: number,
  height: number,
): PlacedName[] {
  const degree = pxPerM * metresEast;
  const out: PlacedName[] = [];
  for (const [name, lon, lat, across, tilt, bend, from, to] of seas) {
    if (degree < from || degree > to) continue;
    const span = Math.min(across * degree, 760);
    const gap = span / (name.length - 1);
    const size = Math.min(26, gap * 0.92);
    if (size < 8) continue;
    const { x, y } = project(atCoordinates(lon, lat));
    if (x + span < 0 || x - span > width || y + span < 0 || y - span > height) continue;
    const radius = span / bend;
    const letters = Array.from(name, (char, i) => {
      const t = i / (name.length - 1) - 0.5;
      const turn = t * bend;
      const u = radius * Math.sin(turn),
        v = radius * (1 - Math.cos(turn));
      return {
        char,
        x: x + u * Math.cos(tilt) - v * Math.sin(tilt),
        y: y + u * Math.sin(tilt) + v * Math.cos(tilt),
        angle: tilt + turn,
      };
    });
    out.push({ size, letters });
  }
  return out;
}
