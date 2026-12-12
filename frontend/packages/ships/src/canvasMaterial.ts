import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { ShipVisualSpec } from '@aos/contracts';
import { hullDamage, loftScale } from './hullDamage';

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
    // Keep ragged edges attached to the sail as it fills and reefs.
    if (battleWear > .08) {
      vec2 cell = sheet * vec2(7., 4.);
      vec2 seed = floor(cell);
      float scar = fract(sin(dot(seed,vec2(12.71,42.57)))*407.3);
      vec2 hole = fract(cell)-.5 + .13*sin(seed.yx*6.67);
      float rip = length(hole*vec2(1.33,.87)) + .07*sin(sheet.y*173.) + .045*sin(sheet.x*283.);
      float tear = (scar - 1. + battleWear*.36)*1.6;
      if (tear > 0.) {
        if (rip < tear) discard;
        surfaceAlbedo *= .42+.58*smoothstep(tear,tear+.13,rip);
      }
    }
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
    // Advance a travelling wrinkle from the luff with the same phase as the mesh.
    float ripple = 18.*sheet.y + 5.*sheet.x + 2.3*sin(6.*sheet.x+sheet.y);
    float billow = dot(clothMotion.xy,vec2(cos(ripple),sin(ripple)))*smoothstep(.05,.81,sheet.y);
    float fold = sin(6.283185*panel+.55*sin(sheet.y*10.+panel*.48)+1.4*billow);
    float flute = sin(3.14159*panel+.74*sin(7.*sheet.y)+2.*billow);
    float high = 1.-smoothstep(.012,.036,footprint);
    float handed = sign(du.x*dv.y-du.y*dv.x);
    vec3 warp = px*dv.y-py*du.y;
    vec3 weft = py*du.x-px*dv.x;
    warp *= handed*inversesqrt(max(1.e-16,dot(warp,warp)));
    weft *= handed*inversesqrt(max(1.e-16,dot(weft,weft)));
    vec3 slope = warp*((.09*fold+.21*pinch)*high-.33*side*tension)+weft*(.21*tension+.08*reef+.36*billow)+warp*.072*flute;
    normalW = normalize(normalW+detail*slope);
    float tie = abs(fract(panel+.17*foot)-.525);
    float twine = 1.-smoothstep(.012,.036+footprint*4.,abs(tie-.035));
    float nettle = smoothstep(.642,.657,sheet.y)*(1.-smoothstep(.692,.71,sheet.y))*twine;
    float shade = .91+.39*belly-.42*weight-.22*fan+.22*tension+.10*flute+.23*billow+(.045*fold+.17*pinch-.41*nettle)*high;
    surfaceAlbedo *= mix(vec3(1.),vec3(1.13,1.10,1.07)*shade,detail);
  } else if(vAlbedoUV.y>.875) {
    // Oak strakes darken in the splash zone. Reflected skylight moves across the wet planks.
    float y=vPositionW.y;
    float phase=dot(vPositionW.xz,vec2(.93,.68));
    float wash=sin(phase+clothMotion.z*1.7)+.55*sin(phase*2.7-clothMotion.z*2.2);
    float wet=1.-smoothstep(.04,1.56,y-.17*wash);
    float board=fract(8.*vAlbedoUV.y);
    float seam=1.-smoothstep(.02,.13,min(board,1.-board));
    float grain=.5+.5*sin(25.*vAlbedoUV.x+2.6*sin(8.*vAlbedoUV.x+board));
    surfaceAlbedo*=mix(vec3(1.19,1.09,.96),vec3(.39,.48,.54),wet)
                   *(.86+.24*grain-.33*seam);
    float sheen=smoothstep(.63,1.43,wash)*wet*(1.-abs(normalW.y));
    surfaceAlbedo+=vec3(.019,.066,.071)*sheen;
  }
#if NUM_BONE_INFLUENCERS == 0
  if (battleWear > 0. && vLoft.y < 6.5)
    surfaceAlbedo = batteredTimber(surfaceAlbedo, battleWear);
#endif
#endif`;

export class CanvasMaterial extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    spec: ShipVisualSpec,
    private readonly redOchre = false,
  ) {
    super(material, 'Sailcloth', 181, {}, true, true);
    this.scale = loftScale(spec);
  }

  private readonly scale;
  damage = 0;
  luffSin = 0;
  luffCos = 0;
  time = 0;
  override getUniforms() {
    return {
      ubo: [
        { name: 'loftScale', size: 3, type: 'vec3' },
        { name: 'battleWear', size: 1, type: 'float' },
        { name: 'clothMotion', size: 3, type: 'vec3' },
      ],
      vertex: 'uniform vec3 loftScale;',
      fragment: 'uniform float battleWear; uniform vec3 clothMotion;',
    };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.updateFloat3('loftScale', this.scale.x, this.scale.y, this.scale.z);
    buffer.updateFloat('battleWear', this.damage);
    buffer.updateFloat3('clothMotion', this.luffSin, this.luffCos, this.time);
  }

  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying vec3 vLoft;',
        CUSTOM_VERTEX_MAIN_BEGIN: 'vLoft = position * loftScale;',
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: hullDamage,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: this.redOchre
        ? canvas +
          `
#ifdef ALBEDO
if (vAlbedoUV.y < ${linenEndV}) surfaceAlbedo *= vec3(.73,.135,.078);
#endif
`
        : canvas,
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
