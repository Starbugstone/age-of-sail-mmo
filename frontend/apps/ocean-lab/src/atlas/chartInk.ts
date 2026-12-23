import manifest from '@shared/data/world/mediterranean/manifest.json';

export type Layer = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export const metresNorth = 111320;
export const metresEast = metresNorth * Math.cos((manifest.originLat * Math.PI) / 180);
export const engraverFont = "'Libre Caslon Text', Georgia, serif";
export const ink = '#3a2716';

/** A repeatable value from 0 to 1 for a cell of the world. */
export function noise(i: number, j: number) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
