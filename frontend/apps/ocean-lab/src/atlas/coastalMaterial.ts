import { Constants } from '@babylonjs/core/Engines/constants';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { EnvironmentSystem, QualityPreset, Vec2 } from '@aos/contracts';
import { landCloudShadow } from '@aos/ocean';
import { canopySheet, paintCanopies, paintFields, paintShingle } from './coastalPaint';
import { contactSize } from './coastalCover';
import { formAtlas, landFormGlsl } from './coastalForm';
import { horizon, radius } from './coastalMesh';
import { countryAt, springGreen, type Country } from './coastalRegions';
import { distance, ports } from './geography';
import { steepCover, steepCoverGlsl, terraceTowns } from './steepCover';

// StandardMaterial clamps its lighting sum before applying the pigment. A soft
// shoulder retains the difference between sunlight on a slope and on a flat.
export const shoulder = `
  vec3 illumination = 1.77 * diffuseBase / (1.43 + diffuseBase);
  color.rgb = baseColor.rgb * illumination;
`;

/** The air between the eye and the coast: a veil that thickens over three ranges, a little
 * more over low ground, tinted from sky blue to the horizon colour with distance. Fragment
 * arithmetic only: it reads no texture and needs no uniform of its own. Everything that
 * stands on the coast uses this one snippet, so a town fades exactly like the slope behind it. */
export const veil = `
  #ifdef FOG
  float airDistance = distance(vEyePosition.xyz,vPositionW);
  float veil = .17*smoothstep(220.,1650.,airDistance)
             + .30*smoothstep(750.,5100.,airDistance)
             + .15*smoothstep(2700.,9000.,airDistance);
  float marine=smoothstep(900.,6200.,airDistance)*(1.-smoothstep(25.,590.,vPositionW.y));
  veil+=.11*marine;
  vec3 skylight = mix(vFogColor*vec3(.60,.76,1.06),vFogColor*vec3(.90,.96,1.02),smoothstep(2600.,12500.,airDistance));
  color.rgb = mix(color.rgb,skylight,veil);
  #endif
`;
const atmosphere = shoulder + veil;

// Extremely distant geometry must cease obscuring the cloud deck, including
// when the existing weather system shortens the visible range in rain.
export const mist = `
  #ifdef FOG
  float extinction = smoothstep(.015,.14,fog) * (1.-smoothstep(11200.,13500.,airDistance));
  if (extinction<1.){
    float grain = fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    if(grain>=extinction) discard;
  }
  #endif
`;

const skyline = `
        vec2 bearing=landSun.xz;
        float east=bearing.x>=0.?ridge.x:ridge.y;
        float north=bearing.y>=0.?ridge.z:ridge.w;
        float blocker=dot(vec2(east,north),bearing*bearing)/max(.01,length(bearing));
        ridgeLight.x=landSun.w*smoothstep(-.10,.14,blocker-landSun.y)*smoothstep(.025,.20,blocker);
        ridgeLight.y=dot(min(ridge,vec4(1.)),vec4(.25));
`;

/** Colours of the country around the captain, in the order the shader reads them. */
const tints = ['pale', 'deep', 'vein', 'straw', 'sage', 'wood', 'sand'] as const;
const tintName = (key: string) => 'land' + key[0]!.toUpperCase() + key.slice(1);

/**
 * The rock face. One sheet of beds and joints is projected along the chart axis that the face
 * looks down, or from above on a level shelf, at two sizes: ledges as tall as a mast and the
 * blocks inside them. The seam between the projections follows the broken ground, so neither sheet is stretched or
 * blended. Height drives the beds, so they run level round a headland.
 */
const rockFace = `
struct Rock { vec3 colour; vec3 normal; float light; };
float grade(float y){ return fract(sin(y*12.9898)*43758.5453); }
float strata(float y){ float i=floor(y),f=y-i; return mix(grade(i),grade(i+1.),f*f*(3.-2.*f)); }
// right and down are the steps in metres to the next pixel, taken outside any branch. Only High
// pays for a slanted footprint: the others take the mip level of a square one.
#if LAND_DETAIL>1
  #define footprint(sheet,uv,dx,dy,texelM) textureGrad(sheet,uv,dx,dy)
  #define ground(sheet,uv,texelM) texture2D(sheet,uv)
#else
  #define footprint(sheet,uv,dx,dy,texelM) textureLod(sheet,uv,pixelLod-log2(texelM))
  #define ground(sheet,uv,texelM) textureLod(sheet,uv,pixelLod-log2(texelM))
#endif
Rock rockFace(vec2 p,float altitude,vec3 right,vec3 down,float pixelLod,vec3 n,vec4 broad,float wander,float close){
  float across=n.x*n.x/max(.0001,n.x*n.x+n.z*n.z);
  bool east=across+.5*(wander-.5)>.5;
  bool shelf=n.y+.12*(wander-.5)>.87;
  if(shelf) east=false;
  float along=east?p.y:p.x;
  float dip=9.*p.x-14.*p.y;
  vec2 big=vec2(along*41.,shelf?p.y*54.:altitude/152.+dip)+.028*broad.gb;
  vec2 bigX=vec2((east?right.z:right.x)/200.,(shelf?right.z:right.y)/152.),bigY=vec2((east?down.z:down.x)/200.,(shelf?down.z:down.y)/152.);
  vec4 ledges=footprint(cliff,big,bigX,bigY,.34);
  vec4 blocks=vec4(.6,.86,.5,.5);
  if(close>.01){
    vec2 small=vec2(along*211.,shelf?p.y*264.:altitude/31.+5.*dip)+.05*broad.gb+.31*floor(4.*ledges.r);
    blocks=mix(blocks,footprint(cliff,small,bigX*5.,bigY*5.,.068),close);
  }
  Rock rock;
  float bed=altitude/23.+11.*dip+1.7*broad.g+.8*ledges.r;
  float layer=strata(bed);
  float tone=.62*ledges.r+.5*blocks.r+.26*(layer-.5)+.34*(broad.b-.5)-.02;
  rock.light=ledges.g*mix(1.,blocks.g,.85);
  rock.colour=mix(landDeep.rgb,landPale.rgb,clamp(tone,0.,1.));
  float vein=smoothstep(.55,.82,strata(bed*.61+31.))*landPale.a+.3*smoothstep(.62,.9,broad.g);
  rock.colour=mix(rock.colour,landVein.rgb*(.55+.75*tone),.8*clamp(vein,0.,1.));
  // Bounced light keeps the joints warm, and sun bleaches the ledges.
  rock.colour=max(vec3(0.),mix(vec3(dot(rock.colour,vec3(.3,.59,.11))),rock.colour,1.14));
  rock.colour*=mix(vec3(.40,.34,.31),vec3(1.16,1.13,1.08),rock.light);
  vec2 relief=1.5*(ledges.ba-.5)+1.75*(blocks.ba-.5);
  vec3 side=east?vec3(0.,0.,1.):vec3(1.,0.,0.);
  side=normalize(side-n*dot(side,n));
  vec3 up=shelf?vec3(0.,0.,1.):normalize(vec3(0.,1.,0.)-n*n.y+vec3(0.,.001,0.));
  rock.normal=normalize(n-side*relief.x-up*relief.y);
  return rock;
}
`;

class Ground extends MaterialPluginBase {
  detail = 1;
  center: Vec2 = { x: 0, z: 0 };
  towns = Matrix.Zero();
  /** The middle of the patch that the relief atlas was drawn for, and how much of it shows. */
  form = { center: { x: 0, z: 0 } as Vec2, share: 0 };
  country: Country | undefined;
  /** 0 in late summer, 1 after the winter rain. */
  green = 0.3;
  constructor(
    material: StandardMaterial,
    private readonly origin: Vec2,
    private readonly light: EnvironmentSystem,
    private readonly earth: Texture,
    private readonly cliff: Texture,
    private readonly farms: Texture,
    private readonly scree: Texture,
    private readonly contacts: RawTexture,
    private readonly forms: RawTexture,
  ) {
    super(material, 'Mediterranean limestone and cultivation', 301, { MED_GROUND: true, LAND_DETAIL: 1 }, true, true);
  }
  // Each preset has its own program: what it leaves out costs it no registers either.
  override prepareDefines(defines: MaterialDefines) {
    defines.LAND_DETAIL = this.detail;
  }
  override getAttributes(names: string[]) {
    names.push('ridge', 'sink');
  }
  override getSamplers(names: string[]) {
    names.push('earthPaint', 'cliff', 'fields', 'scree', 'contactMap', 'landForm', landCloudShadow.sampler);
  }
  override getUniforms() {
    const colours = tints.map(tintName);
    return {
      ubo: [
        { name: 'landOrigin', size: 4, type: 'vec4' },
        { name: 'landSun', size: 4, type: 'vec4' },
        { name: 'landTowns', size: 16, type: 'mat4' },
        { name: 'landLay', size: 3, type: 'vec3' },
        ...colours.map((name) => ({ name, size: 4, type: 'vec4' })),
        ...landCloudShadow.ubo,
      ],
      vertex: `uniform vec4 landOrigin,landSun; uniform mat4 landTowns; ${landCloudShadow.declarations}`,
      fragment: `uniform vec3 landLay; uniform vec4 landSun,${colours.join(',')}; ${landCloudShadow.declarations}`,
    };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    const { x, z } = this.center;
    const sun = this.light.lightDirection;
    buffer.updateFloat4('landOrigin', x - this.origin.x, z - this.origin.z, x % 8192, z % 8192);
    buffer.updateFloat4('landSun', sun.x, sun.y, sun.z, this.light.directDaylight ?? 1);
    buffer.updateMatrix('landTowns', this.towns);
    // A new patch is drawn with the atlas of the last one until its own arrives: the texels they
    // share are the same. After a jump the hills come up from their plain shape.
    const { center, share } = this.form;
    buffer.updateFloat3('landLay', x - center.x, z - center.z, share);
    const { country } = this;
    if (country) {
      const spare = {
        pale: country.banded,
        straw: this.green,
        sage: country.tilled,
        sand: country.craggy,
        wood: country.wooded + country.scrubby,
      };
      for (const key of tints) {
        const [r, g, b] = country[key];
        buffer.updateFloat4(tintName(key), r, g, b, (spare as Partial<Record<string, number>>)[key] ?? 0);
      }
    }
    buffer.setTexture('earthPaint', this.earth);
    buffer.setTexture('cliff', this.cliff);
    buffer.setTexture('fields', this.farms);
    buffer.setTexture('scree', this.scree);
    buffer.setTexture('contactMap', this.contacts);
    buffer.setTexture('landForm', this.forms);
    // Medium shades the hills by the clouds once a vertex, High at every pixel. Low leaves them out.
    landCloudShadow.bind(buffer, this.light, this.detail > 1.5 ? 'pixel' : this.detail > 0.5 ? 'vertex' : 'off');
  }
  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
        attribute vec4 ridge;
        attribute float sink;
        varying vec4 topography,landUV;
        // Sun blocked by the skyline, mean skyline, sheltered fold, worked land of a town.
        varying vec4 ridgeLight;
        varying float cloudDim;
        ${landCloudShadow.glsl}
      `,
        CUSTOM_VERTEX_UPDATE_POSITION: `
        // Crags far from the captain sink into the slope they stand on.
        if(sink>0.) positionUpdated.y-=sink*smoothstep(1050.,1350.,distance((world*vec4(positionUpdated,1.)).xz,vEyePosition.xz));
      `,
        CUSTOM_VERTEX_MAIN_END: `
        vec2 local = worldPos.xz-landOrigin.xy;
        // Project all washes in chart space. Integer turns per 8192 m keep
        // the pattern continuous at a tile change without large GPU floats.
        landUV=vec4((local+landOrigin.zw)/8192.,local/${(2 * radius).toFixed(1)}+.5);
        topography=colorUpdated;
        #ifdef THIN_INSTANCES
          // Loose shingle carries finer veins than an embedded ledge, which
          // pitches uphill along local Z.
          topography.z=finalWorld[2].y>0.?0.:1.-step(4.5,length(finalWorld[1].xyz));
        #endif
        ${skyline}
        ${steepCoverGlsl.vertex}
        cloudDim=cloudShadow.z>0. && cloudShadowShift.z<.5?landCloudShade(worldPos.xyz):0.;
      `,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        uniform sampler2D earthPaint,cliff,fields,scree,contactMap;
        uniform highp sampler2D landForm;
        varying vec4 topography,landUV;
        varying vec4 ridgeLight;
        varying float cloudDim;
        ${landCloudShadow.glsl}
        ${landFormGlsl}
        ${rockFace}
      `,
      CUSTOM_FRAGMENT_MAIN_BEGIN: 'if(vPositionW.y < -4.) discard;',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        vec2 p=landUV.xy;
        float altitude=vPositionW.y;
        float shore=topography.x, stand=topography.y;
        float talus=1.-step(-1.5,topography.w);
        float shingle=talus*topography.z;
        float cove=topography.z*(1.-talus);
        float courtyard=clamp(-topography.w,0.,1.)*(1.-talus);
        float farm=max(0.,topography.w);
        float eye=distance(vEyePosition.xyz,vPositionW);
        vec3 right=dFdx(vPositionW),down=dFdy(vPositionW);
        float pixelLod=.25*log2(max(1e-12,dot(right,right)*dot(down,down)));
        // The atlas holds the drawn relief finer than the mesh does.
        vec4 lay=vec4(normalW.xz*.5+.5,.5,0.);
        if(landLay.z>0.) lay=mix(lay,form((landUV.zw-.5)*${(2 * radius).toFixed(1)}+landLay.xy,eye),landLay.z);
        vec3 terrain=vec3(lay.xy*2.-1.,0.).xzy;
        terrain.y=sqrt(max(.01,1.-dot(terrain.xz,terrain.xz)));
        terrain=normalize(mix(terrain,normalW,talus));
        vec3 facet=cross(right,down);
        facet*=sign(dot(facet,viewDirectionW))*inversesqrt(max(.0000001,dot(facet,facet)));
        terrain=normalize(mix(terrain,facet,.55*talus));
        vec3 n=normalize(terrain*vec3(1.3,1.,1.3));
        float rib=lay.b*2.-1., woods=lay.a*(1.-talus);
        float nearView=1.-smoothstep(260.,1250.,eye);
        float midView=1.-smoothstep(900.,4200.,eye);
        vec4 wash=ground(earthPaint,vec2(p.x*19.+p.y*7.,p.y*19.-p.x*7.),.79);
        vec4 mottle=ground(earthPaint,p*87.+.12*wash.gb,.184);
        vec4 stroke=mottle;
        float fine=mottle.b;
        #if LAND_DETAIL<1
        if(nearView>0.)
        #endif
        {
          stroke=mix(mottle,ground(earthPaint,vec2(p.x*240.-p.y*177.,p.y*240.+p.x*177.)+.08*mottle.gb,.054),midView);
          fine=stroke.b;
        }
        #if LAND_DETAIL>1
          fine=mix(fine,texture2D(earthPaint,p*1301.+.055*stroke.gb).b,nearView);
        #endif
        float broken=.57*(mottle.g-.5)+.37*(stroke.g-.5)+.32*(fine-.5);
        // Soil holds on steeper ground where the country is green.
        float steep=max(talus,1.-smoothstep(.64,.91,n.y+.18*broken+.05*rib+.34*landWood.a));
        // Soil and damp gather where the ground rises on both sides. The
        // open spurs between two ravines keep thin grass over paler rock.
        ${steepCoverGlsl.lie}
        fold=clamp(fold-.9*min(0.,rib)*smoothstep(.98,.84,n.y),0.,1.);
        spur=max(spur,smoothstep(.25,.9,rib)*smoothstep(12.,60.,altitude));
        // Nothing grows on a sheer face, so the whole ground cover is skipped there.
        bool sheer=talus>.5?terrain.y<.66:steep>.985 && n.y<.5 && woods<.1;
        float grass=-1.,wear=0.,canopy=0.;
        vec3 meadow=landStraw.rgb,crop=meadow,crowned=vec3(0.);
        if(!sheer){
          grass=stand*.5+.5*(wash.g-.5)+broken+.12*n.z+${steepCover.foldGrass}*fold-${steepCover.spurGrass}*spur+.5*(landStraw.a-.35);
          float growth=smoothstep(-.21,.21,grass);
          // By midsummer the open ground has dried to straw. Green keeps to
          // the grey sage of the thickets and to the groves.
          vec3 lush=landSage.rgb*vec3(.92,1.22,.82);
          vec3 straw=mix(landStraw.rgb,lush,smoothstep(.35,.95,landStraw.a));
          meadow=mix(straw,mix(landSage.rgb,lush,.7*landStraw.a),smoothstep(-.30,.30,grass));
          meadow=mix(meadow,mix(landSage.rgb,landWood.rgb,.55),growth*smoothstep(-.04,.2,broken+.2*stand));
          // Follow the foothills. Cultivation ends on beaches, in the core
          // district, in thick scrub and where the gradient becomes too steep.
          float worked=smoothstep(.07,.82,farm+.23*broken)*(1.-.85*woods);
          crop=meadow;
          if(worked>.004 || (n.y>.6 && n.y<.985 && max(ridgeLight.w,landSage.a)>0.)){
            vec2 farmUV=vec2(p.x*5.+p.y*2.,p.y*5.-p.x*2.)+.011*wash.gb+.0012*mottle.gb+vec2(.0002,.00052)*altitude;
            crop=footprint(fields,farmUV,right.xz/1517.,down.xz/1517.,2.96).rgb;
            crop=mix(crop,crop*mix(vec3(1.),vec3(.78,1.12,.7),landStraw.a),.8);
            meadow=mix(meadow,crop,worked*.94);
          }
          vec3 worn=mix(landDeep.rgb*vec3(1.2,1.06,.9),landPale.rgb*.9,smoothstep(.20,.84,stroke.g+.33*broken));
          wear=smoothstep(.11,.88,courtyard+.43*broken+.23*(wash.g-.5));
          meadow=mix(meadow,worn,wear*(.45+.40*smoothstep(-.17,.17,broken-stand*.23)));
          meadow*=.99+.40*broken+.22*(fine-.5)+.22*(wash.g-.5);
          if(woods>.02){
            // Close the crowns of a wood over its ground: lit tops, dark gaps
            // between them and a ragged edge.
            float crowns=.62*stroke.g+.5*mottle.g+.3*(fine-.5);
            canopy=smoothstep(.27,.46,woods*1.05+.6*(crowns-.56));
            vec3 leaf=mix(landWood.rgb*.52,landWood.rgb*1.24+vec3(.035,.03,.005),smoothstep(.36,.74,crowns));
            leaf=mix(leaf,leaf*vec3(1.22,1.1,.82),smoothstep(.45,.75,wash.b));
            meadow=mix(meadow,leaf,canopy);
            crowned=.8*canopy*vec3(stroke.b-.5,0.,crowns-.56);
          }
        }

        float close=1.-smoothstep(LAND_DETAIL>1?700.:LAND_DETAIL>0?300.:220.,LAND_DETAIL>1?2600.:LAND_DETAIL>0?1100.:520.,eye);
        Rock rock=Rock(landPale.rgb*.8,n,.86);
        if(LAND_DETAIL>1 || steep>.01 || shore<16. || broken-.24*stand+.12*rib>.18) rock=rockFace(p,altitude,right,down,pixelLod,n,wash,mottle.g,close);
        // Near a town the slopes too steep to plough are cut into level
        // steps. Maquis takes the rest of the steep ground: thickets in
        // the folds and on north faces, thin on spurs, none on sheer rock.
        float terrace=0.,wall=0.,seen=0.,maquis=0.;
        if(!sheer && talus<.5 && n.y<.985){
          ${steepCoverGlsl.terrace}
          ${steepCoverGlsl.maquis}
          vec3 scrub=mix(landSage.rgb*.95,landWood.rgb*1.08,smoothstep(.1,.62,thicket+.3*fold+.2*stand));
          scrub*=.86+.9*(stroke.g-.5)+.4*(fine-.5);
          meadow=mix(meadow,scrub,maquis*(1.-canopy));
        }
        vec3 face=rock.colour*(1.+(${steepCover.spurRock}*spur-${steepCover.foldRock}*fold)*(1.-shingle));
        float pocket=smoothstep(.06,.41,grass+.25*(mottle.g-.5)+.5*(.62-rock.light))*smoothstep(.45,.87,n.y);
        float outcrop=max(steep,smoothstep(.18,.42,broken-.24*stand+.12*rib)*.58*(.4+landSand.a));
        outcrop*=(1.-.81*pocket)*(1.-.92*maquis)*(1.-.9*canopy);
        // Soil lodges in the joints, so turf frays into tufts along the
        // beds where it meets the rock.
        outcrop=clamp(outcrop+4.*outcrop*(1.-outcrop)*(1.6*(rock.light-.72)+.6*(fine-.5)),0.,1.);
        // Turf caps the crags as it caps the ledges of the slope behind them.
        outcrop=max(talus*(1.-.9*smoothstep(.80,.93,terrain.y+.3*broken)*smoothstep(3.,9.,altitude)*(1.-shingle)),outcrop);
        vec3 earth=mix(meadow,face,outcrop);
        vec3 drystone=mix(face,landPale.rgb,.5)*(.93+.3*(fine-.5));
        earth=mix(earth,mix(mix(meadow,crop,.55),drystone,wall),terrace*(.55+.35*seen));

        float sand=0.,swept=0.,damp=0.,stony=0.;
        if(shore<52.){
          // Swept bare: on a broken coast the swell leaves rock to the water's edge.
          swept=landSand.a*(1.-smoothstep(7.,26.,shore+wash.g*9.))*(1.-smoothstep(.05,.5,cove))*(1.-wear);
          swept*=smoothstep(.25,.6,landSand.a+.5*(mottle.g-.5)-.35*max(0.,farm));
          earth=mix(earth,face,.92*swept);
          // Sand gathers at the head of a cove and gives way to shingle and rock on a point.
          float wrack=broken*6.+(wash.g-.5)*8.+(fine-.5)*2.;
          float margin=shore-20.*max(0.,cove)+9.*max(0.,-cove)+wrack;
          sand=(1.-smoothstep(4.,19.,margin))*(1.-steep)*(1.-talus)*(1.-swept);
          vec3 beach=landSand.rgb*mix(.76,1.05,smoothstep(.12,.79,fine+.37*broken));
          beach=mix(beach,landPale.rgb*(.62+.5*fine),smoothstep(.1,.5,-cove+.8*broken));
          earth=mix(earth,beach,sand);
          // Dried weed and driftwood mark the reach of the last storm on the sand.
          float tideline=sand*smoothstep(.9,.0,abs(altitude-1.15-.9*broken))*smoothstep(.46,.62,stroke.g+.3*broken);
          earth=mix(earth,vec3(.27,.21,.13),.55*tideline*nearView);
          // The spray line climbs broken rock but stays low on sandy flats.
          // The actual waterline cuts the triangles at zero, even where the
          // interpolated chart distance and the last dry post disagree.
          stony=max(max(talus,swept),1.-smoothstep(.87,.982,n.y+.16*broken));
          float tide=altitude+.12*wrack+.9*(rock.light-.8);
          damp=(1.-smoothstep(.16,1.02+1.2*stony,tide))*(1.-smoothstep(5.,14.,shore));
          earth=mix(earth,face,damp*stony*(1.-wear)*.8);
          // Bleached and salted above the swell, black with lichen in it, weed at its foot.
          float salt=stony*smoothstep(1.6,3.,tide)*(1.-smoothstep(3.2,6.5,tide))*(1.-smoothstep(6.,20.,shore));
          earth=mix(earth,landPale.rgb*(.5+.6*rock.light),.28*salt);
          earth*=mix(vec3(1.),mix(vec3(.40,.43,.43),vec3(.62,.60,.54),sand*(1.-stony)),damp);
          float weed=stony*(1.-smoothstep(.15,.95,tide+.5*(fine-.5)))*(1.-smoothstep(6.,14.,shore));
          earth=mix(earth,mix(vec3(.10,.115,.045),vec3(.23,.235,.085),fine),.72*weed);
        }
        #if LAND_DETAIL>0
        if(nearView>0.){
          vec2 spit=vec2(317.*p.x+119.*p.y,317.*p.y-119.*p.x)+.055*mottle.gb;
          vec4 chips=ground(scree,spit,.095);
          float drift=smoothstep(-.4,.15,broken-.24*stand);
          float cover=min(.89,.95*sand*(1.-.8*max(0.,cove))+.35*wear+.33*outcrop*(1.-steep)+.12*drift);
          earth=mix(earth,chips.rgb*(landPale.rgb+.12),cover*chips.a*drift*nearView*(1.-talus)*(1.-canopy)*(1.-damp));
        }
        #endif
        vec2 contactUV=landUV.zw;
        float contact=texture2D(contactMap,contactUV)[LAND_DETAIL];
        #if LAND_DETAIL>0
          vec2 offset=landSun.xz*(.0035/max(.39,landSun.y));
          float crown=texture2D(contactMap,contactUV+offset).a;
          contact=max(contact,.93*landSun.w*crown);
        #endif
        float inside=1.-smoothstep(.45,.5,max(abs(contactUV.x-.5),abs(contactUV.y-.5)));
        earth*=1.-.61*contact*inside*(1.-talus);
        // Light pools on the ribs and thins out in the beds of the gullies.
        earth*=1.+.20*rib*smoothstep(1.,.86,terrain.y)*(1.-talus);
        earth*=1.-.22*ridgeLight.y;
        earth*=1.-talus*(.24+.28*shingle)*(1.-stand);
        earth*=mix(vec3(1.),vec3(.50,.60,.77),ridgeLight.x);
        // A passing cloud takes the sun from ground that a ridge has not shaded already.
        float cloudOnLand=cloudShadow.z>0. && cloudShadowShift.z>.5?landCloudShade(vPositionW):cloudDim;
        earth*=mix(vec3(1.),${landCloudShadow.ground},cloudOnLand*(1.-ridgeLight.x));
        baseColor.rgb=earth;
        // Light leans on the relief of a far hillside a little harder than on the ground close by.
        vec3 slopes=normalize(terrain*vec2(1.+.5*smoothstep(500.,2600.,eye),1.).xyx);
        vec3 soft=normalize(slopes-.34*vec3(fine-.5,.0,broken)*(1.-.6*sand)-crowned);
        normalW=normalize(mix(soft,rock.normal,max(outcrop,swept)*(1.-sand)));
        // Light each tread as level ground and each wall as a face.
        vec3 riser=mix(vec3(0.,1.,0.),normalize(vec3(n.x,.22,n.z)),wall);
        normalW=normalize(mix(normalW,riser,.8*terrace*seen*(1.-sand)));
      `,
      CUSTOM_FRAGMENT_BEFORE_FOG: atmosphere + steepCoverGlsl.haze,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: mist,
    };
  }
}

class Foliage extends MaterialPluginBase {
  detail = 1;
  /** Seconds of sway; stands still for reduced motion. */
  time = 0;
  country: Country | undefined;
  constructor(
    material: StandardMaterial,
    private readonly light: EnvironmentSystem,
  ) {
    super(material, 'Painted Mediterranean foliage', 302, { MED_FOLIAGE: true }, true, true);
  }
  override getAttributes(names: string[]) {
    names.push('crown', 'ridge');
  }
  override getSamplers(names: string[]) {
    names.push(landCloudShadow.sampler);
  }
  override getUniforms() {
    return {
      ubo: [
        { name: 'landSun', size: 4, type: 'vec4' },
        { name: 'foliageWind', size: 4, type: 'vec4' },
        { name: 'foliageTint', size: 3, type: 'vec3' },
        ...landCloudShadow.ubo,
      ],
      vertex: `uniform vec4 landSun,foliageWind; uniform vec3 foliageTint; ${landCloudShadow.declarations}`,
      fragment: 'uniform vec3 foliageTint;',
    };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    const sun = this.light.lightDirection;
    buffer.updateFloat4('landSun', sun.x, sun.y, sun.z, this.light.directDaylight ?? 1);
    const { fromRad, speedMs } = this.light.environment.wind;
    // A breeze stirs the tips, a gale lays them over. The wind blows from its bearing.
    const push = Math.min(1, speedMs / 22);
    buffer.updateFloat4('foliageWind', -Math.sin(fromRad) * push, -Math.cos(fromRad) * push, this.time, push);
    const [r, g, b] = this.country?.wood ?? [0.2, 0.275, 0.16];
    buffer.updateFloat3('foliageTint', 0.55 + (0.45 * r) / 0.2, 0.55 + (0.45 * g) / 0.275, 0.55 + (0.45 * b) / 0.16);
    // A crown is small beside a cloud's shadow: one lookup a vertex on Medium and High.
    landCloudShadow.bind(buffer, this.light, this.detail > 0.5 ? 'vertex' : 'off');
  }
  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: `attribute vec2 crown; attribute vec4 ridge; varying float treeTint;
        float treeSun;
        ${landCloudShadow.glsl}`,
        CUSTOM_VERTEX_UPDATE_POSITION: `
        float tile=abs(position.z)>.1 ? 2.*floor(crown.x*.5)+1.-mod(crown.x,2.) : crown.x;
        // The close tree mesh uses the second U interval for individual
        // boughs, and the third for the solid bark.
        if(uvUpdated.x>=1.){
          tile=uvUpdated.x>=2.?15.:12.+floor(crown.x*.5);
          // Olives fork low. Pines hold a flatter umbrella higher up.
          float lift=crown.x<2.?-.23:.61;
          positionUpdated.x+=(fract(crown.y*5.91)-.5)*.127*position.y;
          positionUpdated.y+=lift*position.y*(1.-position.y);
        } else if (crown.x>=6. && crown.x<12.) {
          // Fan the scrub and grasses out from the roots.
          vec2 tips=vec2(-position.z,position.x);
          positionUpdated.xz+=tips*(position.y-.22)*.26;
          positionUpdated.xz*=.71+.38*position.y;
        }
        uvUpdated=(fract(uvUpdated)+vec2(mod(tile,4.),floor(tile/4.)))/vec2(${canopySheet.map((n) => n.toFixed(1)).join(',')});
        vec2 ridgeLight;
        ${skyline}
        treeTint=crown.y*(.83+.18*position.y)*(1.-.40*ridgeLight.x-.19*ridgeLight.y);
        treeSun=1.-ridgeLight.x;
      `,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        // Gusts cross the hillside downwind; crowns lean with them and tremble in between.
        float lash=position.y*position.y*min(finalWorld[1].y,9.);
        float gust=sin(dot(worldPos.xz,foliageWind.xy)*.045-foliageWind.z*1.15+6.*crown.y);
        float flutter=sin(foliageWind.z*(3.1+2.*foliageWind.w)+worldPos.x*.71+worldPos.z*.53+4.*position.x);
        worldPos.xz+=foliageWind.xy*lash*(.055+.05*gust)+vec2(.8,-.6)*flutter*lash*(.004+.013*foliageWind.w);
      `,
        CUSTOM_VERTEX_MAIN_END: `
        if(cloudShadow.z>0.) treeTint*=1.-${landCloudShadow.foliage}*treeSun*landCloudShade(worldPos.xyz);
      `,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying float treeTint;',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        // Filtered edge texels contain transparent black from the sheet.
        baseColor.rgb*=foliageTint*treeTint/max(.53,baseColor.a);
      `,
      CUSTOM_FRAGMENT_BEFORE_FOG: atmosphere,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: mist,
    };
  }
}

class Air extends MaterialPluginBase {
  constructor(material: StandardMaterial) {
    super(material, 'Coastal air', 303, { COASTAL_AIR: true }, true, true);
  }
  override getCustomCode(stage: string) {
    return stage === 'fragment' ? { CUSTOM_FRAGMENT_BEFORE_FOG: veil, CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: mist } : null;
  }
}

/** Stand a material that is not the land itself in the coastal air: the veil and the
 * extinction of the slope behind it. Its own lighting is left alone; only the land takes
 * the soft shoulder. Call before the material is first drawn. */
export function coastalAir(material: StandardMaterial) {
  new Air(material);
}

export function coastalMaterials(scene: Scene, origin: Vec2, light: EnvironmentSystem) {
  const land = new StandardMaterial('Coastal limestone, fields and wet sand', scene);
  land.specularColor = Color3.Black();
  land.backFaceCulling = false;
  const earth = new Texture(import.meta.env.BASE_URL + 'assets/world/earth.png', scene);
  const cliff = new Texture(import.meta.env.BASE_URL + 'assets/world/cliff.png', scene);
  const fields = paintFields(scene);
  const scree = paintShingle(scene);
  const contacts = RawTexture.CreateRGBATexture(
    new Uint8Array(contactSize * contactSize * 4),
    contactSize,
    contactSize,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
  contacts.name = 'Coastal contact';
  contacts.wrapU = contacts.wrapV = Texture.CLAMP_ADDRESSMODE;
  const forms = RawTexture.CreateRGBATexture(
    new Uint8Array(4 * formAtlas * formAtlas).fill(127),
    formAtlas,
    formAtlas,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
  forms.name = 'Coastal relief';
  forms.wrapU = forms.wrapV = Texture.CLAMP_ADDRESSMODE;
  const ground = new Ground(land, origin, light, earth, cliff, fields, scree, contacts, forms);
  const vegetation = new StandardMaterial('Olive, stone pine and reeds', scene);
  vegetation.specularColor = Color3.Black();
  vegetation.backFaceCulling = false;
  vegetation.diffuseTexture = paintCanopies(scene);
  vegetation.transparencyMode = StandardMaterial.MATERIAL_ALPHATEST;
  vegetation.alphaCutOff = 0.36;
  vegetation.useAlphaFromDiffuseTexture = true;
  const foliage = new Foliage(vegetation, light);
  return {
    land,
    vegetation,
    setTile(center: Vec2, contact: Uint8Array) {
      ground.center = center;
      ground.country = foliage.country = countryAt(center);
      if (distance(center, ground.form.center) > 1024) ground.form.share = 0;
      Matrix.FromArrayToRef(terraceTowns(center, ports, horizon), 0, ground.towns);
      contacts.update(contact);
    },
    setForm(center: Vec2, form: Uint8Array) {
      forms.update(form);
      // After a jump it can come before its tile is shown: the old hills go back to their plain shape.
      if (distance(center, ground.form.center) > 1024) ground.form.share = 0;
      ground.form.center = center;
      ground.form.share ||= 0.001;
    },
    setQuality(q: QualityPreset) {
      ground.detail = foliage.detail = q === 'high' ? 2 : q === 'medium' ? 1 : 0;
      ground.markAllDefinesAsDirty();
      // Cliffs are seen at a slant from the deck.
      cliff.anisotropicFilteringLevel = q === 'high' ? 4 : 1;
    },
    /** The relief has faded in over the plain shape of the hills. */
    relieved: () => ground.form.share >= 1,
    /** The season decides how green the open ground is, the clock how the crowns sway. */
    setTime(utcMs: number, swaySec: number) {
      ground.green = springGreen(utcMs);
      foliage.time = swaySec;
      if (ground.form.share)
        ground.form.share = Math.min(1, ground.form.share + scene.getEngine().getDeltaTime() / 1200);
    },
    dispose() {
      land.dispose();
      earth.dispose();
      cliff.dispose();
      forms.dispose();
      fields.dispose();
      scree.dispose();
      contacts.dispose();
      vegetation.dispose(false, true);
    },
  };
}
