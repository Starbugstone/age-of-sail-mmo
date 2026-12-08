import { clamp, type QualityPreset, type WindAssistMode, type WindState } from '@aos/contracts';

export const HATCH_GRID = 12;
export const windBudget = {
  low: { rain: 0, bow: 0, crest: 0, windrows: false },
  medium: { rain: 470, bow: 40, crest: 90, windrows: false },
  high: { rain: 750, bow: 70, crest: 160, windrows: true },
} as const satisfies Record<QualityPreset, { rain: number; bow: number; crest: number; windrows: boolean }>;

/** Five full-density bow plumes fit in the lab budget. Larger groups share the same index budget. */
export function bowQuads(quality: QualityPreset, sourceCount: number, index: number): number {
  const perBow = windBudget[quality].bow;
  if (sourceCount <= 5) return perBow;
  const total = 5 * perBow;
  return Math.floor(total / sourceCount) + Number(index < total % sourceCount);
}

// Lower bound of Beaufort 6 in m/s (contracts/math). Introduce the texture gently inside force 6.
export const spumeStrength = (speedMs: number) => (speedMs < 10.8 ? 0 : clamp(0.16 + (speedMs - 10.8) * 0.1, 0, 1));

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
  readonly chopUV = { x: 0, y: 0 };
  readonly shortUV = { x: 0, y: 0 };
  readonly laceUV = { x: 0, y: 0 };
  readonly hatchOffset = { x: 0, y: 0 };
  contrast = 0;
  private lastTime = 0;

  update(wind: WindState, seconds: number, reduced: boolean, assist: WindAssistMode) {
    this.down.x = -Math.sin(wind.fromRad);
    this.down.y = -Math.cos(wind.fromRad);
    const dt = Math.max(0, seconds - this.lastTime);
    this.lastTime = seconds;
    const travel = reduced ? 0 : dt * wind.speedMs * 0.42;
    this.x += this.down.x * travel;
    this.z += this.down.y * travel;
    this.patchOffset.x = this.x % 42;
    this.patchOffset.y = this.z % 42;
    const a = -(this.x * this.down.x + this.z * this.down.y),
      b = -(this.x * this.down.y - this.z * this.down.x);
    this.packetTravel += reduced
      ? 0
      : dt * Math.sqrt((9.81 * (17 + Math.min(1, wind.speedMs / 19) * 20)) / (2 * Math.PI));
    this.packetTravel %= 154;
    this.packetUV.x = -(this.packetTravel / 154) % 1;
    this.gustUV.x = (a * 0.00062) % 1;
    this.gustUV.y = (b * 0.00195) % 1;
    this.chopUV.x = ((0.79 * a - 0.49 * b) / 19.7) % 1;
    this.chopUV.y = ((0.49 * a + 0.79 * b) / 19.7) % 1;
    this.shortUV.x = ((0.74 * a - 0.66 * b) * 0.029) % 1;
    this.shortUV.y = ((0.38 * a + 0.91 * b) * 0.029) % 1;
    this.laceUV.x = (a * 0.055 * 0.58) % 1;
    this.laceUV.y = (b * 0.055 * 0.58) % 1;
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
