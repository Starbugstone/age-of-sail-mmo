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
import { oakCourses, oakStartV, WetTimber, wetTimber } from './wetTimber';

// The glTF export flips V. See paint.py and the two-texel margins in shipyard.py.
export const linenEndV = 0.5;
// sailmaker.py: turns of gasket round a furled sail.
const GASKETS = 6;
const canvas = `
#ifdef ALBEDO
  // Only the rig occupies the linen half of the atlas.
  #ifdef RIGGED
  if (vAlbedoUV.y < ${linenEndV}) {
    vec2 sheet = (vAlbedoUV - .002) / vec2(.996, .496);
    vec2 du = dFdx(sheet), dv = dFdy(sheet);
    vec3 px = dFdx(vPositionW), py = dFdy(vPositionW);
    float footprint = max(length(du), length(dv));
    float detail = 1. - smoothstep(.02,.1,footprint);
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
    float set = 1.-vFurl;
    float panel = 12.*sheet.x;
    float bolt = floor(panel+.5);
    float seam = abs(fract(panel+.5)-.5);
    // Two rows of stitching hold each lap. The bolt rope is sewn round the outside.
    float lap = 1.-smoothstep(.03,.055+footprint*8.,seam);
    float stitch = (1.-smoothstep(.0,.012+footprint*6.,abs(seam-.045)))*(.4+.6*step(.4,fract(sheet.y*90.)));
    float hem = 1.-smoothstep(.02,.034+footprint,edge);
    float rope = 1.-smoothstep(.006,.011+footprint,edge);
    float band = min(abs(sheet.y-.65),abs(sheet.y-.31));
    float reef = 1.-smoothstep(.011,.017+footprint,band);
    // Clews and head earings carry a triangle of extra cloth.
    float corner = 1.-smoothstep(.17,.185+footprint,inset.x+.8*inset.y);
    float side = sign(.5-sheet.x);
    float foot = 1.-sheet.y;
    float fan = 1.-smoothstep(.02,.5,inset.x+.56*foot);
    float crease = 9.*atan(foot+.04,inset.x+.02)+6.*inset.x;
    float tension = fan*sin(crease);
    float pinch = exp(-7.*sheet.y)*sin(panel*6.283185+2.7*sin(31.*sheet.x+8.*sheet.y));
    // Advance a travelling wrinkle from the luff with the same phase as the mesh.
    float ripple = 18.*sheet.y + 5.*sheet.x + 2.3*sin(6.*sheet.x+sheet.y);
    float billow = dot(finishMotion.xy,vec2(cos(ripple),sin(ripple)))*smoothstep(.05,.81,sheet.y);
    float fold = sin(6.283185*panel+.55*sin(sheet.y*10.+panel*.48)+1.4*billow);
    float flute = sin(3.14159*panel+.74*sin(7.*sheet.y)+2.*billow);
    float high = 1.-smoothstep(.012,.036,footprint);
    // A furled sail is one hard roll: long tucks along the yard, pulled in at each gasket.
    float turn = ${GASKETS}.*sheet.x;
    float gasket = vFurl*(1.-smoothstep(.05,.08+footprint*6.,abs(fract(turn)-.5)));
    float tuck = sin(sheet.y*41.+1.7*sin(turn*6.283185)+2.*sin(sheet.x*23.));
    float handed = sign(du.x*dv.y-du.y*dv.x);
    vec3 warp = px*dv.y-py*du.y;
    vec3 weft = py*du.x-px*dv.x;
    warp *= handed*inversesqrt(max(1.e-16,dot(warp,warp)));
    weft *= handed*inversesqrt(max(1.e-16,dot(weft,weft)));
    vec3 slope = warp*((.07*fold+.21*pinch+.2*lap*sign(fract(panel)-.5))*high-.17*side*tension+.1*flute)
      +weft*(.12*tension+.1*reef+.2*billow+.5*vFurl*tuck);
    normalW = normalize(normalW+detail*slope);
    float tie = abs(fract(panel+.17*foot)-.525);
    float twine = 1.-smoothstep(.012,.036+footprint*4.,abs(tie-.035));
    float nettle = (1.-smoothstep(.014,.032,abs(band-.014)))*twine*set;
    canvasThick = clamp(.3*lap+.85*hem+.5*reef+.55*corner+.6*nettle,0.,1.)*set + .92*vFurl;
    // No two bolts of flax bleach alike. Weather runs down from the yard, and the foot chafes brown.
    float bleach = fract(sin(bolt*17.31+2.7)*43.7)-.5;
    float mend = step(.93,fract(sin(dot(vec2(bolt,floor(sheet.y*9.)),vec2(12.99,78.23)))*437.5));
    float run = sin(sheet.x*61.+3.*sin(sheet.y*5.))*sin(sheet.x*23.+1.3);
    vec3 flax = vec3(1.2,1.165,1.1)*(1.+.13*bleach-.1*mend);
    flax *= mix(vec3(1.),vec3(.86,.77,.63),clamp(.6*fan*foot+.2*run*(1.-sheet.y)+.42*smoothstep(.72,1.,sheet.y),0.,1.));
    float shade = 1.-.2*canvasThick*set-.2*fan+.09*tension+.08*flute+.07*billow
      +(.03*fold+.16*pinch-.3*stitch-.3*nettle)*high-vFurl*(.2-.2*tuck);
    vec3 worn = flax*shade;
    worn = mix(worn,vec3(.5,.38,.25)*(.8+.35*sin((sheet.x+sheet.y)*620.)*high),max(rope,gasket)*.85);
    surfaceAlbedo *= mix(flax*(1.-.12*fan),worn,detail);
    if (sailMark.w > .5) surfaceAlbedo *= mix(markedSail(sheet),vec3(1.),.8*vFurl);
  } else if (flagField.w > .5 && vAlbedoUV.x < .5 && vAlbedoUV.y < .625) {
    vec2 at = vec2(vAlbedoUV.x*2., (.625-vAlbedoUV.y)*8.);
    surfaceAlbedo = flagDesign(at)*(.84+.16*sin(at.x*410.)*sin(at.y*250.));
  }
  #else
  bool oak = vAlbedoUV.y > ${oakStartV};
  if (oak) surfaceAlbedo *= vec3(1.12,1.03,.91)*timberTone;
  else if (hullPaint.w > 0. && vAlbedoUV.y > .625 && vAlbedoUV.y < .75 && vAlbedoUV.x > .25 && vAlbedoUV.x < .5)
    surfaceAlbedo = hullPaint.rgb*(.35+.65*clamp(dot(surfaceAlbedo,vec3(3.2)),0.,1.6));
  if (finishMotion.z > 0.) {
    vec3 px = dFdx(vLoft), py = dFdy(vLoft);
    float pixelM = max(length(px),length(py));
    float fine = finishMotion.z*(1.-smoothstep(.02,.09,pixelM));
    float steep = 1.-abs(normalW.y);
    // Broad weathering: silvered where sun and boots reach, dark and streaked down the sides.
    float cloud = sin(vLoft.z*1.13+1.9*sin(vLoft.y*.9))*sin(vLoft.y*1.7+vLoft.z*.37+vLoft.x*.8);
    float streak = sin(vLoft.z*7.3+.6*sin(vLoft.y*1.4))*sin(vLoft.z*2.9+1.1);
    surfaceAlbedo *= 1.+finishMotion.z*(.13*cloud+.12*steep*streak);
    if (oak) {
      float board = fract(${8 * oakCourses}.*vAlbedoUV.y);
      float ledge = min(board,1.-board);
      // Each plank is a shallow round with a caulked groove either side.
      vec2 rise = vec2(dFdx(vAlbedoUV.y),dFdy(vAlbedoUV.y));
      vec3 up = (dFdx(vPositionW)*rise.x+dFdy(vPositionW)*rise.y)*inversesqrt(max(1.e-14,dot(rise,rise)*pixelM*pixelM));
      float round = (board-.5)*(.25+1.5*(1.-smoothstep(.06,.2,ledge)));
      normalW = normalize(normalW+fine*.62*round*up);
      float grain = sin(25.*vAlbedoUV.x+2.6*sin(8.*vAlbedoUV.x+board*3.))*sin(board*31.+4.*sin(vLoft.z*1.7));
      float groove = 1.-smoothstep(.02,.11,ledge);
      surfaceAlbedo *= 1.+finishMotion.z*(.05+.14*grain-.5*groove);
      surfaceAlbedo = mix(surfaceAlbedo,vec3(dot(surfaceAlbedo,vec3(.42,.4,.3)))*vec3(1.06,1.,.9),.3*finishMotion.z*(1.-steep));
    } else if (vLoft.y < 5. && vAlbedoUV.y > .625 && vAlbedoUV.y < .75 && vAlbedoUV.x < .5) {
      // Paint and tar wear thin along the wales, down to the wood where the boats rub.
      float rub = sin(vLoft.z*2.7+1.9*sin(vLoft.y*3.1))*sin(vLoft.y*5.3+1.3*sin(vLoft.z*1.9));
      float scratch = sin(vLoft.y*47.+2.*sin(vLoft.z*1.3))*sin(vLoft.z*3.1+1.7*sin(vLoft.y*13.));
      surfaceAlbedo = mix(surfaceAlbedo,vec3(.17,.105,.055),finishMotion.z*.5*smoothstep(.45,1.3,rub+.55*fine*scratch));
    }
    if (steep > .4 && vLoft.y < 2.6) {
      // Salt dries in thin runs above the boot top. Weed and slime hold on below it.
      float tide = vLoft.y+.12*sin(vLoft.z*3.1)+.06*sin(vLoft.z*11.7);
      float runs = sin(vLoft.z*23.+2.*sin(vLoft.z*5.1)+.7*sin(vLoft.y*2.3))+.8*sin(vLoft.z*9.7+1.3);
      float salt = (1.-smoothstep(.5,2.3,tide+.4*sin(vLoft.z*6.3)))*smoothstep(.15,.5,tide)*smoothstep(.3,1.7,runs);
      float weed = 1.-smoothstep(-.05,.36,tide);
      surfaceAlbedo = mix(surfaceAlbedo,vec3(.4,.38,.33),.3*finishMotion.z*salt);
      surfaceAlbedo = mix(surfaceAlbedo,vec3(.045,.07,.03),.72*finishMotion.z*weed);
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
    this.timber = new WetTimber(spec, this.scale.y);
  }

  override prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh) {
    defines.STORM_REEF = mesh.isVerticesDataPresent('reefPosition');
    defines.RIGGED = defines.NUM_BONE_INFLUENCERS > 0 || !!defines.MORPHTARGETS;
  }

  private readonly scale;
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
