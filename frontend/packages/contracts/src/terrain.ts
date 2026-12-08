/** Height inside a unit terrain cell split along the south-west to north-east diagonal. */
export function terrainCellHeight(sw: number, se: number, nw: number, ne: number, x: number, z: number): number {
  return x >= z ? (1 - x) * sw + (x - z) * se + z * ne : (1 - z) * sw + (z - x) * nw + x * ne;
}
