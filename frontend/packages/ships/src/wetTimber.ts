import { clamp, type ShipPose, type ShipVisualSpec } from '@aos/contracts';

// The corners of the design waterplane bound a bilinear patch in the common
// 30 x 8 m loft. Keep the high-water marks on the wood as the hull lifts.
export class WetTimber {
  readonly marks = new Float32Array(4);
  private readonly peaks = new Float32Array(4);
  sampled = false;
  detail = 0;
  private lastTime = -1;

  constructor(
    private readonly spec: ShipVisualSpec,
    private readonly verticalScale: number,
  ) {}

  reset(): void {
    this.sampled = false;
    if (this.lastTime >= 0) this.marks.fill(0);
    this.lastTime = -1;
  }

  update(
    pose: ShipPose | undefined,
    time: number,
    distance: number,
    steady: boolean,
    waterHeightsM?: readonly number[],
  ) {
    // Fade out before even Low or traffic can draw LOD2.
    this.detail = clamp((100 - distance) / 40, 0, 1);
    if (!this.detail || steady || !pose) {
      // The quay uses its own sea datum. Moored and reduced-motion ships
      // retain a quiet finish centred on their local design waterline.
      this.reset();
      return;
    }

    const cp = Math.cos(pose.pitchRad),
      sp = Math.sin(pose.pitchRad);
    const cr = Math.cos(pose.rollRad),
      sr = Math.sin(pose.rollRad);
    const points = this.spec.buoyancyPoints;
    this.sampled = !!waterHeightsM?.length && waterHeightsM.length === points.length;
    if (this.sampled && waterHeightsM) {
      // Buoyancy samples on the navigational heading. Undo the visual yaw,
      // pitch and roll as in hullWater, including any last-minute impact.
      const yaw = pose.waveYawRad ?? 0,
        c = Math.cos(yaw),
        s = Math.sin(yaw);
      this.peaks.fill(-Infinity);
      for (let i = 0; i < points.length; i++) {
        const { x, z } = points[i]!;
        const lateral = x * c - z * s,
          along = z * c + x * s;
        const raised = (waterHeightsM[i]! - pose.heaveM) * cp - along * sp;
        const level = (raised * cr + lateral * sr) * this.verticalScale;
        // A crest at either station wets this quarter of the hull.
        const corner = (z > 0 ? 2 : 0) + (x > 0 ? 1 : 0);
        this.peaks[corner] = Math.max(this.peaks[corner]!, level);
      }
    } else {
      // Project mean sea level through the rendered pose for unsampled ships.
      const scale = this.verticalScale / (cp * cr);
      const centre = -pose.heaveM * scale;
      const side = 0.5 * this.spec.beamM * sr * cp * scale;
      const bow = -0.5 * this.spec.lengthM * sp * scale;
      for (let i = 0; i < 4; i++) this.peaks[i] = centre + (i % 2 ? side : -side) + (i < 2 ? -bow : bow);
    }
    const retain = this.lastTime < 0 || time < this.lastTime ? 0 : Math.exp((this.lastTime - time) / 2.4);
    this.lastTime = time;
    for (let i = 0; i < 4; i++) {
      // Bound the estimate in heavy seas. Wet immediately, drain slowly.
      const level = clamp(this.peaks[i]!, -0.5, 0.85);
      this.marks[i] = level + Math.max(0, this.marks[i]! - level) * retain;
    }
  }
}

export const oakStartV = 0.875;

// Babylon provides the painted roughness here, before evaluating the BRDF.
// Only the rigid hull's oak swatch can take on a water film.
export const wetTimber = `
#if defined(ALBEDO) && NUM_BONE_INFLUENCERS == 0 && !defined(MORPHTARGETS)
  if (finishMotion.z > 0. && vLoft.y < 2. && vAlbedoUV.y > ${oakStartV}) {
    // Sampled marks sit inboard at the shoulders. Keep the lee rail
    // independent of its opposite until the hull really narrows.
    float sampled = finishMotion.w;
    vec2 station = clamp(.5 + vLoft.xz / mix(vec2(8.,30.), vec2(5.,19.), sampled), 0., 1.);
    vec2 ends = mix(wetMarks.xz, wetMarks.yw, station.x);
    float line = mix(ends.x, ends.y, station.y);
    // The existing brushwork breaks the edge and the sheen along the grain.
    float tooth = clamp((metallicRoughness.g - .7) * 9., -.5, .5);
    float height = vLoft.y - line + (.28 + .24 * sampled) * tooth;
    float film = finishMotion.z * (1. - smoothstep(-.2 + .34 * sampled,.95 + .17 * sampled,height));
    surfaceAlbedo *= 1. - (.32 + .32 * sampled) * film;
    metallicRoughness.g = mix(metallicRoughness.g, .43 - .1 * sampled + .12 * tooth, film);
  }
#endif`;
