import { clamp, type ShipPose, type ShipVisualSpec } from '@aos/contracts';

// The corners of the design waterplane bound a bilinear patch in the common
// 30 x 8 m loft. Keep the high-water marks on the wood as the hull lifts.
export class WetTimber {
  readonly marks = new Float32Array(4);
  detail = 0;
  private lastTime = -1;

  constructor(
    private readonly spec: ShipVisualSpec,
    private readonly verticalScale: number,
  ) {}

  reset(): void {
    if (this.lastTime >= 0) this.marks.fill(0);
    this.lastTime = -1;
  }

  update(pose: ShipPose | undefined, time: number, distance: number, steady: boolean) {
    // Fade out before even Low or traffic can draw LOD2.
    this.detail = clamp((100 - distance) / 40, 0, 1);
    if (!this.detail || steady || !pose) {
      // The quay uses its own sea datum. Moored and reduced-motion ships
      // retain a quiet finish centred on their local design waterline.
      this.reset();
      return;
    }

    // Project mean sea level back through the rendered pitch and roll.
    // This estimates immersion, not the instantaneous shape of each wave.
    const cp = Math.cos(pose.pitchRad);
    const scale = this.verticalScale / (cp * Math.cos(pose.rollRad));
    const centre = -pose.heaveM * scale;
    const side = 0.5 * this.spec.beamM * Math.sin(pose.rollRad) * cp * scale;
    const bow = -0.5 * this.spec.lengthM * Math.sin(pose.pitchRad) * scale;
    const retain = this.lastTime < 0 || time < this.lastTime ? 0 : Math.exp((this.lastTime - time) / 2.4);
    this.lastTime = time;
    for (let i = 0; i < 4; i++) {
      // Bound the estimate in heavy seas. Wet immediately, drain slowly.
      const level = clamp(centre + (i % 2 ? side : -side) + (i < 2 ? -bow : bow), -0.5, 0.85);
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
    vec2 station = clamp(.5 + vLoft.xz / vec2(8.,30.), 0., 1.);
    vec2 ends = mix(wetMarks.xz, wetMarks.yw, station.x);
    float line = mix(ends.x, ends.y, station.y);
    // The existing brushwork breaks the edge and the sheen along the grain.
    float tooth = clamp((metallicRoughness.g - .7) * 9., -.5, .5);
    float height = vLoft.y - line + .28 * tooth;
    float film = finishMotion.z * (1. - smoothstep(-.2,.95,height));
    surfaceAlbedo *= 1. - .32 * film;
    metallicRoughness.g = mix(metallicRoughness.g, .43 + .12 * tooth, film);
  }
#endif`;
