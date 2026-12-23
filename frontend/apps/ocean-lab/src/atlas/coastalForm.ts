import type { Vec2 } from '@aos/contracts';
import { bareGround, type surveyor } from './relief';

/**
 * The shape of the land in four nested squares round the patch, at 4, 8, 16 and 64 m a texel.
 * The mesh thins out with distance; this atlas keeps the valleys, ribs, ledges and woods of a far
 * hillside at a texel or two a pixel, for one lookup. Red and green hold the normal, blue the lie
 * of the ground (0 in the bed of a gully, 1 on a rib) and alpha the woods.
 */
export const formLevels = [4, 8, 16, 64] as const;
/** Texels along a level, and along the atlas that holds four of them. */
export const formSide = 512;
export const formAtlas = 2 * formSide;

const half = formSide / 2;
/** One texel of margin all round, for the slope of the outer ones. */
const span = formSide + 2;

interface Level {
  heights: Float32Array;
  cover: Uint8Array;
}

/** Keeps the levels of the last patch and works out only the ground that has come into view. */
export function landForm() {
  let last: { center: Vec2; key: unknown; levels: Level[] } | undefined;
  const ground = bareGround();

  /** `key` names the elevation behind `survey`: another one starts afresh. */
  return (center: Vec2, survey: ReturnType<typeof surveyor>, key: unknown) => {
    const pixels = new Uint8Array(4 * formAtlas * formAtlas);
    const from = last?.key === key ? last : undefined;
    const levels = formLevels.map((metres, index) => {
      const heights = new Float32Array(span * span),
        cover = new Uint8Array(2 * span * span);
      const old = from?.levels[index];
      const right = from ? (center.x - from.center.x) / metres : span,
        up = from ? (center.z - from.center.z) / metres : span;
      const kept = (i: number) => i >= 0 && i < span;
      const sets = metres > 16 ? 1 : 3;
      for (let j = 0; j < span; j++) {
        const z = center.z + (j - 1 - half) * metres;
        for (let i = 0; i < span; i++) {
          const n = j * span + i;
          if (old && kept(i + right) && kept(j + up)) {
            const o = (j + up) * span + i + right;
            heights[n] = old.heights[o]!;
            cover[2 * n] = old.cover[2 * o]!;
            cover[2 * n + 1] = old.cover[2 * o + 1]!;
            continue;
          }
          survey(center.x + (i - 1 - half) * metres, z, sets, ground);
          heights[n] = Math.max(-1, ground.height);
          cover[2 * n] = Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, ground.rib)));
          cover[2 * n + 1] = Math.round(255 * ground.wood);
        }
      }
      const left = (index % 2) * formSide,
        bottom = Math.floor(index / 2) * formSide;
      for (let j = 0; j < formSide; j++)
        for (let i = 0; i < formSide; i++) {
          const n = (j + 1) * span + i + 1,
            o = 4 * ((bottom + j) * formAtlas + left + i);
          const sx = (heights[n + 1]! - heights[n - 1]!) / (2 * metres),
            sz = (heights[n + span]! - heights[n - span]!) / (2 * metres);
          const unit = 1 / Math.sqrt(1 + sx * sx + sz * sz);
          pixels[o] = Math.round(127.5 - 127.5 * sx * unit);
          pixels[o + 1] = Math.round(127.5 - 127.5 * sz * unit);
          pixels[o + 2] = cover[2 * n]!;
          pixels[o + 3] = cover[2 * n + 1]!;
        }
      return { heights, cover };
    });
    last = { center: { ...center }, key, levels };
    return pixels;
  };
}

/** `form(local, eye)`: the normal, lie and woods at a point `local` metres from the middle of the
 * patch and `eye` metres from the camera. The finer level gives way to the next one gradually,
 * and always before a new patch could change it. Needs LAND_DETAIL: 0 on Low to 2 on High. */
export const landFormGlsl = `
vec4 formLevel(vec2 local,float metres,vec2 corner){
  vec2 cell=clamp(local/metres+${half}.5,vec2(1.),vec2(${formSide - 1}.));
  return textureLod(landForm,(cell+corner)/${formAtlas}.,0.);
}
vec4 form(vec2 local,float eye){
  float reach=max(eye,1.6*(max(abs(local.x),abs(local.y))-620.));
  #if LAND_DETAIL>1
    if(reach<330.) return formLevel(local,4.,vec2(0.));
    if(reach<430.) return mix(formLevel(local,4.,vec2(0.)),formLevel(local,8.,vec2(${formSide}.,0.)),(reach-330.)*.01);
    if(reach<1050.) return formLevel(local,8.,vec2(${formSide}.,0.));
    if(reach<1350.) return mix(formLevel(local,8.,vec2(${formSide}.,0.)),formLevel(local,16.,vec2(0.,${formSide}.)),(reach-1050.)/300.);
    if(reach<2700.) return formLevel(local,16.,vec2(0.,${formSide}.));
    if(reach<3300.) return mix(formLevel(local,16.,vec2(0.,${formSide}.)),formLevel(local,64.,vec2(${formSide}.)),(reach-2700.)/600.);
    return formLevel(local,64.,vec2(${formSide}.));
  #else
    // One lookup: a grain of pixels from either level takes the place of the blend.
    reach*=.9+.2*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    if(reach<380.) return formLevel(local,4.,vec2(0.));
    if(reach<1200.) return formLevel(local,8.,vec2(${formSide}.,0.));
    return reach<3000.?formLevel(local,16.,vec2(0.,${formSide}.)):formLevel(local,64.,vec2(${formSide}.));
  #endif
}`;
