import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { clamp, type ShipVisualSpec } from '@aos/contracts';
import { hullDamage, loftScale } from './hullDamage';
import { bindLivery, liveryGlsl, liveryUniforms, type Livery } from './livery';
import { rigShade, rigShadeUniforms, type RigShade } from './rigShade';
import { shipLampGlsl, shipLampUniforms, type ShipLamps } from './shipLamps';
import { GASKETS, RELIEF, surfaceMaps, WEAR, WEATHER, type SurfaceMaps } from './surfaceMaps';
import { oakCourses, oakStartV, WetTimber, wetTimber } from './wetTimber';

// The glTF export flips V. See paint.py and the two-texel margins in shipyard.py.
export const linenEndV = 0.5;
const canvas = `
#ifdef ALBEDO
  // Only the rig occupies the linen half of the atlas.
  #ifdef RIGGED
  if (vAlbedoUV.y < ${linenEndV}) {
    vec2 sheet = (vAlbedoUV - .002) / vec2(.996, .496);
    vec2 du = dFdx(sheet), dv = dFdy(sheet);
    vec3 px = dFdx(vPositionW), py = dFdy(vPositionW);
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
    vec4 wear = texture2D(clothWear,sheet), relief = texture2D(clothRelief,sheet);
    float tuck = relief.z*2.-1.;
    // Advance a travelling wrinkle from the luff with the same phase as the mesh.
    float ripple = 18.*sheet.y + 5.*sheet.x + 2.3*sin(6.*sheet.x+sheet.y);
    float billow = dot(finishMotion.xy,vec2(cos(ripple),sin(ripple)))*smoothstep(.05,.81,sheet.y);
    float handed = sign(du.x*dv.y-du.y*dv.x);
    vec3 warp = px*dv.y-py*du.y;
    vec3 weft = py*du.x-px*dv.x;
    warp *= handed*inversesqrt(max(1.e-16,dot(warp,warp)));
    weft *= handed*inversesqrt(max(1.e-16,dot(weft,weft)));
    vec2 slope = (relief.xy-.5)*${(1 / RELIEF).toFixed(4)};
    normalW = normalize(normalW+warp*slope.x+weft*(slope.y+.2*billow+.5*vFurl*tuck));
    canvasThick = wear.a*(1.-vFurl)+.92*vFurl;
    surfaceAlbedo *= wear.rgb*${(1 / WEAR).toFixed(4)}*(1.+.07*billow-vFurl*(.2-.2*tuck));
    if (vFurl > 0.) {
      float gasket = vFurl*(1.-smoothstep(.05,.08+6.*max(length(du),length(dv)),abs(fract(${GASKETS}.*sheet.x)-.5)));
      surfaceAlbedo *= mix(vec3(1.),vec3(.4,.31,.21),gasket*.85);
    }
    if (sailMark.w > .5) surfaceAlbedo *= mix(markedSail(sheet),vec3(1.),.8*vFurl);
  } else if (flagField.w > .5 && vAlbedoUV.x < .5 && vAlbedoUV.y < .625) {
    vec2 at = vec2(vAlbedoUV.x*2., (.625-vAlbedoUV.y)*8.);
    surfaceAlbedo = flagDesign(at)*(.84+.16*sin(at.x*410.)*sin(at.y*250.));
  }
  #else
  bool oak = vAlbedoUV.y > ${oakStartV};
  if (oak) surfaceAlbedo *= vec3(1.12,1.03,.91)*timberTone;
  // Scrubbed deck boards, oiled to honey.
  else if (vAlbedoUV.y > ${oakStartV - 0.0625}) surfaceAlbedo *= vec3(.93,.74,.52)*mix(vec3(1.),timberTone,.6);
  else if (hullPaint.w > 0. && vAlbedoUV.y > .625 && vAlbedoUV.y < .75 && vAlbedoUV.x > .25 && vAlbedoUV.x < .5)
    surfaceAlbedo = hullPaint.rgb*(.35+.65*clamp(dot(surfaceAlbedo,vec3(3.2)),0.,1.6));
  if (finishMotion.z > 0.) {
    vec3 px = dFdx(vLoft), py = dFdy(vLoft);
    float pixelM = max(length(px),length(py));
    float fine = finishMotion.z*(1.-smoothstep(.02,.09,pixelM));
    float steep = 1.-abs(normalW.y);
    vec4 worn = texture2D(weather,(vLoft.zy-vec2(${WEATHER.z}.,${WEATHER.y}.))/vec2(${WEATHER.lengthM}.,${WEATHER.heightM}.));
    vec2 patina = worn.rg*2.-1.;
    surfaceAlbedo *= 1.+finishMotion.z*(.13*patina.x+.12*steep*patina.y);
    if (oak) {
      float board = fract(${8 * oakCourses}.*vAlbedoUV.y);
      float ledge = min(board,1.-board);
      // Each plank is a shallow round with a caulked groove either side.
      vec2 rise = vec2(dFdx(vAlbedoUV.y),dFdy(vAlbedoUV.y));
      vec3 up = (dFdx(vPositionW)*rise.x+dFdy(vPositionW)*rise.y)*inversesqrt(max(1.e-14,dot(rise,rise)*pixelM*pixelM));
      float round = (board-.5)*(.25+1.5*(1.-smoothstep(.06,.2,ledge)));
      normalW = normalize(normalW+fine*.62*round*up);
      float grain = sin(25.*vAlbedoUV.x+3.*patina.x+board*6.)*sin(board*31.+4.*patina.y);
      float groove = 1.-smoothstep(.02,.11,ledge);
      surfaceAlbedo *= 1.+finishMotion.z*(.05+.14*grain-.5*groove);
      surfaceAlbedo = mix(surfaceAlbedo,vec3(dot(surfaceAlbedo,vec3(.42,.4,.3)))*vec3(1.06,1.,.9),.3*finishMotion.z*(1.-steep));
    } else if (vLoft.y < 5. && vAlbedoUV.y > .625 && vAlbedoUV.y < .75 && vAlbedoUV.x < .5) {
      surfaceAlbedo = mix(surfaceAlbedo,vec3(.17,.105,.055),finishMotion.z*.5*worn.a);
    }
    if (steep > .4 && vLoft.y < 2.6) {
      float tide = worn.b*2.-1.;
      surfaceAlbedo = mix(surfaceAlbedo,vec3(.4,.38,.33),.3*finishMotion.z*max(0.,tide));
      surfaceAlbedo = mix(surfaceAlbedo,vec3(.045,.07,.03),.72*finishMotion.z*max(0.,-tide));
    }
  }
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
      vec3 oak = mix(vec3(.135,.070,.035)*timberTone, hullPaint.w > 0. ? .85*hullPaint.rgb : vec3(.073,.075,.075), strake);
      oak = mix(oak, vec3(.03,.042,.022), 1.-smoothstep(.1,.5,vLoft.y));
      vec3 wood = mix(oak, vec3(.29,.25,.175)*mix(vec3(1.),timberTone,.6), top);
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
    private readonly root: TransformNode,
    private readonly lamps: ShipLamps,
    private readonly shade: RigShade,
    private readonly livery: Livery = {},
  ) {
    super(material, 'Sailcloth', 181, { RIGGED: false, STORM_REEF: false }, true, true);
    this.scale = loftScale(spec);
    this.maps = surfaceMaps(root.getScene());
    this.timber = new WetTimber(spec, this.scale.y);
  }

  override prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh) {
    defines.STORM_REEF = mesh.isVerticesDataPresent('reefPosition');
    defines.RIGGED = defines.NUM_BONE_INFLUENCERS > 0 || !!defines.MORPHTARGETS;
    // Light shines through canvas, never through planks. Flax and hemp are too rough to gleam.
    if (defines.RIGGED) defines.SPECULARTERM = false;
    else defines.SUBSURFACE = defines.SS_TRANSLUCENCY = false;
  }

  private readonly scale;
  private readonly maps: SurfaceMaps;
  gather = 0;
  reef = 0;
  override getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh) {
    if (mesh.isVerticesDataPresent('reefPosition')) attributes.push('reefPosition');
  }
  damage = 0;
  timberLight = 1;
  luffSin = 0;
  luffCos = 0;
  /** World metres at the truck, then how far loose lines swing and their clock. */
  readonly whip = new Float32Array(4);
  readonly timber: WetTimber;
  override getUniforms() {
    return {
      ubo: [
        { name: 'canvasTrim', size: 2, type: 'vec2' },
        { name: 'loftScale', size: 3, type: 'vec3' },
        { name: 'shipAt', size: 3, type: 'vec3' },
        { name: 'rigWhip', size: 4, type: 'vec4' },
        { name: 'battleWear', size: 1, type: 'float' },
        { name: 'finishMotion', size: 4, type: 'vec4' },
        { name: 'timberLight', size: 1, type: 'float' },
        { name: 'wetMarks', size: 4, type: 'vec4' },
        ...liveryUniforms.ubo,
        ...rigShadeUniforms.ubo,
        ...shipLampUniforms.ubo,
      ],
      vertex: 'uniform vec3 loftScale, shipAt; uniform vec2 canvasTrim; uniform vec4 rigWhip;',
      fragment:
        'uniform float battleWear, timberLight; uniform vec3 shipAt; uniform vec4 finishMotion, wetMarks;' +
        liveryUniforms.fragment +
        rigShadeUniforms.fragment +
        shipLampUniforms.fragment,
    };
  }
  override getSamplers(samplers: string[]) {
    samplers.push('rigVeil', 'clothWear', 'clothRelief', 'weather');
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.updateFloat2('canvasTrim', this.gather, this.reef);
    buffer.updateFloat3('loftScale', this.scale.x, this.scale.y, this.scale.z);
    const { x, y, z } = this.root.position;
    buffer.updateFloat3('shipAt', x, y, z);
    buffer.updateFloat4('rigWhip', this.whip[0]!, this.whip[1]!, this.whip[2]!, this.whip[3]!);
    buffer.updateFloat('battleWear', this.damage);
    buffer.updateFloat4('finishMotion', this.luffSin, this.luffCos, this.timber.detail, this.timber.sampleWeight);
    buffer.updateFloat('timberLight', this.timberLight);
    const marks = this.timber.marks;
    if (this.timber.detail) buffer.updateFloat4('wetMarks', marks[0]!, marks[1]!, marks[2]!, marks[3]!);
    bindLivery(buffer, this.livery);
    this.shade.bind(buffer);
    buffer.setTexture('clothWear', this.maps.wear);
    buffer.setTexture('clothRelief', this.maps.relief);
    buffer.setTexture('weather', this.maps.weather);
    this.lamps.bind(buffer);
  }

  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: `varying vec3 vLoft;
#ifdef RIGGED
varying float vFurl;
#endif
#ifdef STORM_REEF
attribute vec4 reefPosition;
#endif`,
        CUSTOM_VERTEX_UPDATE_POSITION: `
#ifdef RIGGED
  vFurl = canvasTrim.x;
#endif
#ifdef STORM_REEF
  positionUpdated = mix(positionUpdated, reefPosition.xyz, canvasTrim.y * reefPosition.w);
  vFurl = max(vFurl, canvasTrim.y * reefPosition.w);
#endif`,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
  float aloft = max(0., (worldPos.y - shipAt.y) * loftScale.y - 4.) * .05;
  worldPos.xz += rigWhip.xy * aloft * aloft;
#ifdef VERTEXCOLOR
  // Loose line carries its freedom in the alpha the shipwright leaves over.
  float along = dot(position, vec3(.37, .23, .41));
  worldPos.xz += (1. - color.a) * rigWhip.z * vec2(sin(rigWhip.w + along), .7 * sin(1.31 * rigWhip.w - along));
#endif
  vPositionW = worldPos.xyz;`,
        CUSTOM_VERTEX_MAIN_BEGIN: 'vLoft = position * loftScale;',
        CUSTOM_VERTEX_MAIN_END: `
#ifdef VERTEXCOLOR
  vColor.a = 1.;
#endif`,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
float canvasThick = 0.;
uniform sampler2D clothWear, clothRelief, weather;
#ifdef RIGGED
varying float vFurl;
#endif
${hullDamage}${liveryGlsl}${rigShade}${shipLampGlsl.definitions}`,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: canvas,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: wetTimber,
      // Babylon adds transmitted light after multiplying by albedo. Dye both
      // diffuse contributions together, leaving highlights and fog untinted.
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
float lampThrough = 0.;
#if defined(ALBEDO) && defined(RIGGED)
if (vAlbedoUV.y < ${linenEndV}) lampThrough = .55 * (1. - .7 * canvasThick);
#endif
${shipLampGlsl.apply('lampThrough')}
#if defined(ALBEDO) && defined(RIGGED)
// Let the atlas weave, worn folds and darker repairs show through the dye
// even where most of the light comes from behind the cloth.
if (vAlbedoUV.y < ${linenEndV}) finalDiffuse *= mix(foldDye, sailDye, clamp(surfaceAlbedo.r, 0., 1.));
#endif`,
      ...Object.fromEntries(
        [0, 1].map((i) => [
          `CUSTOM_LIGHT${i}_COLOR`,
          `
        #if defined(DIRLIGHT${i}) && !defined(SHADOW${i})
          diffuse${i}.rgb *= rigShade(vPositionW - shipAt);
        #endif
        #if (defined(DIRLIGHT${i}) || defined(HEMILIGHT${i})) && !defined(RIGGED)
          // Rigid hull and deck only. Her own lamps keep their full strength.
          diffuse${i}.rgb *= timberLight;
        #elif defined(DIRLIGHT${i}) && defined(ALBEDO)
        if (vAlbedoUV.y < ${linenEndV}) {
          vec3 toSun = -normalize(light${i}.vLightData.xyz);
          float back = max(0.,-dot(normalW,toSun))*(1.-.62*canvasThick);
          float grazing = 1.-smoothstep(.14,.72,toSun.y);
          float solar = smoothstep(.65,1.05,diffuse${i}.r/max(.001,diffuse${i}.b));
          vec3 warm = vec3(1.43,1.35,1.26) + vec3(1.5,.93,.42)*back*(1.+grazing);
          diffuse${i}.rgb *= mix(vec3(.74,.97,1.32),warm,solar);
        }
        #endif`,
        ]),
      ),
    };
  }
}
