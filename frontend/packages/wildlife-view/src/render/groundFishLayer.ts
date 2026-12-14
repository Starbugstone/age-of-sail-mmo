/**
 * Shallow fish seen through the sea. One dynamic mesh for both grounds, with room for every
 * individual allowed by the wildlife budget. No textures or additional surface samples.
 */
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MAX_WILDLIFE_ANIMALS } from '@aos/contracts';
import type { GroundFishPose } from '../groundFish';

const vertexSource = `precision highp float;
  attribute vec3 position;
  attribute vec4 place, form;
  uniform mat4 viewProjection;
  uniform vec3 eye;
  uniform float fogDensity, pixelAngle, liftM, rangeM;
  varying vec2 uv, sea, school;
  varying vec4 look, fade;
  void main(){
    uv=position.xy;
    vec3 centre=place.xyz;
    vec3 ray=eye-centre;
    float reach=max(.01,length(ray));
    float rise=clamp(ray.y/reach,0.,1.);
    vec2 fwd=vec2(sin(place.w),cos(place.w));
    vec2 right=vec2(fwd.y,-fwd.x);
    // Keep a slender flank visible even from the low chase view. A fish has some vertical
    // thickness, so a broadside keeps its profile as the horizontal plane foreshortens.
    // At arm's length the projected body can fill a fifth of the frame. Let the sky reflection
    // take over there and at a grazing angle, while retaining the silhouette at sailing distance.
    float close=smoothstep(.058,.125,form.x/reach);
    float steep=smoothstep(.035,.27,rise);
    // At sailing scale the flank can be only two pixels across. Keep the ribbon legible
    // against the sky reflection, then return to the slimmer, softer profile beside the net.
    float distant=1.-smoothstep(.032,.068,form.x/reach);
    float reef=1.-step(2.,form.x);
    school=vec2(distant,reef);
    float lengthM=max(form.x*(1.-.14*close),7.*pixelAngle*reach);
    float breadth=.34+distant*(.035+.045*reef);
    vec2 offset=(fwd*uv.y*.64+right*uv.x*breadth)*lengthM;
    sea=centre.xz+offset;
    vec3 p=centre+vec3(offset.x,-mix(.27,.12,close)*dot(offset,ray.xz/reach),offset.y);
    gl_Position=viewProjection*vec4(p,1.);
    // Allow crests to hide the closest fish. Limit the depth bias along the ray so that a
    // nearly horizontal sight line cannot pull them in front of the hull or the catch.
    float bias=min(2.4,liftM*mix(1.,.26,close)/max(.10,rise));
    vec4 near=viewProjection*vec4(p+(eye-p)*min(.25,bias/reach),1.);
    gl_Position.z=near.z/near.w*gl_Position.w;
    float inRange=1.-smoothstep(.62*rangeM,rangeM,reach);
    float haze=reach*fogDensity;
    look=vec4(form.yzw,dot(right,ray.xz/reach));
    fade=vec4(inRange*(1.-.93*close),exp(-haze*haze),steep,position.z);
  }`;

const fragmentSource = `precision highp float;
  varying vec2 uv, sea, school;
  varying vec4 look, fade;
  uniform float light, visibility;
  uniform vec3 fogColor;
  void main(){
    float depth=look.x, roll=look.y, beat=look.z;
    float distant=school.x, reef=school.y;
    // Head at +1. The tail beats widen from the caudal peduncle to the fork.
    float y=uv.y*1.28+.02;
    float bend=beat*.21*pow(max(0.,-y),2.);
    // The moving fish pass under small bands of refracted light.
    float fold=sin(dot(sea,vec2(2.6,-7.3))+.9*sin(dot(sea,vec2(5.,3.))));
    float x=uv.x-bend+.046*fold;
    float side=abs(x);
    float aa=clamp(.58*fwidth(x)+.08*depth,.078,.28);
    float along=(y-.16)/.84;
    float body=sqrt(max(0.,1.-along*along))*(.36+.14*along);
    float flank=1.-smoothstep(body-aa,body+aa,side);
    flank*=smoothstep(-.73,-.47,y)*(1.-smoothstep(.77,1.03,y));
    // Swept pectorals and a crescent tail. Both lobes narrow towards the tips.
    float finWidth=max(0.,.21-.29*side);
    float fin=1.-smoothstep(finWidth-.07,finWidth+.09,abs(y-.32+.94*side*side));
    fin*=1.-smoothstep(.48,.71,side);
    float tailWidth=max(0.,.14-.18*side);
    float fork=1.-smoothstep(tailWidth-.07,tailWidth+.09,abs(y+.62+.83*side*side));
    fork*=1.-smoothstep(.46,.69,side);
    float outline=max(.84*max(fork,fin),flank);
    // Cobalt spine, blue-green shoulder and a slim streak of reflected light on one side.
    float facing=x*clamp(4.*look.w,-1.,1.)/max(.10,body);
    float ridge=1.-smoothstep(.05,.59,abs(facing-.40+.2*roll));
    float cheek=smoothstep(-.6,.5,y)*(1.-smoothstep(.58,.93,y));
    float shine=.48*ridge+.29*smoothstep(-.2,.90,facing)+.19*cheek;
    vec3 back=mix(vec3(.016,.095,.16),vec3(.024,.164,.225),depth);
    vec3 silver=mix(vec3(.5,.84,.86),vec3(.79,.95,.93),roll);
    silver=mix(silver,mix(vec3(.76,.94,.98),vec3(.96,.93,.72),reef),distant);
    float gleam=(shine+.105*fold)*(.94-.24*depth)+roll*(.41+.36*ridge);
    // A broad band of pearl beside the darker spine survives minification. Catch a little
    // light on the fork too so it separates from the dark water between crests.
    float pearl=.27+.25*cheek+.31*ridge+.12*fold;
    gleam=mix(gleam,pearl*(1.-.28*depth)+.50*roll,distant);
    float sheen=max(clamp(gleam,0.,1.)*flank,distant*fork*(.27+.2*roll));
    vec3 colour=mix(back,silver,sheen)*(.35+.65*light);
    float alpha=outline*(.92-.26*depth+distant*(.05+.14*depth))*mix(.37,1.,fade.z);
    // A rolling shoulder pushes a short broken pair of bow waves and a silvery tail trace.
    // These are quiet surface scratches, distinct from a feeding bout's churn and spray.
    float shoulder=abs(side-.32-.29*(.80-y));
    float arc=(1.-smoothstep(.025,.055+aa+.10*distant,shoulder))*smoothstep(-.7,.1,y)*(1.-smoothstep(.52,.92,y));
    float trail=(1.-smoothstep(.045,.1+aa,abs(side-.13+.12*(y+1.))))*
      smoothstep(-1.26,-1.03,y)*(1.-smoothstep(-.88,-.75,y));
    float glint=max(arc,trail)*mix(roll,sqrt(roll),distant)*(.72+.28*fold);
    colour=mix(colour,vec3(.84,.95,.94)*light,glint);
    alpha=max(alpha,.76*glint);
    float visible=mix(visibility,sqrt(visibility),.6+.4*roll);
    gl_FragColor=vec4(mix(fogColor,colour,fade.y),alpha*visible*fade.x*fade.y*fade.w);
  }`;

export class GroundFishLayer {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  /** Dynamic attributes instead of uniform arrays so even High fits WebGL 2's minimum limits. */
  private readonly place = new Float32Array(MAX_WILDLIFE_ANIMALS * 16);
  private readonly form = new Float32Array(MAX_WILDLIFE_ANIMALS * 16);
  private readonly positions = new Float32Array(MAX_WILDLIFE_ANIMALS * 12);
  count = 0;

  constructor(scene: Scene) {
    const mesh = new Mesh('wildlife ground fish', scene);
    const indices: number[] = [];
    for (let i = 0; i < MAX_WILDLIFE_ANIMALS; i++) {
      this.positions.set([-1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1], i * 12);
      const k = 4 * i;
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    const data = new VertexData();
    data.positions = this.positions;
    data.indices = indices;
    data.applyToMesh(mesh, true);
    mesh.setVerticesData('place', this.place, true, 4);
    mesh.setVerticesData('form', this.form, true, 4);
    mesh.subMeshes[0]!.setBoundingInfo(mesh.getBoundingInfo());
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isPickable = false;
    // The cork line, wet netting and airborne spray must composite over submerged bodies.
    mesh.alphaIndex = -1;
    mesh.setEnabled(false);
    this.material = new ShaderMaterial(
      'wildlife ground fish',
      scene,
      { vertexSource, fragmentSource },
      {
        attributes: ['position', 'place', 'form'],
        uniforms: [
          'viewProjection',
          'eye',
          'light',
          'visibility',
          'liftM',
          'rangeM',
          'fogColor',
          'fogDensity',
          'pixelAngle',
        ],
        needAlphaBlending: true,
      },
    );
    this.material.backFaceCulling = false;
    this.material.disableDepthWrite = true;
    mesh.material = this.material;
    this.mesh = mesh;
  }

  begin(): void {
    this.count = 0;
  }

  fish(x: number, y: number, z: number, fish: GroundFishPose, fade: number): void {
    for (let i = this.count * 4; i < this.count * 4 + 4; i++) {
      const k = i * 4;
      this.place[k] = x;
      this.place[k + 1] = y;
      this.place[k + 2] = z;
      this.place[k + 3] = fish.headingRad % (2 * Math.PI);
      this.form[k] = fish.lengthM;
      this.form[k + 1] = fish.depthM / 3.5;
      this.form[k + 2] = fish.flash;
      this.form[k + 3] = fish.tail;
      this.positions[i * 3 + 2] = fade;
    }
    this.count++;
  }

  /** Returns true when the layer draws this frame. */
  apply(
    scene: Scene,
    eye: Vector3,
    light: number,
    visibility: number,
    liftM: number,
    rangeM: number,
    pixelAngle: number,
  ): boolean {
    const on = this.count > 0;
    this.mesh.setEnabled(on);
    if (!on) return false;
    this.mesh.subMeshes[0]!.indexCount = this.count * 6;
    this.mesh.updateVerticesData('position', this.positions);
    this.mesh.updateVerticesData('place', this.place);
    this.mesh.updateVerticesData('form', this.form);
    this.material
      .setVector3('eye', eye)
      .setFloat('light', light)
      .setFloat('visibility', visibility)
      .setFloat('liftM', liftM)
      .setFloat('rangeM', rangeM)
      .setColor3('fogColor', scene.fogColor)
      .setFloat('fogDensity', scene.fogDensity)
      .setFloat('pixelAngle', pixelAngle);
    return true;
  }

  dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
  }
}
