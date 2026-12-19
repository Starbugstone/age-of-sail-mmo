/**
 * Splashes, blows and contact shadows: one pooled mesh of soft quads, one draw. A burst has no
 * memory: the renderer derives its place and progress from the animal's pose each frame, so a paused
 * or stepped lab shows the same as a running one.
 */
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';

export const MAX_BURSTS = 32;
const PUFFS = 8;

export const BURST_SPLASH = 0;
export const BURST_BLOW = 1;
/** A whale's blow: a tall column that shoots up, hangs and thins. */
export const BURST_SPOUT = 2;
/**
 * The soft dark patch under an animal that stands or lies on the ground: one flat quad on the
 * slope. The scene has no shadow maps, and without it nothing says what the animal stands on.
 */
export const BURST_SHADOW = 3;
export const BURST_WAKE = 4;

export class SprayPool {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  /** x, y, z, progress (0–1) per burst. */
  private readonly burst = new Float32Array(MAX_BURSTS * 4);
  /** Horizontal displacement of the top of a slanted plume, in world metres. */
  private readonly drift = new Float32Array(MAX_BURSTS * 2);
  /** Radius (m), height (m), kind, seed per burst. */
  private readonly form = new Float32Array(MAX_BURSTS * 4);
  count = 0;

  constructor(scene: Scene) {
    const mesh = new Mesh('wildlife spray', scene);
    const positions: number[] = [],
      indices: number[] = [];
    for (let i = 0; i < MAX_BURSTS * PUFFS; i++) {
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
      'wildlife spray',
      scene,
      {
        vertexSource: `precision highp float; attribute vec3 position;
        uniform mat4 viewProjection; uniform vec3 eye; uniform vec4 burst[${MAX_BURSTS}]; uniform vec4 form[${MAX_BURSTS}]; uniform vec2 drift[${MAX_BURSTS}];
        varying vec2 uv; varying float alpha; varying float haze; varying float shade;
        uniform float fogDensity; uniform float pixelAngle;
        float hash(float n){return fract(sin(n*37.217)*4387.132);}
        void main(){
          float id=position.z; uv=position.xy;
          int slot=int(id/${PUFFS}.0);
          vec4 b=burst[slot], f=form[slot];
          float q=b.w, seed=id+f.w*91.7;
          float turn=6.2831853*hash(seed);
          vec3 p=b.xyz; float size; shade=0.;
          if(f.z>2.5 && f.z<3.9){
            // Shadow: the first quad of the burst, laid on the ground along the animal. burst.w is
            // the darkness, form.x the half-length, form.y the half-width, the kind's fraction the
            // rise of the ground ahead and the seed its rise to the right and the heading.
            float heading=floor(f.w)*.0030679616, rightRise=(fract(f.w)-.5)*5., aheadRise=(f.z-3.4)*5.;
            vec2 fwd=vec2(sin(heading),cos(heading));
            float keep=mod(id,${PUFFS}.0)<1.?1.:0.;
            vec2 lay=uv*vec2(f.y,f.x)*keep;
            p.xz+=fwd*lay.y+vec2(fwd.y,-fwd.x)*lay.x;
            p.y+=lay.y*aheadRise+lay.x*rightRise+.03;
            alpha=q*keep; shade=1.;
            float reachS=distance(p,eye)*fogDensity;
            haze=exp(-reachS*reachS);
            gl_Position=viewProjection*vec4(p,1.);
            return;
          }
          if(f.z>3.9){
            // Four overlapping strips on either side of the fin. Lay them on
            // the local slope and let the width breathe with the tail stroke.
            float rank=(floor(mod(id,${PUFFS}.0)*.5)+.5)*.25;
            float side=mod(id,2.)*2.-1.;
            vec2 forward=drift[slot];
            float aft=rank*1.52+uv.y*.42;
            float width=.095+.055*rank+.014*sin(6.2831853*(q-rank));
            float across=side*(.04+aft*.29)+width*uv.x;
            p.xz+=vec2(forward.y,-forward.x)*across-forward*aft;
            p.y+=.037-aft*f.y;
            alpha=f.x*(1.-rank*.82)*.85;
            float reachW=distance(p,eye)*fogDensity;
            haze=exp(-reachW*reachW);
            gl_Position=viewProjection*vec4(p,1.);
            return;
          }else if(f.z<.5){
            // Thrown water: out along a ring, up on a ballistic arc, gone as it falls back.
            float reach=f.x*(.25+.75*hash(seed+7.))*q;
            p.xz+=vec2(sin(turn),cos(turn))*reach;
            p.y+=f.y*(.35+.65*hash(seed+13.))*4.*q*(1.-q)+.04;
            size=f.x*mix(.10,.24,hash(seed+3.))*(.6+.6*q);
            alpha=(1.-q*q)*.72;
            // White water a mile off is smaller than a pixel: keep it one wide, as the spout is.
            size=max(size,.8*pixelAngle*distance(p,eye));
          }else if(f.z<1.5){
            // Breath: a low bushy puff that lifts, spreads and thins.
            p.xz+=vec2(sin(turn),cos(turn))*f.x*.35*q*hash(seed+7.);
            p.y+=f.y*q*(.4+.6*hash(seed+13.));
            size=f.x*(.25+.55*q)*(.6+.4*hash(seed+3.));
            alpha=sin(3.14159*min(1.,q*1.6+.12))*(1.-q)*.42;
          }else{
            // Spout: the puffs stand one above another. The column shoots up in the first fifth of
            // its life, narrow at the foot and wider at the head, then hangs and thins.
            float rank=(mod(id,${PUFFS}.0)+hash(seed+13.))/${PUFFS}.0;
            float up=1.-(1.-min(1.,q*5.))*(1.-min(1.,q*5.));
            p.xz+=vec2(sin(turn),cos(turn))*f.x*.3*rank*(.3+q);
            p.xz+=drift[slot]*rank*up;
            p.y+=f.y*rank*up*(1.+.15*q);
            size=f.x*(.22+.5*rank)*(.7+.6*q);
            alpha=(1.-q)*(1.-q)*mix(.62,.34,rank)*step(rank,up+.1);
            // Seen from miles off the column is thinner than a pixel: keep it one wide.
            size=max(size,.8*pixelAngle*distance(p,eye));
          }
          vec3 right=normalize(cross(vec3(0.,1.,0.),eye-p));
          p+=right*uv.x*size+vec3(0.,uv.y*size,0.);
          float reach=distance(p,eye)*fogDensity;
          haze=exp(-reach*reach);
          gl_Position=viewProjection*vec4(p,1.);
        }`,
        fragmentSource: `precision highp float; varying vec2 uv; varying float alpha; varying float haze; varying float shade;
        uniform float light; uniform vec3 fogColor;
        void main(){
          float disc=max(0.,1.-dot(uv,uv));
          vec3 tint=mix(vec3(.69,.78,.82)*light,vec3(.05,.045,.04),shade);
          gl_FragColor=vec4(mix(fogColor,tint,haze),alpha*mix(disc*disc,disc,shade)*mix(1.,haze,shade));
        }`,
      },
      {
        attributes: ['position'],
        uniforms: ['viewProjection', 'eye', 'burst', 'form', 'drift', 'light', 'fogColor', 'fogDensity', 'pixelAngle'],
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

  /**
   * A contact shadow on the ground at (x, y, z), `halfLengthM` along `heading` and `halfWidthM`
   * across; the ground rises `aheadRise` and `rightRise` metres per metre (each within ±1).
   */
  shadow(
    x: number,
    y: number,
    z: number,
    heading: number,
    halfLengthM: number,
    halfWidthM: number,
    aheadRise: number,
    rightRise: number,
    darkness: number,
  ): void {
    const turns = heading / (2 * Math.PI);
    const step = Math.round((turns - Math.floor(turns)) * 2048) % 2048;
    const clamp = (v: number): number => Math.max(-1, Math.min(1, v));
    this.add(
      x,
      y,
      z,
      Math.max(0.01, Math.min(0.99, darkness)),
      halfLengthM,
      halfWidthM,
      BURST_SHADOW + 0.4 + clamp(aheadRise) / 5,
      step + 0.5 + clamp(rightRise) / 5,
    );
  }

  /** Ignored once the pool is full: nearer animals are written first. */
  add(
    x: number,
    y: number,
    z: number,
    progress: number,
    radiusM: number,
    heightM: number,
    kind: number,
    seed: number,
    dx = 0,
    dz = 0,
  ) {
    if (this.count >= MAX_BURSTS || progress <= 0 || progress >= 1) return;
    this.drift[2 * this.count] = dx;
    this.drift[2 * this.count + 1] = dz;
    const k = this.count++ * 4;
    this.burst[k] = x;
    this.burst[k + 1] = y;
    this.burst[k + 2] = z;
    this.burst[k + 3] = progress;
    this.form[k] = radiusM;
    this.form[k + 1] = heightM;
    this.form[k + 2] = kind;
    this.form[k + 3] = seed;
  }

  /** Returns true when the pool draws this frame. */
  apply(scene: Scene, eye: Vector3, light: number, allowed: boolean, pixelAngle: number): boolean {
    const on = allowed && this.count > 0;
    this.mesh.setEnabled(on);
    if (!on) return false;
    this.mesh.subMeshes[0]!.indexCount = this.count * PUFFS * 6;
    this.material
      .setVector3('eye', eye)
      // Babylon passes the array straight to uniform4fv, which takes a Float32Array without converting.
      .setArray4('burst', this.burst as unknown as number[])
      .setArray2('drift', this.drift as unknown as number[])
      .setArray4('form', this.form as unknown as number[])
      .setFloat('light', light)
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
