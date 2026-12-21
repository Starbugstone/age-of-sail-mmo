import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { clamp, type ShipVisualSpec } from '@aos/contracts';
import { hullDamage, loftScale } from './hullDamage';
import { bindSternLanterns, sternLanternGlsl, sternLanternUniforms, type SternLanterns } from './sternLanterns';
import { oakCourses, oakStartV, WetTimber, wetTimber } from './wetTimber';

// The glTF export flips V. See paint.py and the two-texel margins in shipyard.py.
export const linenEndV = 0.5;
const canvas = `
#ifdef ALBEDO
  // Only the rig occupies the linen half of the atlas.
  #if NUM_BONE_INFLUENCERS > 0 || defined(MORPHTARGETS)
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
    float billow = dot(finishMotion.xy,vec2(cos(ripple),sin(ripple)))*smoothstep(.05,.81,sheet.y);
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
  }
  #endif
  if (vAlbedoUV.y > ${oakStartV}) {
    // Keep the dry oak grade and caulk on each plank course of the original atlas band.
    float board=fract(${8 * oakCourses}.*vAlbedoUV.y);
    float seam=1.-smoothstep(.02,.13,min(board,1.-board));
    float grain=.5+.5*sin(25.*vAlbedoUV.x+2.6*sin(8.*vAlbedoUV.x+board));
    surfaceAlbedo *= vec3(1.19,1.09,.96) * (.86+.24*grain-.33*seam);
  }
#if NUM_BONE_INFLUENCERS == 0
  #ifdef SHIP_DETAIL
    // The distant hull fills the deck to the sheer and omits the hatches.
    // Use the common hull.py loft to filter deck light and paint across the
    // blend. Leave the rig, battle scars and single-model views untouched.
    if (shipCoverage.z > 0. && vLoft.y < 8.) {
      float s = vLoft.z / 15.;
      float sheer = 3.18 + 1.96 * pow(max(0.,-s),1.4) + .89 * max(0.,s) * max(0.,s);
      float height = vLoft.y - sheer;
      float top = smoothstep(-.58,.08,height + .6*normalW.y);
      float strake = smoothstep(-1.35,-1.,height) * (1.-smoothstep(-.56,-.30,height));
      vec3 oak = mix(vec3(.135,.070,.035), vec3(.073,.075,.075), strake);
      vec3 wood = mix(oak, vec3(.29,.25,.175), top);
      float soften = shipCoverage.z * (1.-smoothstep(5.,8.,vLoft.y));
      surfaceAlbedo = mix(surfaceAlbedo, wood, soften * (.8+.12*top));
      float lift = top * soften * smoothstep(-1.,-.82,normalW.y);
      normalW = normalize(normalW + vec3(0.,1.65,0.) * lift);
    }
  #endif
  if (battleWear > 0.) {
    float pixelM = max(length(dFdx(vLoft)), length(dFdy(vLoft)));
    if (vLoft.y < 6.5) surfaceAlbedo = batteredTimber(surfaceAlbedo, battleWear, pixelM);
  }
#endif
#endif`;

// The lamps rise continuously through twilight and heavy cloud. Ease the sky
// and key down early enough for a storm (lamp level 0.74), retaining moonlit detail.
export function timberLight(lampLevel: number) {
  const daylight = 1 - clamp(lampLevel, 0, 1);
  return 0.18 + 0.82 * daylight * daylight;
}

export class CanvasMaterial extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    spec: ShipVisualSpec,
    private readonly redOchre = false,
    private readonly dye: readonly [number, number, number] = [1, 1, 1],
    private readonly stern?: SternLanterns,
  ) {
    super(material, 'Sailcloth', 181, { RED_OCHRE_SAILS: false, STORM_REEF: false }, true, true);
    this.scale = loftScale(spec);
    this.timber = new WetTimber(spec, this.scale.y);
  }

  override prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh) {
    defines.STORM_REEF = mesh.isVerticesDataPresent('reefPosition');
    // Babylon caches programs by defines. Only the raider's rig needs a
    // separate variant, even when the player sails the same trader model.
    defines.RED_OCHRE_SAILS = this.redOchre && (defines.NUM_BONE_INFLUENCERS > 0 || !!defines.MORPHTARGETS);
  }

  private readonly scale;
  reef = 0;
  override getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh) {
    if (mesh.isVerticesDataPresent('reefPosition')) attributes.push('reefPosition');
  }
  damage = 0;
  timberLight = 1;
  luffSin = 0;
  luffCos = 0;
  readonly timber: WetTimber;
  override getUniforms() {
    return {
      ubo: [
        { name: 'reefAmount', size: 1, type: 'float' },
        { name: 'loftScale', size: 3, type: 'vec3' },
        { name: 'battleWear', size: 1, type: 'float' },
        { name: 'finishMotion', size: 4, type: 'vec4' },
        { name: 'sailDye', size: 3, type: 'vec3' },
        { name: 'timberLight', size: 1, type: 'float' },
        { name: 'wetMarks', size: 4, type: 'vec4' },
        ...sternLanternUniforms.ubo,
      ],
      vertex: 'uniform vec3 loftScale; uniform float reefAmount;',
      fragment:
        'uniform float battleWear, timberLight; uniform vec4 finishMotion; uniform vec3 sailDye; uniform vec4 wetMarks;' +
        sternLanternUniforms.fragment,
    };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.updateFloat('reefAmount', this.reef);
    buffer.updateFloat3('loftScale', this.scale.x, this.scale.y, this.scale.z);
    buffer.updateFloat('battleWear', this.damage);
    buffer.updateFloat4('finishMotion', this.luffSin, this.luffCos, this.timber.detail, this.timber.sampleWeight);
    buffer.updateFloat3('sailDye', ...this.dye);
    buffer.updateFloat('timberLight', this.timberLight);
    const marks = this.timber.marks;
    if (this.timber.detail) buffer.updateFloat4('wetMarks', marks[0]!, marks[1]!, marks[2]!, marks[3]!);
    bindSternLanterns(buffer, this.stern);
  }

  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: `varying vec3 vLoft;
#ifdef STORM_REEF
attribute vec4 reefPosition;
#endif`,
        CUSTOM_VERTEX_UPDATE_POSITION: `
#ifdef STORM_REEF
  positionUpdated = mix(positionUpdated, reefPosition.xyz, reefAmount * reefPosition.w);
#endif`,
        CUSTOM_VERTEX_MAIN_BEGIN: 'vLoft = position * loftScale;',
      };
    return {
      // Both stern lamps share one brightness. Skip their PBR lighting work in
      // daylight without relinking the whole ship at dusk. Babylon expands
      // lightFragment before the material plugins run. Match the pair as a
      // unit so any upstream change falls back to the original lighting.
      [String.raw`!s!#ifdef LIGHT2\s+#if defined\(SHADOWONLY\).*?(?=aggShadow=aggShadow/numLights;)`]: `
#if defined(POINTLIGHT2) && defined(POINTLIGHT3) && !defined(SHADOW2) && !defined(SHADOW3) && !defined(LIGHT4)
  bool litStern = light2.vLightDiffuse.r > 0. || light3.vLightDiffuse.r > 0.;
  if (litStern) {
#endif
$0
#if defined(POINTLIGHT2) && defined(POINTLIGHT3) && !defined(SHADOW2) && !defined(SHADOW3) && !defined(LIGHT4)
  } else {
    aggShadow += 2.;
    numLights += 2.;
  }
#endif`,
      CUSTOM_FRAGMENT_DEFINITIONS: hullDamage + sternLanternGlsl.definitions,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: canvas,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: wetTimber,
      // Babylon adds transmitted light after multiplying by albedo. Dye both
      // diffuse contributions together, leaving highlights and fog untinted.
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `${sternLanternGlsl.apply(linenEndV)}
#if defined(ALBEDO) && (NUM_BONE_INFLUENCERS > 0 || defined(MORPHTARGETS))
if (vAlbedoUV.y < ${linenEndV}) {
  finalDiffuse *= sailDye;
  #ifdef RED_OCHRE_SAILS
  // Let the atlas weave, worn folds and darker repairs show through the dye
  // even where most of the light comes from behind the cloth.
  float faded = clamp(surfaceAlbedo.r, 0., 1.);
  finalDiffuse *= mix(vec3(.47,.055,.038), vec3(.81,.148,.094), faded);
  #endif
}
#endif`,
      ...Object.fromEntries(
        [0, 1, 2, 3].map((i) => [
          `CUSTOM_LIGHT${i}_COLOR`,
          `
        #if (defined(DIRLIGHT${i}) || defined(HEMILIGHT${i})) && NUM_BONE_INFLUENCERS == 0 && !defined(MORPHTARGETS)
          // Rigid hull and deck only. Leave the stern point lights at full strength.
          diffuse${i}.rgb *= timberLight;
        #elif defined(DIRLIGHT${i}) && defined(ALBEDO) && (NUM_BONE_INFLUENCERS > 0 || defined(MORPHTARGETS))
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
