/**
 * Fish seen through the surface on a fishing ground (docs/wildlife.md §9.9): one pooled mesh of
 * quads, one draw, no wave samples of its own. A quad is a big fish's shadow, a school of small
 * fish, a glint or a ripple. Like the spray pool it has no memory: `../groundFishView.ts` writes
 * every quad from the clock each frame.
 *
 * The quads lie flat at the height they are given. The sea heaves through that plane, so each
 * vertex's depth is taken from a point `liftM` nearer the camera in height: a crest never cuts a
 * shadow that would be seen through it.
 */
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';

export const MAX_GROUND_QUADS = 64;

export const QUAD_FISH = 0;
export const QUAD_SCHOOL = 1;
export const QUAD_GLINT = 2;
export const QUAD_RIPPLE = 3;

export class GroundFishLayer {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  /** x, y, z, heading per quad. */
  readonly place = new Float32Array(MAX_GROUND_QUADS * 4);
  /** Half-length or radius (m), half-width (m) or seed, kind, one value of the kind's own. */
  readonly form = new Float32Array(MAX_GROUND_QUADS * 4);
  count = 0;

  constructor(scene: Scene) {
    const mesh = new Mesh('wildlife ground fish', scene);
    const positions: number[] = [],
      indices: number[] = [];
    for (let i = 0; i < MAX_GROUND_QUADS; i++) {
      for (const [x, y] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ])
        positions.push(x!, y!, i + 0.5);
      const k = 4 * i;
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.applyToMesh(mesh);
    mesh.subMeshes[0]!.setBoundingInfo(mesh.getBoundingInfo());
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    this.material = new ShaderMaterial(
      'wildlife ground fish',
      scene,
      {
        vertexSource: `precision highp float; attribute vec3 position;
        uniform mat4 viewProjection; uniform vec3 eye; uniform vec4 place[${MAX_GROUND_QUADS}]; uniform vec4 form[${MAX_GROUND_QUADS}];
        uniform float fogDensity, pixelAngle, liftM, rangeM;
        varying vec2 uv; varying vec4 look; varying vec4 fade;
        void main(){
          int slot=int(position.z); uv=position.xy;
          vec4 a=place[slot], f=form[slot];
          vec3 p=a.xyz; float kind=f.z;
          float far=distance(p,eye);
          if(kind>1.5&&kind<2.5){
            // A glint stands up to the camera and is never thinner than a pixel.
            float size=max(f.x,1.1*pixelAngle*far);
            vec3 right=normalize(cross(vec3(0.,1.,0.),eye-p));
            p+=right*uv.x*size+vec3(0.,(uv.y+1.)*size,0.);
          }else{
            vec2 fwd=vec2(sin(a.w),cos(a.w));
            float across=kind<.5?f.y:f.x;
            p.xz+=fwd*uv.y*f.x+vec2(fwd.y,-fwd.x)*uv.x*across;
          }
          vec3 ray=eye-p; float reach=max(.01,length(ray));
          float rise=(eye.y-p.y)/reach;
          gl_Position=viewProjection*vec4(p,1.);
          vec4 near=viewProjection*vec4(p+ray/reach*min(.6*reach,liftM/max(.05,rise)),1.);
          gl_Position.z=near.z/near.w*gl_Position.w;
          float inRange=1.-smoothstep(.62*rangeM,rangeM,far);
          // A shadow under the surface is lost in the sky's reflection along a low line of sight.
          float steep=smoothstep(.012,.13,rise);
          float haze=reach*fogDensity;
          look=vec4(kind,f.w,f.x,f.y);
          fade=vec4(inRange*steep,inRange*mix(.55,1.,steep),exp(-haze*haze),far);
        }`,
        fragmentSource: `precision highp float; varying vec2 uv; varying vec4 look; varying vec4 fade;
        uniform float light, visibility, clock; uniform vec3 fogColor;
        float hash(vec2 n){return fract(sin(dot(n,vec2(127.1,311.7)))*43758.5453);}
        void main(){
          float kind=look.x, q=look.y;
          vec3 dark=vec3(.022,.055,.08)*(.45+.55*light), silver=vec3(.82,.88,.9)*light;
          vec3 colour=dark; float alpha=0.;
          if(kind<.5){
            // A big fish from above: head at +1, a lunate tail at -1. The deeper it is the softer.
            float depth=floor(q)/99., flash=clamp((fract(q)-.25)*2.,0.,1.);
            float y=uv.y, x=abs(uv.x);
            float along=(y-.2)/.78;
            float body=.8*sqrt(max(0.,1.-along*along));
            float t=clamp((-.5-y)/.5,0.,1.);
            float tail=step(y,-.5)*mix(.1,.95,t*t);
            float width=max(body,tail);
            float blur=mix(.14,.62,depth);
            float inside=width>.001?smoothstep(0.,blur,1.-x/width):0.;
            float notch=max(0.,t-.45)*1.4;
            inside*=mix(1.,smoothstep(-.06,.1,x-notch),step(.001,notch));
            alpha=inside*mix(.62,.2,depth)*visibility*fade.x;
            // The flank it shows as it rolls near the surface.
            float flank=flash*inside*step(-.55,y)*(1.-.5*x/max(width,.001));
            colour=mix(dark,silver,flank);
            alpha=max(alpha,flank*.9*fade.y*(.4+.6*visibility));
          }else if(kind<1.5){
            // A school of small fish milling round its centre: rings of dashes, and a soft shade
            // that is all that is left of them from further off.
            float r=length(uv);
            if(r>=1.)discard;
            float metres=r*look.z, ring=floor(metres/.5), ringR=(ring+.5)*.5, seed=look.w;
            float arc=atan(uv.x,uv.y)*ringR+clock*(.35+.3*hash(vec2(ring,seed)));
            vec2 id=vec2(ring*17.+seed,floor(arc/.9));
            float lengthways=fract(arc/.9)-.5, sideways=fract(metres/.5)-.5+(hash(id)-.5)*.4;
            float dash=(1.-smoothstep(.16,.24,abs(lengthways)))*(1.-smoothstep(.1,.2,abs(sideways)))*step(.3,hash(id+3.1));
            float soft=(1.-r*r)*(1.-r*r);
            float detail=1.-smoothstep(45.,120.,fade.w);
            float turned=step(.88,hash(id+floor(clock*1.5+7.*hash(id+1.7))))*dash*detail;
            colour=mix(dark,silver,turned);
            alpha=(soft*.2+dash*smoothstep(1.,.7,r)*.5*detail)*visibility*fade.x;
            alpha=max(alpha,turned*.8*fade.y*visibility);
          }else if(kind<2.5){
            float disc=max(0.,1.-dot(uv,uv));
            colour=silver;
            alpha=disc*disc*q*fade.y*(.35+.65*visibility);
          }else{
            // Where a school touches the surface: two rings running out.
            float r=length(uv);
            float ring=smoothstep(.66,.82,r)*(1.-smoothstep(.88,1.,r))+.5*smoothstep(.3,.42,r)*(1.-smoothstep(.46,.56,r));
            colour=vec3(.7,.8,.85)*light;
            alpha=ring*q*.4*fade.y;
          }
          gl_FragColor=vec4(mix(fogColor,colour,fade.z),alpha*fade.z);
        }`,
      },
      {
        attributes: ['position'],
        uniforms: [
          'viewProjection',
          'eye',
          'place',
          'form',
          'light',
          'visibility',
          'clock',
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

  private add(
    x: number,
    y: number,
    z: number,
    heading: number,
    a: number,
    b: number,
    kind: number,
    own: number,
  ): boolean {
    if (this.count >= MAX_GROUND_QUADS) return false;
    const k = this.count++ * 4;
    this.place[k] = x;
    this.place[k + 1] = y;
    this.place[k + 2] = z;
    this.place[k + 3] = heading;
    this.form[k] = a;
    this.form[k + 1] = b;
    this.form[k + 2] = kind;
    this.form[k + 3] = own;
    return true;
  }

  /** A fish `lengthM` long seen from above; `depth` 0 (at the surface) to 1, `flash` 0–1 of its flank showing. */
  fish(x: number, y: number, z: number, heading: number, lengthM: number, depth: number, flash: number): boolean {
    const d = Math.max(0, Math.min(1, depth)),
      f = Math.max(0, Math.min(1, flash));
    return this.add(
      x,
      y,
      z,
      heading,
      lengthM / 2,
      lengthM * (0.2 + 0.05 * f),
      QUAD_FISH,
      Math.floor(d * 99) + 0.25 + 0.5 * f,
    );
  }

  /** A school of small fish `radiusM` across from its centre; `seed` tells one school from the next. */
  school(x: number, y: number, z: number, radiusM: number, seed: number): boolean {
    return this.add(x, y, z, 0, radiusM, seed, QUAD_SCHOOL, 0);
  }

  glint(x: number, y: number, z: number, sizeM: number, brightness: number): boolean {
    return brightness > 0.02 && this.add(x, y, z, 0, sizeM, 0, QUAD_GLINT, Math.min(1, brightness));
  }

  ripple(x: number, y: number, z: number, radiusM: number, strength: number): boolean {
    return strength > 0.02 && this.add(x, y, z, 0, radiusM, 0, QUAD_RIPPLE, Math.min(1, strength));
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
    clock: number,
    allowed: boolean,
  ): boolean {
    const on = allowed && this.count > 0;
    this.mesh.setEnabled(on);
    if (!on) return false;
    this.mesh.subMeshes[0]!.indexCount = this.count * 6;
    this.material
      .setVector3('eye', eye)
      // Babylon passes the array straight to uniform4fv, which takes a Float32Array without converting.
      .setArray4('place', this.place as unknown as number[])
      .setArray4('form', this.form as unknown as number[])
      .setFloat('light', light)
      .setFloat('visibility', visibility)
      .setFloat('clock', clock % 4096)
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
