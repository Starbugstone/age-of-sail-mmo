import { BEAUFORT_MIN_MS, clamp, type QualityPreset, type WindAssistMode, type WindState } from '@aos/contracts';

export const HATCH_GRID = 12;
export const packetTileM = 154;
export const swellTileM = 391;
// Both copies of wind-chop travel at the deep-water phase speed of the
// middle band baked at 6.3 cycles per tile in bake_sea.py.
const middleBandSpeedMs = (tileM: number) => Math.sqrt((9.81 * tileM) / (6.3 * 2 * Math.PI));
export const chopTileM = 19.7;
export const rippleTileM = 4.65;
// One tile of the foam web. High shears a second copy across it at twice this size.
export const laceTileM = 6.2;
// Spent foam follows the surface drift, about a tenth of the travel of the gusts.
const laceDriftFraction = 0.1;
const rippleSpeedMs = middleBandSpeedMs(rippleTileM);
const crossX = 0.79,
  crossY = 0.49;
const chopRate = middleBandSpeedMs(chopTileM) / (chopTileM * Math.hypot(crossX, crossY));
export const windBudget = {
  low: { rain: 0, bow: 80, crest: 0, windrows: false },
  medium: { rain: 600, bow: 160, crest: 320, windrows: false },
  high: { rain: 1400, bow: 640, crest: 960, windrows: true },
} as const satisfies Record<QualityPreset, { rain: number; bow: number; crest: number; windrows: boolean }>;

/** Five full-density bow plumes fit in the lab budget. Larger groups share the same index budget. */
export function bowQuads(quality: QualityPreset, sourceCount: number, index: number): number {
  const perBow = windBudget[quality].bow;
  if (sourceCount <= 5) return perBow;
  const total = 5 * perBow;
  return Math.floor(total / sourceCount) + Number(index < total % sourceCount);
}

// Lower bound of Beaufort 6 in m/s (contracts/math). Introduce the texture gently inside force 6.
export function spumeStrength(speedMs: number): number {
  const start = BEAUFORT_MIN_MS[6];
  if (speedMs < start) return 0;
  const t = clamp((speedMs - start) / (BEAUFORT_MIN_MS[12] - start), 0, 1);
  return 0.001 + 0.999 * t * (2 - t);
}

/** Local breakers shed small splashes before the wind can carry spindrift. */
export function crestSpray(breaking: number, speedMs: number) {
  const spill = clamp((breaking - 0.1) / 0.9, 0, 1);
  return spill + 0.6 * spumeStrength(speedMs) * spill * (1 - spill);
}

/** Integrate translation in world metres. A gust changes velocity without moving an existing
 * patch across the sea. Use simulation time so pause and fixed-step captures agree. */
export class SurfaceWind {
  readonly down = { x: 0, y: 0 };
  readonly patchOffset = { x: 0, y: 0 };
  // Keep the integrated displacement in doubles. Upload each repeating texture
  // layer in its own tile space so a wrap is an exact whole tile at any heading.
  private x = 0;
  private z = 0;
  readonly gustUV = { x: 0, y: 0 };
  readonly packetUV = { x: 0, y: 0 };
  private packetTravel = 0;
  private fetchM = 0;
  readonly pivot = { x: 0, y: 0 };
  readonly chopUV = { x: 0, y: 0 };
  rippleDrift = 0;
  readonly shortUV = { x: 0, y: 0 };
  readonly laceUV = { x: 0, y: 0 };
  readonly hatchOffset = { x: 0, y: 0 };
  contrast = 0;
  private lastTime = 0;

  update(wind: WindState, seconds: number, reduced: boolean, assist: WindAssistMode, focusX = 0, focusZ = 0) {
    // When the wind veers, rotate detail about the ship. Rotating about
    // chart zero would drag the sea across a distant ship at hundreds of m/s.
    const east = this.down.x,
      north = this.down.y;
    this.down.x = -Math.sin(wind.fromRad);
    this.down.y = -Math.cos(wind.fromRad);
    if (east !== 0 || north !== 0) {
      this.pivot.x += focusX * (east - this.down.x) + focusZ * (north - this.down.y);
      this.pivot.y += focusX * (north - this.down.y) - focusZ * (east - this.down.x);
    }
    const dt = Math.max(0, seconds - this.lastTime);
    this.lastTime = seconds;
    const travel = reduced ? 0 : dt * wind.speedMs * 0.42;
    this.x += this.down.x * travel;
    this.z += this.down.y * travel;
    this.patchOffset.x = this.x % 42;
    this.patchOffset.y = this.z % 42;
    this.fetchM += travel;
    const a = -this.fetchM;
    this.packetTravel += reduced
      ? 0
      : dt * Math.sqrt((9.81 * (17 + Math.min(1, wind.speedMs / 19) * 20)) / (2 * Math.PI));
    this.packetUV.x = -(this.packetTravel / packetTileM) % 1;
    this.packetUV.y = -((this.packetTravel * Math.sqrt(swellTileM / packetTileM)) / swellTileM) % 1;
    this.gustUV.x = (a * 0.00062) % 1;

    if (!reduced) {
      this.chopUV.x = (this.chopUV.x - dt * chopRate * crossX) % 1;
      this.chopUV.y = (this.chopUV.y - dt * chopRate * crossY) % 1;
      this.rippleDrift = (this.rippleDrift - (dt * rippleSpeedMs) / rippleTileM) % 1;
    }
    this.shortUV.x = (0.74 * a * 0.029) % 1;
    this.shortUV.y = (0.38 * a * 0.029) % 1;
    // The coarser web repeats once for every two tiles of the fine foam.
    this.laceUV.x = ((a * laceDriftFraction) / laceTileM) % 2;

    if (assist === 'animated') {
      this.hatchOffset.x += this.down.x * travel;
      this.hatchOffset.y += this.down.y * travel;
    }
    this.contrast =
      clamp(wind.speedMs / 3, 0, 1) *
      clamp(0.55 + wind.speedMs * 0.045, 0, 1.15) *
      (wind.gust ?? 1) *
      (reduced ? 0.62 : 1);
  }
}
