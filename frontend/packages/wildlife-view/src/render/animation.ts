/**
 * Vertex animation for every wildlife mesh, as a plugin on StandardMaterial so the animals take the
 * scene's fog and lights exactly as the coastal props do. No skeletons: the shader moves vertices
 * from per-vertex weights (`wildAnim`, plus `wildRest` for the folded pose) and one per-instance
 * vector (`wildPose`).
 *
 * `wildPose` per class:
 * - bird: cycle (0–1), flap amount (0 glide … 1 full beat), fold (0 spread … 1 folded), unused
 * - swimmer: cycle (0–1), stroke amount, arch (0 straight … 1 rolled over the surface), unused
 * - impostor: wing bend (radians), atlas cell, unused, unused
 */
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';

export type MotionClass = 'bird' | 'swimmer' | 'impostor';

export const ANIM_KIND = 'wildAnim';
export const REST_KIND = 'wildRest';
export const POSE_KIND = 'wildPose';

/** Shape and motion constants for one material; see the shader for each class's meaning. */
export interface MotionParams {
  readonly shape: readonly [number, number, number, number];
  readonly motion: readonly [number, number, number, number];
}

const BIRD = `
  float wSide=wildAnim.x;
  wildTurn=0.;
  if(wSide!=0.){
    float cycle=6.2831853*wildPose.x;
    // Inner wing: the beat about the shoulder. Hand: it trails the arm, drooping on the upstroke.
    float arm=wildPose.y*(wildMotion.w+wildMotion.x*sin(cycle));
    float hand=-wildAnim.y*wildPose.y*wildMotion.y*(.35+cos(cycle-wildMotion.z));
    vec2 wrist=(wildShape.zw-wildShape.xy)*wildAnim.y;
    vec2 p=vec2(abs(positionUpdated.x),positionUpdated.y)-wildShape.xy-wrist;
    float ca=cos(arm),sa=sin(arm);
    wildTurn=arm+hand;
    float ch=cos(wildTurn),sh=sin(wildTurn);
    vec2 q=vec2(wrist.x*ca-wrist.y*sa,wrist.x*sa+wrist.y*ca)+vec2(p.x*ch-p.y*sh,p.x*sh+p.y*ch)+wildShape.xy;
    positionUpdated.xy=vec2(wSide*q.x,q.y);
  }
  positionUpdated=mix(positionUpdated,wildRest,wildPose.z);
`;
const BIRD_NORMAL = `
  float nSide=wildAnim.x;
  if(nSide!=0.){
    float cn=cos(wildTurn),sn=sin(wildTurn);
    vec2 n=vec2(nSide*normalUpdated.x,normalUpdated.y);
    normalUpdated.xy=vec2(nSide*(n.x*cn-n.y*sn),n.x*sn+n.y*cn);
    // Folded, both sheets face out and up from the flank.
    normalUpdated=normalize(mix(normalUpdated,vec3(nSide*.55,.83,0.),wildPose.z));
  }
`;
const SWIMMER = `
  float along=wildAnim.x;
  float cycle=6.2831853*wildPose.x+wildShape.y*along;
  // The stroke grows from the flippers to the flukes; the arch drops both ends for a roll or a leap.
  float aft=clamp(.25-along,0.,1.25)*.8;
  float stroke=wildPose.y*wildMotion.x*aft*aft;
  float arch=wildPose.z*wildMotion.z;
  positionUpdated.y+=wildShape.x*(stroke*sin(cycle)-arch*along*along);
  wildTurn=2.*(stroke*wildShape.y*cos(cycle)-2.*arch*along);
  // Flukes pitch a quarter cycle ahead of the tail stock.
  float pitch=wildAnim.y*wildPose.y*wildMotion.y*cos(cycle);
  positionUpdated.y+=(wildShape.z-positionUpdated.z)*pitch;
  wildTurn-=pitch;
`;
const SWIMMER_NORMAL = `
  normalUpdated=normalize(vec3(normalUpdated.x,normalUpdated.y,normalUpdated.z-wildTurn*normalUpdated.y));
`;
const IMPOSTOR = `
  float reach=distance(world3.xyz,wildEye.xyz);
  float pixels=length(world0.xyz)/(reach*wildView.x);
  // Never smaller than a couple of pixels: a distant bird is a speck, not a flicker.
  positionUpdated*=max(1.,wildView.w/pixels);
  positionUpdated.y+=abs(positionUpdated.x)*sin(wildPose.x);
  positionUpdated.x*=cos(wildPose.x);
  vWildUV=(vec2(mod(wildPose.y,wildView.y),floor(wildPose.y/wildView.y))+wildAnim.xy)/wildView.yz;
  vWildCut=mix(.1,.5,clamp(pixels/20.,0.,1.));
`;

export class WildlifeMotionPlugin extends MaterialPluginBase {
  private eyeX = 0;
  private eyeY = 0;
  private eyeZ = 0;
  private pixelAngle = 0.001;
  /** Atlas columns, rows and the minimum drawn size in pixels (impostors only). */
  atlasColumns = 1;
  atlasRows = 1;
  minPixels = 2.2;

  constructor(
    material: StandardMaterial,
    private readonly motionClass: MotionClass,
    private readonly params: MotionParams,
    private readonly atlas: BaseTexture | null = null,
  ) {
    // Babylon caches the compiled effect by defines; each class has its own attributes and code.
    super(material, 'Wildlife motion', 303, { [`AOS_WILD_${motionClass.toUpperCase()}`]: true }, true, true);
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
    if (this.motionClass === 'bird') attributes.push(REST_KIND);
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
      ],
      vertex: 'uniform vec4 wildShape; uniform vec4 wildMotion; uniform vec4 wildEye; uniform vec4 wildView;',
    };
  }

  override bindForSubMesh(buffer: UniformBuffer): void {
    const { shape, motion } = this.params;
    buffer.updateFloat4('wildShape', shape[0], shape[1], shape[2], shape[3]);
    buffer.updateFloat4('wildMotion', motion[0], motion[1], motion[2], motion[3]);
    buffer.updateFloat4('wildEye', this.eyeX, this.eyeY, this.eyeZ, 0);
    buffer.updateFloat4('wildView', this.pixelAngle, this.atlasColumns, this.atlasRows, this.minPixels);
    if (this.atlas) buffer.setTexture('wildAtlas', this.atlas);
  }

  override getCustomCode(stage: string): Record<string, string> {
    const c = this.motionClass;
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
          attribute vec4 ${ANIM_KIND}; attribute vec4 ${POSE_KIND};
          ${c === 'bird' ? `attribute vec3 ${REST_KIND};` : ''}
          ${c === 'impostor' ? 'varying vec2 vWildUV; varying float vWildCut;' : 'float wildTurn;'}`,
        CUSTOM_VERTEX_UPDATE_POSITION: c === 'bird' ? BIRD : c === 'swimmer' ? SWIMMER : IMPOSTOR,
        ...(c === 'impostor' ? {} : { CUSTOM_VERTEX_UPDATE_NORMAL: c === 'bird' ? BIRD_NORMAL : SWIMMER_NORMAL }),
      };
    if (stage !== 'fragment' || c !== 'impostor') return {};
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'uniform sampler2D wildAtlas; varying vec2 vWildUV; varying float vWildCut;',
      // A card has no useful normal of its own: light it from above and from the viewer's side.
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        vec4 paint=texture2D(wildAtlas,vWildUV);
        if(paint.a<vWildCut) discard;
        baseColor.rgb=paint.rgb;
        normalW=normalize(vec3(0.,.75,0.)+.65*viewDirectionW);
      `,
    };
  }
}
