import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';

// The glTF export flips V. See paint.py and the two-texel margins in shipyard.py.
export const linenEndV = 0.5;
const canvas = `
#ifdef ALBEDO
  vec2 sheet = (vAlbedoUV - .002) / vec2(.996, .496);
  vec2 du = dFdx(sheet), dv = dFdy(sheet);
  vec3 px = dFdx(vPositionW), py = dFdy(vPositionW);
  float footprint = max(length(du), length(dv));
  float detail = 1. - smoothstep(.012,.065,footprint);
  if (vAlbedoUV.y < ${linenEndV} && detail > 0.) {
    vec2 inset = min(sheet,1.-sheet);
    float edge = min(inset.x,inset.y);
    float belly = sin(3.14159*sheet.x)*sin(3.14159*sheet.y);
    float panel = 12.*sheet.x;
    float seam = abs(fract(panel+.5)-.5);
    float lap = 1.-smoothstep(.012,.067+footprint*3.,seam);
    float hem = 1.-smoothstep(.006,.026+footprint,edge);
    float reef = 1.-smoothstep(.006,.016+footprint,min(abs(sheet.y-.65),abs(sheet.y-.31)));
    float weight = min(1.,.52*lap+.79*hem+.48*reef);
    float side = sign(.5-sheet.x);
    float foot = 1.-sheet.y;
    float fan = 1.-smoothstep(.02,.58,inset.x+.56*foot);
    float crease = 13.*atan(foot+.04,inset.x+.02)+17.*inset.x-8.*foot;
    float tension = fan*sin(crease);
    float pinch = exp(-7.*sheet.y)*sin(panel*6.283185+2.7*sin(31.*sheet.x+8.*sheet.y));
    float fold = sin(6.283185*panel+.55*sin(sheet.y*10.+panel*.48));
    float high = 1.-smoothstep(.012,.036,footprint);
    float handed = sign(du.x*dv.y-du.y*dv.x);
    vec3 warp = px*dv.y-py*du.y;
    vec3 weft = py*du.x-px*dv.x;
    warp *= handed*inversesqrt(max(1.e-16,dot(warp,warp)));
    weft *= handed*inversesqrt(max(1.e-16,dot(weft,weft)));
    vec3 slope = warp*((.09*fold+.21*pinch)*high-.33*side*tension)+weft*(.21*tension+.08*reef);
    normalW = normalize(normalW+detail*slope);
    float tie = abs(fract(panel+.17*foot)-.525);
    float twine = 1.-smoothstep(.012,.036+footprint*4.,abs(tie-.035));
    float nettle = smoothstep(.642,.657,sheet.y)*(1.-smoothstep(.692,.71,sheet.y))*twine;
    float shade = 1.+.26*belly-.38*weight-.19*fan+.20*tension+(.045*fold+.17*pinch-.41*nettle)*high;
    surfaceAlbedo *= mix(vec3(1.),vec3(1.13,1.10,1.07)*shade,detail);
  }
#endif`;

export class CanvasMaterial extends MaterialPluginBase {
  constructor(material: PBRMaterial) {
    super(material, 'Sailcloth', 181, {}, true, true);
  }

  override getCustomCode(stage: string): Record<string, string> {
    if (stage !== 'fragment') return {};
    return {
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: canvas,
      ...Object.fromEntries(
        [0, 1, 2, 3].map((i) => [
          `CUSTOM_LIGHT${i}_COLOR`,
          `
        #if defined(DIRLIGHT${i}) && defined(ALBEDO)
        if (vAlbedoUV.y < ${linenEndV}) {
          vec3 toSun = -normalize(light${i}.vLightData.xyz);
          float back = max(0.,-dot(normalW,toSun));
          float grazing = 1.-smoothstep(.14,.72,toSun.y);
          float solar = smoothstep(.65,1.05,diffuse${i}.r/max(.001,diffuse${i}.b));
          vec3 warm = vec3(1.43,1.35,1.26) + vec3(1.1,.71,.35)*back*(1.+grazing);
          diffuse${i}.rgb *= mix(vec3(.74,.97,1.32),warm,solar);
        }
        #endif`,
        ]),
      ),
    };
  }
}
