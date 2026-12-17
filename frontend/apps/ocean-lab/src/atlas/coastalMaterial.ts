import { Constants } from '@babylonjs/core/Engines/constants';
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
import { paintCanopies, paintFields, paintShingle } from './coastalPaint';
import { contactSize } from './coastalCover';
import { horizon, radius } from './coastalMesh';
import { ports } from './geography';
import { steepCover, steepCoverGlsl, terraceTowns } from './steepCover';

// StandardMaterial clamps its lighting sum before applying the pigment. A soft
// shoulder retains the difference between sunlight on a slope and on a flat.
const shoulder = `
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
  vec3 skylight = mix(vFogColor*vec3(.69,.80,1.07),vFogColor,smoothstep(2000.,9900.,airDistance));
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

class Ground extends MaterialPluginBase {
  detail = 1;
  center: Vec2 = { x: 0, z: 0 };
  towns = Matrix.Zero();
  constructor(
    material: StandardMaterial,
    private readonly origin: Vec2,
    private readonly light: EnvironmentSystem,
    private readonly earth: Texture,
    private readonly farms: Texture,
    private readonly scree: Texture,
    private readonly contacts: RawTexture,
  ) {
    super(material, 'Mediterranean limestone and cultivation', 301, { MED_GROUND: true }, true, true);
  }
  override getAttributes(names: string[]) {
    names.push('ridge');
  }
  override getSamplers(names: string[]) {
    names.push('earthPaint', 'fields', 'scree', 'contactMap', landCloudShadow.sampler);
  }
  override getUniforms() {
    return {
      ubo: [
        { name: 'landOrigin', size: 4, type: 'vec4' },
        { name: 'landSun', size: 4, type: 'vec4' },
        { name: 'landDetail', size: 1, type: 'float' },
        { name: 'landTowns', size: 16, type: 'mat4' },
        ...landCloudShadow.ubo,
      ],
      vertex: `uniform vec4 landOrigin,landSun; uniform mat4 landTowns; ${landCloudShadow.declarations}`,
      fragment: `uniform float landDetail; uniform vec4 landSun; ${landCloudShadow.declarations}`,
    };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    const { x, z } = this.center;
    const sun = this.light.lightDirection;
    buffer.updateFloat4('landOrigin', x - this.origin.x, z - this.origin.z, x % 8192, z % 8192);
    buffer.updateFloat4('landSun', sun.x, sun.y, sun.z, this.light.directDaylight ?? 1);
    buffer.updateFloat('landDetail', this.detail);
    buffer.updateMatrix('landTowns', this.towns);
    buffer.setTexture('earthPaint', this.earth);
    buffer.setTexture('fields', this.farms);
    buffer.setTexture('scree', this.scree);
    buffer.setTexture('contactMap', this.contacts);
    // Medium shades the hills by the clouds once a vertex, High at every pixel. Low leaves them out.
    landCloudShadow.bind(buffer, this.light, this.detail > 1.5 ? 'pixel' : this.detail > 0.5 ? 'vertex' : 'off');
  }
  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
        attribute vec4 ridge;
        varying vec4 topography,landUV;
        // Sun blocked by the skyline, mean skyline, sheltered fold, worked land of a town.
        varying vec4 ridgeLight;
        varying float cloudDim;
        ${landCloudShadow.glsl}
      `,
        CUSTOM_VERTEX_MAIN_END: `
        vec2 local = worldPos.xz-landOrigin.xy;
        // Project all washes in chart space. Integer turns per 8192 m keep
        // the pattern continuous at a tile change without large GPU floats.
        landUV=vec4((local+landOrigin.zw)/8192.,local/${(2 * radius).toFixed(1)}+.5);
        topography=colorUpdated;
        // Project the same tilted beds over cliff ledges and hillside.
        // Small stones at the foot of the cliff carry finer veins.
        #ifdef THIN_INSTANCES
          // Switch projection per instance. Blending UVs here would break
          // the integer periods when the chart origin crosses 8192 metres.
          // Even small ledges pitch uphill along local Z. Loose shingle
          // only tilts along X.
          topography.z=finalWorld[2].y>0.?0.:1.-step(4.5,length(finalWorld[1].xyz));
        #endif
        ${skyline}
        ${steepCoverGlsl.vertex}
        cloudDim=cloudShadow.z>0. && cloudShadowShift.z<.5?landCloudShade(worldPos.xyz):0.;
      `,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        uniform sampler2D earthPaint,fields,scree,contactMap;
        varying vec4 topography,landUV;
        varying vec4 ridgeLight;
        varying float cloudDim;
        ${landCloudShadow.glsl}
      `,
      CUSTOM_FRAGMENT_MAIN_BEGIN: 'if(vPositionW.y < -4.) discard;',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        vec2 p=landUV.xy;
        float altitude=vPositionW.y;
        float shore=topography.x, stand=topography.y, dry=topography.z;
        float talus=1.-step(-1.5,topography.w);
        float shingle=talus*topography.z;
        float courtyard=clamp(-topography.w,0.,1.);
        float farm=max(0.,topography.w);
        vec3 n=normalize(normalW*vec3(1.38,1.,1.38));
        vec3 facet=cross(dFdx(vPositionW),dFdy(vPositionW));
        facet*=sign(dot(facet,viewDirectionW))*inversesqrt(max(.0000001,dot(facet,facet)));
        n=normalize(mix(n,facet,.65*talus));
        float nearView=1.-smoothstep(260.,1250.,distance(vEyePosition.xyz,vPositionW));
        vec4 wash=texture2D(earthPaint,vec2(p.x*19.+p.y*7.,p.y*19.-p.x*7.));
        vec4 mottle=texture2D(earthPaint,p*87.+.12*wash.gb);
        vec4 stroke=texture2D(earthPaint,vec2(p.x*240.-p.y*177.,p.y*240.+p.x*177.)+.08*mottle.gb);
        float fine=stroke.b;
        if(landDetail>1.5){
          vec4 chips=texture2D(earthPaint,p*1301.+.055*stroke.gb);
          fine=mix(fine,chips.b,nearView);
        }
        float broken=.57*(mottle.g-.5)+.37*(stroke.g-.5)+.32*(fine-.5);
        float steep=max(talus,1.-smoothstep(.71,.97,n.y+.16*broken));
        // Soil and damp gather where the ground rises on both sides. The
        // open spurs between two ravines keep thin grass over paler rock.
        ${steepCoverGlsl.lie}
        float grass=stand*.66+.66*(wash.g-.5)+broken+.09*n.z-.43*dry+${steepCover.foldGrass}*fold-${steepCover.spurGrass}*spur;
        float growth=smoothstep(-.21,.21,grass);
        // By midsummer the open ground has dried to straw. Green keeps to
        // the grey sage of the thickets and to the groves.
        vec3 straw=mix(vec3(.72,.60,.35),vec3(.797,.655,.46),dry);
        vec3 sage=mix(vec3(.41,.445,.26),vec3(.467,.437,.252),dry);
        vec3 meadow=mix(straw,sage,smoothstep(-.36,.26,grass));
        vec3 woodland=mix(vec3(.335,.385,.215),vec3(.175,.255,.163),smoothstep(.06,.61,grass));
        meadow=mix(meadow,woodland,growth*smoothstep(-.06,.16,broken+.23*stand));
        // Follow the foothills. Cultivation ends on beaches, in the core
        // district, in thick scrub and where the gradient becomes too steep.
        vec2 farmUV = vec2(p.x*5.+p.y*2.,p.y*5.-p.x*2.)+.011*wash.gb+.0012*mottle.gb+vec2(.0002,.00052)*altitude;
        vec3 crop=texture2D(fields,farmUV).rgb;
        float worked=smoothstep(.07,.82,farm+.23*broken);
        meadow=mix(meadow,crop,worked*(.97-.16*dry));
        vec3 worn=mix(vec3(.48,.374,.26),vec3(.785,.69,.52),smoothstep(.20,.84,stroke.g+.33*broken));
        float wear=smoothstep(.11,.88,courtyard+.43*broken+.23*(wash.g-.5));
        meadow=mix(meadow,worn,wear*(.45+.40*smoothstep(-.17,.17,broken-stand*.23)));
        meadow*=.99+.36*broken+.18*(fine-.5)+.22*(wash.g-.5);

        // Beds and cross joints project onto the cliff, instead of stretching
        // the grass over a vertical face. The alpha channel is a signed slope.
        float bed=stroke.r;
        float bevel=2.*stroke.a-1.;
        float height=altitude/48.+dot(p,vec2(17.,-23.));
        vec4 layer=mottle;
        if(landDetail>.5){
          vec2 bend=.085*wash.gb+.023*mottle.gb;
          // Break up the repeated cross joints more than the bedding.
          // Reuse the chart wash and grove mask above the foreshore.
          float hill=smoothstep(8.,65.,altitude)*(1.-talus);
          bend+=hill*vec2(.46*stand+.25*(wash.g-.5),.14*stand);
          vec2 face=mix(vec2(p.y*109.,height),vec2(p.x*709.-p.y*611.,altitude/6.4+p.x*127.+p.y*183.),shingle);
          vec4 east=texture2D(earthPaint,face+bend);
          vec4 north=texture2D(earthPaint,vec2(p.x*113.,height)+bend);
          layer=mix(east,north,(1.-shingle)*n.z*n.z/max(.001,dot(n.xz,n.xz)));
          float cap=smoothstep(.35,.68,layer.g+.24*(mottle.g-.5));
          bed=mix(stroke.r,layer.r,.77*steep+.1*cap);
          bevel=mix(bevel,2.*layer.a-1.,steep);
        }
        // Near a town the slopes too steep to plough are cut into level
        // steps. Maquis takes the rest of the steep ground: thickets in
        // the folds and on north faces, thin on spurs, none on sheer rock.
        ${steepCoverGlsl.terrace}
        ${steepCoverGlsl.maquis}
        vec3 scrub=mix(vec3(.37,.40,.255),vec3(.205,.265,.17),smoothstep(.1,.62,thicket+.3*fold+.2*stand));
        scrub=mix(scrub,scrub.ggg*vec3(1.08,.98,.74),.55*dry);
        scrub*=.92+.5*(stroke.g-.5)+.3*(fine-.5);
        meadow=mix(meadow,scrub,maquis);
        float fissure=1.-smoothstep(.15,.43,bed+.18*(mottle.r-.5));
        float mineral=smoothstep(.17,.8,bed+.12*broken+.12*(mottle.r-.5));
        vec3 rock=mix(vec3(.36,.332,.303),vec3(.91,.827,.681),mineral);
        rock*=.98+.30*(wash.g-.5)+.17*(fine-.5)-.20*fissure;
        rock=mix(rock,rock*vec3(.76,.83,.88),smoothstep(.18,.44,mottle.g-stroke.b+.14));
        rock*=1.+(${steepCover.spurRock}*spur-${steepCover.foldRock}*fold)*(1.-shingle);
        float pocket=smoothstep(.06,.41,grass+.25*(mottle.g-.5)+.5*(.5-bed))*smoothstep(.45,.87,n.y);
        float outcrop=max(steep,smoothstep(.18,.42,broken-.24*stand)*.58);
        outcrop*=(1.-.81*pocket)*(1.-.92*maquis);
        // Soil lodges in the joints, so turf frays into tufts along the
        // beds where it meets the rock.
        outcrop=clamp(outcrop+4.*outcrop*(1.-outcrop)*(1.5*(bed-.5)+.6*(fine-.5)),0.,1.);
        outcrop=max(talus,outcrop);
        vec3 earth=mix(meadow,rock,outcrop);
        vec3 drystone=mix(rock,vec3(.83,.77,.64),.5)*(.93+.3*(fine-.5));
        earth=mix(earth,mix(mix(meadow,crop,.45),drystone,wall),terrace*(.5+.35*seen));

        float wrack=broken*6.+(wash.g-.5)*8.+(fine-.5)*2.;
        float margin=shore+wrack;
        float sand=(1.-smoothstep(3.,16.,margin))*(1.-steep);
        vec3 beach=mix(vec3(.685,.555,.38),vec3(.958,.867,.72),smoothstep(.12,.79,fine+.37*broken));
        earth=mix(earth,beach,sand);
        if(landDetail>.5){
          vec2 spit=vec2(317.*p.x+119.*p.y,317.*p.y-119.*p.x)+.055*mottle.gb;
          vec4 chips=texture2D(scree,spit);
          float drift=smoothstep(-.4,.15,broken-.24*stand);
          float cover=min(.89,.95*sand+.35*wear+.33*outcrop+.12*drift);
          earth=mix(earth,chips.rgb,cover*chips.a*drift*nearView*(1.-talus));
        }
        // The spray line climbs broken rock but stays low on sandy flats.
        // The actual waterline cuts the triangles at zero, even where the
        // interpolated chart distance and the last dry post disagree.
        float ledge=max(talus,1.-smoothstep(.87,.982,n.y+.16*broken));
        float tide=altitude+.12*wrack+.35*(bed-.5);
        float damp=(1.-smoothstep(.16,1.02+1.54*ledge,tide))*(1.-smoothstep(5.,12.,shore));
        float stone=ledge*smoothstep(.22,.62,bed+.65*broken);
        earth=mix(earth,rock,damp*stone*(1.-wear));
        earth*=mix(vec3(1.),mix(vec3(.33,.405,.43),vec3(.59,.59,.54),sand*(1.-ledge)),damp);
        vec2 contactUV=landUV.zw;
        vec3 footprint=texture2D(contactMap,contactUV).rgb;
        float contact=landDetail<.5?footprint.r:landDetail<1.5?footprint.g:footprint.b;
        if(landDetail>.5){
          vec2 offset=landSun.xz*(.0035/max(.39,landSun.y));
          float crown=texture2D(contactMap,contactUV+offset).a;
          contact=max(contact,.93*landSun.w*crown);
        }
        float inside=1.-smoothstep(.45,.5,max(abs(contactUV.x-.5),abs(contactUV.y-.5)));
        earth*=1.-.61*contact*inside*(1.-talus);
        earth*=1.-.22*ridgeLight.y;
        earth*=1.-talus*(.19+.28*shingle)*(1.-stand);
        earth*=mix(vec3(1.),vec3(.50,.60,.77),ridgeLight.x);
        // A passing cloud takes the sun from ground that a ridge has not shaded already.
        float cloudOnLand=cloudShadow.z>0. && cloudShadowShift.z>.5?landCloudShade(vPositionW):cloudDim;
        earth*=mix(vec3(1.),${landCloudShadow.ground},cloudOnLand*(1.-ridgeLight.x));
        baseColor.rgb=earth;
        vec3 up=mix(vec3(.73,0.,.68),vec3(.11,1.,-.16),steep);
        vec3 tangent=up-n*dot(up,n);
        float pitch=bevel*(.12+.44*steep)*(1.-.76*sand)*(1.-.7*max(maquis,terrace));
        normalW=normalize(n-tangent*pitch-.16*vec3(fine-.5,.0,broken));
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
      ubo: [{ name: 'landSun', size: 4, type: 'vec4' }, ...landCloudShadow.ubo],
      vertex: `uniform vec4 landSun; ${landCloudShadow.declarations}`,
    };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    const sun = this.light.lightDirection;
    buffer.updateFloat4('landSun', sun.x, sun.y, sun.z, this.light.directDaylight ?? 1);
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
        } else if (crown.x>=6.) {
          // Fan the scrub and grasses out from the roots.
          vec2 tips=vec2(-position.z,position.x);
          positionUpdated.xz+=tips*(position.y-.22)*.26;
          positionUpdated.xz*=.71+.38*position.y;
        }
        uvUpdated=(fract(uvUpdated)+vec2(mod(tile,4.),floor(tile/4.)))/vec2(4.,4.);
        vec2 ridgeLight;
        ${skyline}
        treeTint=crown.y*(.83+.18*position.y)*(1.-.40*ridgeLight.x-.19*ridgeLight.y);
        treeSun=1.-ridgeLight.x;
      `,
        CUSTOM_VERTEX_MAIN_END: `
        if(cloudShadow.z>0.) treeTint*=1.-${landCloudShadow.foliage}*treeSun*landCloudShade(worldPos.xyz);
      `,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying float treeTint;',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        // Filtered edge texels contain transparent black from the sheet.
        baseColor.rgb*=treeTint/max(.53,baseColor.a);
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
  const ground = new Ground(land, origin, light, earth, fields, scree, contacts);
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
      Matrix.FromArrayToRef(terraceTowns(center, ports, horizon), 0, ground.towns);
      contacts.update(contact);
    },
    setQuality(q: QualityPreset) {
      ground.detail = foliage.detail = q === 'high' ? 2 : q === 'medium' ? 1 : 0;
    },
    dispose() {
      land.dispose();
      earth.dispose();
      fields.dispose();
      scree.dispose();
      contacts.dispose();
      vegetation.dispose(false, true);
    },
  };
}
