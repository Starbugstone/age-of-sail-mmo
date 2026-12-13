/** Elevation below which the opaque sea covers the seabed. The water material
 * still reads the complete height field for wave travel, shoals and surf. */
export const lowestVisibleBedM = -4;

/** The selector uses cell centres. Finish morphing before the earliest possible
 * batch swap, even at the far corner of an eighth-tile selection cell. */
export function terrainBands(size: number, detail: number) {
  const guard = (size * Math.SQRT2) / 16 + 1;
  return [1.65 * size * detail, 4 * size * detail, 8 * size].map((limit, i) => ({
    limit2: limit * limit,
    morphEnd: i === 2 ? 0 : limit - guard,
  }));
}

// Applied to terrain vertices and to the roots of everything growing on that tile.
export const patchMorphGLSL = `
float patchMorph(vec2 origin,float endM){
  vec2 d=max(abs(landFocus.xy-origin-landFocus.z*.5)-landFocus.z*.5,vec2(0.));
  return endM>0.?smoothstep(endM-landFocus.z*.43,endM,length(d)):0.;
}`;

// Stable screen-space coverage keeps the depth buffer opaque. Where two levels
// overlap, their masks partition the same pixels, including in the reflection.
export const discardOutsideBand = `
if(rangeMask.x>0. || rangeMask.y<1.){
  float sampleRank=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  if(sampleRank<rangeMask.x || sampleRank>=rangeMask.y) discard;
}`;

export function fadeIn(distance: number, end: number) {
  const u = Math.min(1, Math.max(0, (distance / end - 0.8) * 5));
  return u * u * (3 - 2 * u);
}

/** Individual, repeatable retirement distances break up rows of vegetation.
 * Positive splits draw the detailed mesh, negative splits its complement.
 * Zero keeps a coarse fallback when the near budget is already full. */
export function propRange(type: number, scale: number, rank: number, detail: number) {
  const olive = type === 4,
    scrub = type === 2;
  if (rank > detail || (detail < 0.7 && (olive || scale < 0.73))) return;
  let limit = 2050;
  if (olive) limit = rank > 0.32 ? 570 : 1100;
  else if (scale < 0.73) limit = 520;
  else if (rank > (scrub ? 0.1 : 0.49)) limit = 800;
  else if (rank > (scrub ? 0.025 : 0.23)) limit = 1300;
  const end = limit * detail * (1 - 0.12 * rank);
  const split = (olive ? (detail >= 1 ? 340 : 305) : 230 * detail) * (1 - 0.14 * rank);
  return { split, end };
}

/** Sort once on a selector change. Reserve both slots during a handoff.
 * At capacity the nearest objects win and excess detail falls back to coarse. */
export function visitVisible<T extends { d: number; split: number }>(
  stand: T[],
  limits: readonly [number, number],
  guard: number,
  visit: (p: T, fine: boolean, coarse: boolean) => void,
) {
  stand.sort((a, b) => a.d - b.d);
  let near = 0,
    far = 0;
  for (const p of stand) {
    const fine = p.d < p.split + guard && near < limits[0];
    const coarse = !fine || p.d > 0.7 * p.split - guard;
    if (coarse && far >= limits[1]) break;
    if (fine) near++;
    if (coarse) far++;
    visit(p, fine, coarse);
  }
}

export interface SceneryView {
  x: number;
  z: number;
  east: number;
  north: number;
  sinHalf: number;
  cosHalf: number;
  margin: number;
}

export function viewDistance(x: number, z: number, view: SceneryView) {
  const dx = x - view.x,
    dz = z - view.z;
  const forward = dx * view.east + dz * view.north;
  const side = Math.abs(dx * view.north - dz * view.east);
  return forward < -view.margin || side * view.cosHalf - forward * view.sinHalf > view.margin
    ? Infinity
    : dx * dx + dz * dz;
}
