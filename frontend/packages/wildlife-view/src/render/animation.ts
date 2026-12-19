/**
 * Vertex animation for every wildlife mesh, as a plugin on StandardMaterial so the animals take the
 * scene's fog and lights exactly as the coastal props do. No skeletons: the shader moves vertices
 * from per-vertex weights (`wildAnim`), a second pose (`wildRest`, with its normals `wildRestN`), for
 * birds a third (`wildPerch`, `wildPerchN`), and one per-instance vector (`wildPose`). Every pose
 * carries its own normals, so an animal that stands up, perches or lies down is lit as it is posed.
 *
 * `wildPose` per class:
 * - bird: cycle (0–1), flap amount (0 glide … 1 full beat), pose (0 spread … 1 second pose … 2
 *   third pose), and walk (legs stride with the cycle)
 * - swimmer: cycle (0–1), stroke amount, arch (1 rolled over the surface, negative: ends raised),
 *   hauled out (0 … 1 second pose) or the sampled waterline for shallow swimmers
 * - walker: cycle (0–1), stride amount, graze (0 head up … 1 second pose, muzzle down), and the
 *   ground under the feet (`packGround`)
 * - impostor: wing bend (radians), atlas cell, unused, unused
 */
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { Material } from '@babylonjs/core/Materials/material';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { KEY_SHADE_GLSL } from './lighting';

export type MotionClass = 'bird' | 'swimmer' | 'walker' | 'impostor';

export const ANIM_KIND = 'wildAnim';
export const REST_KIND = 'wildRest';
export const REST_NORMAL_KIND = 'wildRestN';
export const PERCH_KIND = 'wildPerch';
export const PERCH_NORMAL_KIND = 'wildPerchN';
export const POSE_KIND = 'wildPose';

const GROUND_STEPS = 64,
  GROUND_SIDE = 0.4;
/**
 * A walker's fourth pose value: how the ground under it rises ahead and to its right (metres per
 * metre, each held within ±1), in one number. The shader sets each hoof on that plane.
 */
export function packGround(ahead: number, right: number): number {
  const a = Math.round(Math.max(-1, Math.min(1, ahead)) * GROUND_STEPS);
  return a + GROUND_SIDE * Math.max(-1, Math.min(1, right));
}

/** Shape and motion constants for one material; see the shader for each class's meaning. */
export interface MotionParams {
  /** Show the top layer of this swimmer through the water using its own animated geometry. */
  readonly shallows?: boolean;
  readonly shape: readonly [number, number, number, number];
  readonly motion: readonly [number, number, number, number];
}

const BIRD = `
  float wSide=wildAnim.x;
  wildTurn=0.;
  if(wSide!=0.){
    float cycle=6.2831853*wildPose.x;
    // The weight's sign is the side. Its size is how much of the beat a vertex takes: all of it on
    // the wing, part of it where a modelled wing blends into the shoulder.
    float wing=abs(wSide);
    wSide=sign(wSide);
    // Inner wing: the beat about the shoulder. Hand: it trails the arm, drooping on the upstroke.
    float arm=wing*wildPose.y*(wildMotion.w+wildMotion.x*sin(cycle));
    float hand=-wing*wildAnim.y*wildPose.y*wildMotion.y*(.35+cos(cycle-wildMotion.z));
    vec2 wrist=(wildShape.zw-wildShape.xy)*wildAnim.y;
    vec2 p=vec2(abs(positionUpdated.x),positionUpdated.y)-wildShape.xy-wrist;
    float ca=cos(arm),sa=sin(arm);
    wildTurn=arm+hand;
    float ch=cos(wildTurn),sh=sin(wildTurn);
    vec2 q=vec2(wrist.x*ca-wrist.y*sa,wrist.x*sa+wrist.y*ca)+vec2(p.x*ch-p.y*sh,p.x*sh+p.y*ch)+wildShape.xy;
    positionUpdated.xy=vec2(wSide*q.x,q.y);
  }
  positionUpdated=mix(mix(positionUpdated,wildRest,min(wildPose.z,1.)),wildPerch,clamp(wildPose.z-1.,0.,1.));
  // A wading bird's legs: each swings from the hip and lifts as it comes forward.
  float leg=wildAnim.z*wildPose.w;
  float gait=6.2831853*wildPose.x;
  positionUpdated.z+=leg*sin(gait);
  positionUpdated.y+=.4*max(0.,leg*cos(gait));
`;
const BIRD_NORMAL = `
  float nSide=sign(wildAnim.x);
  if(nSide!=0.){
    float cn=cos(wildTurn),sn=sin(wildTurn);
    vec2 n=vec2(nSide*normalUpdated.x,normalUpdated.y);
    normalUpdated.xy=vec2(nSide*(n.x*cn-n.y*sn),n.x*sn+n.y*cn);
  }
  normalUpdated=mix(mix(normalUpdated,wildRestN,min(wildPose.z,1.)),wildPerchN,clamp(wildPose.z-1.,0.,1.));
`;
const SWIMMER = `
  // Hauled out: the body as it lies on the rock. The arch still lifts the head and the hind flippers.
  #ifndef AOS_WILD_SHALLOWS
    positionUpdated=mix(positionUpdated,wildRest,wildPose.w);
  #endif
  float along=wildAnim.x;
  float cycle=6.2831853*wildPose.x+wildShape.y*along;
  // The stroke grows from the flippers to the flukes; the arch drops both ends for a roll or a leap.
  float aft=clamp(.25-along,0.,1.25)*.8;
  float stroke=wildPose.y*wildMotion.x*aft*aft;
  float arch=wildPose.z*wildMotion.z;
  // A whale and a dolphin beat up and down; a seal sweeps its hind flippers from side to side.
  float sweep=wildShape.x*stroke*sin(cycle);
  positionUpdated.x+=wildShape.w*sweep;
  positionUpdated.y+=(1.-wildShape.w)*sweep-wildShape.x*arch*along*along;
  // Differentiate the growing stroke as well as its travelling phase. The
  // reflection now follows the swept caudal fin as it crosses the sun.
  wildTurn=2.*(stroke*wildShape.y*cos(cycle)-1.6*wildPose.y*wildMotion.x*aft*sin(cycle)-2.*arch*along);
  // Flukes pitch a quarter cycle ahead of the tail stock.
  float pitch=wildAnim.y*wildPose.y*wildMotion.y*cos(cycle);
  positionUpdated.y+=(wildShape.z-positionUpdated.z)*pitch;
  wildTurn-=pitch;
`;
const SWIMMER_NORMAL = `
  #ifndef AOS_WILD_SHALLOWS
    normalUpdated=mix(normalUpdated,wildRestN,wildPose.w);
  #endif
  normalUpdated=normalize(vec3(normalUpdated.xy,normalUpdated.z-wildTurn*mix(normalUpdated.y,normalUpdated.x,wildShape.w)));
`;

// Keep the skinned silhouette, UVs and tail stroke at their projected positions
// through the opaque sea. Pull only the depth test towards the eye for the top
// layer of water, capped so a swell or the hull can still hide the swimmer.
const SHALLOW_VERTEX = `
  #ifdef AOS_WILD_SHALLOWS
    vec3 ray=vEyePosition.xyz-finalWorld[3].xyz;
    float reach=max(.01,length(ray));
    float angle=clamp(ray.y/reach,0.,1.);
    float flank=wildShape.w;
    float wave=wildPose.w+flank*finalWorld[2].y*positionUpdated.z;
    float transmission=smoothstep(.04,.31,angle)*(1.-smoothstep(68.,115.,reach));
    vWildWater=vec3(wave-worldPos.y,transmission,flank);
    float bias=min(2.1,.60/max(.08,angle))*transmission;
    vec4 shifted=viewProjection*vec4(worldPos.xyz+ray*min(.24,bias/reach),1.);
    gl_Position.z=shifted.z*gl_Position.w/max(.001,shifted.w);
    // Refraction at small creases of the moving sea. Taper it all the way
    // out where the fin and back emerge.
    float bend=transmission*smoothstep(0.,.32,vWildWater.x);
    vec2 ripple=sin(worldPos.xz*vec2(8.7,14.4)+worldPos.zx*vec2(5.3,-4.8));
    gl_Position.xy+=bend*vec2(.018,.034)*ripple;
  #endif
`;
const WALKER = `
  positionUpdated=mix(positionUpdated,wildRest,wildPose.z);
  float gait=6.2831853*wildPose.x;
  // Diagonal legs swing together, and a hoof lifts as it comes forward.
  float leg=wildAnim.x*wildPose.y;
  positionUpdated.z+=leg*sin(gait);
  positionUpdated.y+=.45*max(0.,leg*cos(gait));
  // The trunk rises twice a stride; a grazing head works at the grass.
  positionUpdated.y+=(wildAnim.x==0.?1.:0.)*wildPose.y*wildMotion.x*sin(2.*gait);
  positionUpdated.z+=wildAnim.y*wildPose.z*wildMotion.y*sin(3.*gait);
  // Legs. wildAnim.zw is the hip's place (ahead, right) and wildShape.x the stride, so |wildAnim.x|
  // over it runs 0 at the hip to 1 at the hoof. The body leans less than the slope it stands on, so
  // each leg hangs plumb from its hip and is as long as the ground under that hip asks.
  float down=abs(wildAnim.x)/wildShape.x;
  if(down>0.){
    #ifdef INSTANCES
      float lean=clamp(world2.y/length(world2.xyz),-.7,.7);
    #else
      float lean=0.;
    #endif
    float level=sqrt(1.-lean*lean);
    float ahead=floor(wildPose.w+.5);
    float right=(wildPose.w-ahead)/${GROUND_SIDE.toFixed(1)};
    ahead/=${GROUND_STEPS}.;
    float hipY=wildShape.z, legM=wildShape.y;
    float reach=legM+wildAnim.z*lean-(wildAnim.z*level-hipY*lean)*ahead-wildAnim.w*right;
    reach=clamp(reach,.55*legM,1.5*legM);
    positionUpdated.y+=down*(legM-reach*level);
    positionUpdated.z-=down*reach*lean;
  }
`;
const WALKER_NORMAL = `
  normalUpdated=mix(normalUpdated,wildRestN,wildPose.z);
`;
const IMPOSTOR = `
  // Babylon also compiles a variant without instances when it checks a mesh for readiness.
  #ifdef INSTANCES
    float reach=distance(world3.xyz,wildEye.xyz);
    float pixels=length(world0.xyz)/(reach*wildView.x);
  #else
    float reach=distance(world[3].xyz,wildEye.xyz);
    float pixels=length(world[0].xyz)/(reach*wildView.x);
  #endif
  // Never smaller than a couple of pixels: a distant bird is a speck, not a flicker.
  positionUpdated*=max(1.,wildView.w/pixels);
  positionUpdated.y+=abs(positionUpdated.x)*sin(wildPose.x);
  positionUpdated.x*=cos(wildPose.x);
  vWildUV=(vec2(mod(wildPose.y,wildView.y),floor(wildPose.y/wildView.y))+wildAnim.xy)/wildView.yz;
  vWildCut=mix(.1,.5,clamp(pixels/20.,0.,1.));
`;

/**
 * Lighting notes. The scene has no tone mapping and StandardMaterial clamps the summed light at 1
 * before the surface colour, so procedural vertex colours are written as they look in full light.
 * The painted atlas is albedo instead (docs/wildlife.md §9.7).
 *
 * The sky light gives anything facing down only its dark ground colour, which suits a hull over its
 * own shadow and not an animal over open water: feathers pass light and the sea throws it back up.
 * Lifting the normal for lighting (left unnormalised on purpose) lets sun and sky wrap underneath,
 * so a white underwing reads about half as bright as the back instead of a fifth.
 *
 * The lift also turns flanks and bellies towards a key light that is below the horizon, which the
 * scene keeps at strength. `KEY_SHADE_GLSL` (lighting.ts) follows the lift and takes a set key light
 * off the animal; by day it changes nothing.
 */
const FILL = 'vec3 wildN=normalW;normalW=vec3(normalW.x,normalW.y*.45+.55,normalW.z);';
/**
 * Wet skin mirrors the sky: brightest at grazing angles and along the back. The haze colour stands
 * in for the sky, so the sheen follows the hour and the weather. Babylon's own specular term is not
 * used: it would read the lifted normal above.
 */
const SHEEN = `
  #ifdef FOG
    float wildRim=1.-max(dot(wildN,viewDirectionW),0.);
    float wildSky=max(wildN.y,0.);
    color.rgb+=wildEye.w*(.8*wildRim*wildRim*wildRim*(.4+.6*wildSky)+.3*wildSky*wildSky*wildSky*wildSky)*vFogColor;
    vec3 halfLight=normalize(viewDirectionW+wildKey.xyz);
    float streak=pow(max(0.,dot(wildN,halfLight)),46.);
    color.rgb+=wildEye.w*streak*(1.-wildKey.w)*vFogColor;
  #endif
  #ifdef AOS_WILD_SHALLOWS
    float under=vWildWater.x;
    float through=vWildWater.y;
    float shark=vWildWater.z;
    // Narrow, uneven waterline. The deeper flank loses warm light first and
    // the reflected sky takes over when seen at a shallow angle.
    float fold=sin(dot(vPositionW.xz,vec2(4.7,9.3))+1.2*sin(dot(vPositionW.xz,vec2(16.2,-4.))));
    float wet=smoothstep(-.018,.044,under+.015*fold);
    float clear=1.-smoothstep(.045,.65,under+.045*fold);
    float light=dot(color.rgb,vec3(.25,.55,.2));
    vec3 blue=vec3(.03,.18,.24)+vec3(.25,.42,.46)*light;
    float caustic=(.5+.5*fold)*(.45+.55*max(0.,wildN.y));
    vec3 layer=mix(color.rgb*vec3(.54,.91,.94),blue,.48+.14*caustic);
    layer+=vec3(.06,.14,.12)*caustic*(.55+.45*shark);
    #ifdef FOG
      layer*=min(1.,.12+1.55*vFogColor.g);
      float crest=1.-smoothstep(.008,.045+fwidth(under),abs(under+.019*fold));
      color.rgb+=vFogColor*crest*(.18+.16*fold)*through;
    #endif
    color.rgb=mix(color.rgb,layer,wet);
    color.a*=mix(1.,through*clear*mix(.56,.72,shark)*(.85+.15*fold),wet);
    if(color.a<.02) discard;
  #endif
`;

/** A key light overhead: the shader leaves every normal as it is. */
const RISEN_KEY = new Float32Array([0, 1, 0, 0]);

export class WildlifeMotionPlugin extends MaterialPluginBase {
  private eyeX = 0;
  private eyeY = 0;
  private eyeZ = 0;
  private pixelAngle = 0.001;
  /** Atlas columns, rows and the minimum drawn size in pixels (impostors only). */
  atlasColumns = 1;
  atlasRows = 1;
  minPixels = 2.2;
  /** How strongly wet skin mirrors the sky; 0 for feathers. */
  sheen = 0;
  /** The shader's `wildKey`, written by `keyShade` (lighting.ts); the renderer shares one between its materials. */
  key: Float32Array = RISEN_KEY;

  constructor(
    material: StandardMaterial,
    private readonly motionClass: MotionClass,
    private readonly params: MotionParams,
    private readonly atlas: BaseTexture | null = null,
  ) {
    // Babylon caches the compiled effect by defines; each class has its own attributes and code.
    super(
      material,
      'Wildlife motion',
      303,
      {
        [`AOS_WILD_${motionClass.toUpperCase()}`]: true,
        AOS_WILD_SHALLOWS: !!params.shallows,
      },
      true,
      true,
    );
    if (params.shallows) {
      material.transparencyMode = Material.MATERIAL_ALPHABLEND;
    }
  }

  /** Camera position and the angle one pixel subtends, for the impostors' minimum size. */
  setView(x: number, y: number, z: number, pixelAngle: number): void {
    this.eyeX = x;
    this.eyeY = y;
    this.eyeZ = z;
    this.pixelAngle = pixelAngle;
  }

  override getClassName(): string {
    return 'WildlifeMotionPlugin';
  }

  override getAttributes(attributes: string[]): void {
    attributes.push(ANIM_KIND, POSE_KIND);
    if (this.motionClass !== 'impostor') attributes.push(REST_KIND, REST_NORMAL_KIND);
    if (this.motionClass === 'bird') attributes.push(PERCH_KIND, PERCH_NORMAL_KIND);
  }

  override getSamplers(names: string[]): void {
    if (this.motionClass === 'impostor') names.push('wildAtlas');
  }

  override getUniforms() {
    return {
      ubo: [
        { name: 'wildShape', size: 4, type: 'vec4' },
        { name: 'wildMotion', size: 4, type: 'vec4' },
        { name: 'wildEye', size: 4, type: 'vec4' },
        { name: 'wildView', size: 4, type: 'vec4' },
        { name: 'wildKey', size: 4, type: 'vec4' },
      ],
      vertex: 'uniform vec4 wildShape; uniform vec4 wildMotion; uniform vec4 wildEye; uniform vec4 wildView;',
      fragment: 'uniform vec4 wildEye; uniform vec4 wildKey;',
    };
  }

  override bindForSubMesh(buffer: UniformBuffer): void {
    const { shape, motion } = this.params;
    buffer.updateFloat4('wildShape', shape[0], shape[1], shape[2], shape[3]);
    buffer.updateFloat4('wildMotion', motion[0], motion[1], motion[2], motion[3]);
    buffer.updateFloat4('wildEye', this.eyeX, this.eyeY, this.eyeZ, this.sheen);
    buffer.updateFloat4('wildView', this.pixelAngle, this.atlasColumns, this.atlasRows, this.minPixels);
    buffer.updateFloat4('wildKey', this.key[0]!, this.key[1]!, this.key[2]!, this.key[3]!);
    if (this.atlas) buffer.setTexture('wildAtlas', this.atlas);
  }

  override getCustomCode(stage: string): Record<string, string> {
    // Babylon first asks from the base constructor, before this class's fields exist, only to learn
    // which points to patch. Every class therefore names the same points and leaves unused ones empty.
    const c = this.motionClass as MotionClass | undefined;
    const card = c === 'impostor';
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
          #ifdef AOS_WILD_SHALLOWS
            varying vec3 vWildWater;
          #endif
          attribute vec4 ${ANIM_KIND}; attribute vec4 ${POSE_KIND};
          ${card ? '' : `attribute vec3 ${REST_KIND}; attribute vec3 ${REST_NORMAL_KIND};`}
          ${c === 'bird' ? `attribute vec3 ${PERCH_KIND}; attribute vec3 ${PERCH_NORMAL_KIND};` : ''}
          ${card ? 'varying vec2 vWildUV; varying float vWildCut;' : 'float wildTurn;'}`,
        CUSTOM_VERTEX_UPDATE_POSITION:
          c === 'bird' ? BIRD : c === 'swimmer' ? SWIMMER : c === 'walker' ? WALKER : IMPOSTOR,
        CUSTOM_VERTEX_UPDATE_NORMAL:
          c === 'bird' ? BIRD_NORMAL : c === 'swimmer' ? SWIMMER_NORMAL : c === 'walker' ? WALKER_NORMAL : '',
        CUSTOM_VERTEX_MAIN_END: c === 'swimmer' ? SHALLOW_VERTEX : '',
      };
    if (stage !== 'fragment') return {};
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: card
        ? 'uniform sampler2D wildAtlas; varying vec2 vWildUV; varying float vWildCut;'
        : c === 'swimmer'
          ? `
          #ifdef AOS_WILD_SHALLOWS
            varying vec3 vWildWater;
          #endif
        `
          : '',
      // A card has no useful normal of its own: light it from above and from the viewer's side.
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: card
        ? `
        vec4 paint=texture2D(wildAtlas,vWildUV);
        if(paint.a<vWildCut) discard;
        baseColor.rgb=paint.rgb;
        normalW=normalize(vec3(0.,.75,0.)+.65*viewDirectionW);
      `
        : '',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: (card ? '' : FILL) + KEY_SHADE_GLSL,
      CUSTOM_FRAGMENT_BEFORE_FOG: c === 'swimmer' ? SHEEN : '',
    };
  }
}
