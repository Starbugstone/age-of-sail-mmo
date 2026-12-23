/**
 * Splashes, blows and contact shadows: one pooled mesh of soft quads, one draw. A burst has no
 * memory: the renderer derives its place and progress from the animal's pose each frame, so a paused
 * or stepped lab shows the same as a running one.
 */
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { Color3 } from '@babylonjs/core/Maths/math.color';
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
/** Broken shoulder wash, runoff from a raised fluke, and a dolphin's entry fan. */
export const BURST_WASH = 5;
export const BURST_RUNOFF = 6;
export const BURST_ENTRY = 7;

export class SprayPool {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  /** x, y, z, progress (0–1) per burst. */
  private readonly burst = new Float32Array(MAX_BURSTS * 4);
  /** Horizontal throw of a slanted plume, or the swimmer's unit forward vector. */
  private readonly drift = new Float32Array(MAX_BURSTS * 2);
  /** Radius (m), height (m), kind, seed per burst. */
  private readonly form = new Float32Array(MAX_BURSTS * 4);
  private readonly air = new Color3();
  count = 0;
  spouts = 0;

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
        varying vec3 breakup;
        uniform float fogDensity; uniform float pixelAngle;
        float hash(float n){return fract(sin(n*37.217)*4387.132);}
        void main(){
          // Quad ids are stored half a unit inside each slot. Use integer
          // parity here or the two sides become centre and double-starboard.
          float id=floor(position.z); uv=position.xy;
          int slot=int(id/${PUFFS}.0);
          vec4 b=burst[slot], f=form[slot];
          float q=b.w, seed=id+f.w*91.7;
          float turn=6.2831853*hash(seed);
          vec3 p=b.xyz; float size; shade=0.; breakup=vec3(0.);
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
          if(f.z>3.9 && f.z<5.5){
            // Stagger the feathers of the shark's wake along the wave slope.
            // The whale's wash is broader, and rolls out along the shoulders.
            float rank=(floor(mod(id,${PUFFS}.0)*.5)+.5)*.25;
            float side=mod(id,2.)*2.-1.;
            vec2 forward=drift[slot];
            float wave=sin(6.2831853*q-4.9*rank+side);
            float aft,across;
            if(f.z<4.5){
              aft=(rank-.16)*2.65+uv.y*.61+.11*wave;
              float width=.22+.13*rank+.065*wave;
              across=side*(.13+aft*.31+.085*wave)+width*uv.x;
              p.y+=.036-aft*f.y;
              alpha=f.x*(1.-rank*.82)*.75;
              breakup=vec3(1.,rank*8.+side,wave*.6);
            }else{
              float surge=sin(3.2*f.w-5.*rank+side);
              aft=f.y*(2.*rank-1.+.69*uv.y+.09*surge);
              across=f.x*side*(.91+.30*rank+.14*surge)+(.17+.5*f.x)*uv.x;
              p.y+=.059+.039*surge;
              alpha=q*(.77+.13*surge);
              breakup=vec3(1.,side*7.+rank*5.,-1.6*f.w);
            }
            p.xz+=vec2(forward.y,-forward.x)*across-forward*aft;
            float reachW=distance(p,eye)*fogDensity;
            haze=exp(-reachW*reachW);
            gl_Position=viewProjection*vec4(p,1.);
            // A strip spans several metres on a large whale. Let small
            // intersecting wavelets show through without cutting it in half.
            vec3 sight=eye-p;
            vec4 near=viewProjection*vec4(p+normalize(sight)*min(.32,.08*length(sight)),1.);
            gl_Position.z=near.z*gl_Position.w/max(.001,near.w);
            return;
          }else if(f.z>5.5){
            // A falling curtain from the fluke, or a low fan torn out of the
            // surface on entry. Streaks start and finish at different times.
            vec2 forward=drift[slot];
            float side=mod(id,2.)*2.-1.;
            float rank=(mod(id,${PUFFS}.0)+.5)/${PUFFS}.0;
            float width,span;
            if(f.z<6.5){
              float age=fract(q*12.+hash(seed));
              float fall=age*age;
              float lane=(rank-.5)*2.;
              p.xz+=vec2(forward.y,-forward.x)*lane*f.x-forward*.5*fall;
              p.y+=f.y*(1.-fall)-.11*abs(lane);
              span=min(.72,f.y*.23)*(.76+.33*age);
              width=.055+.116*hash(seed+9.);
              alpha=min(1.,f.y*1.5)*.68*sin(3.14159*age);
              breakup=vec3(3.,rank*11.,age*1.8);
            }else{
              float arc=4.*q*(1.-q);
              float high=f.y*(.28+.72*hash(seed+1.));
              float scatter=f.x*(.36+.65*rank);
              float lateral=side*scatter*(q+.16*uv.y);
              p.xz+=vec2(forward.y,-forward.x)*lateral-forward*scatter*q*(.5+rank);
              p.y+=high*arc+.045;
              width=(.065+.09*rank)*f.x;
              span=high*(.18+.26*arc);
              alpha=.94*(1.-q*q)*smoothstep(0.,.11,q);
              breakup=vec3(3.,rank*4.,-q);
            }
            p+=normalize(cross(vec3(0.,1.,0.),eye-p))*width*uv.x+vec3(0.,span*uv.y,0.);
            float distanceM=distance(p,eye)*fogDensity;
            haze=exp(-distanceM*distanceM);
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
            // Overlapping lengths of one jet. Both ends of every length lean
            // along the exhalation. The root clears first as the cloud lifts.
            float rank=(mod(id,${PUFFS}.0)+.5)/${PUFFS}.0;
            float up=1.-pow(max(0.,1.-5.*q),2.);
            float age=clamp(rank+uv.y*(.14+.15*rank),0.,1.16);
            float travel=age*up+smoothstep(.31,.98,q)*.37;
            p.xz+=drift[slot]*travel+vec2(sin(turn),cos(turn))*f.x*.34*rank*(.28+q);
            p.y+=f.y*travel*(1.+.09*q);
            size=f.x*(.14+1.06*age)*(.85+.80*q);
            size=max(size,.8*pixelAngle*distance(p,eye));
            vec3 ray=eye-p;
            vec3 axis=vec3(drift[slot].x,f.y,drift[slot].y);
            p+=normalize(cross(axis,ray))*uv.x*size;
            alpha=smoothstep(.0,.075,q)*pow(1.-q,1.17)*mix(.91,.42,rank)*smoothstep(rank-.22,rank+.18,up);
            breakup=vec3(2.,rank*6.,-q*2.7);
            float reachB=length(ray)*fogDensity;
            haze=exp(-reachB*reachB);
            gl_Position=viewProjection*vec4(p,1.);
            return;
          }
          vec3 right=normalize(cross(vec3(0.,1.,0.),eye-p));
          p+=right*uv.x*size+vec3(0.,uv.y*size,0.);
          float reach=distance(p,eye)*fogDensity;
          haze=exp(-reach*reach);
          gl_Position=viewProjection*vec4(p,1.);
        }`,
        fragmentSource: `precision highp float; varying vec2 uv; varying float alpha; varying float haze; varying float shade;
        varying vec3 breakup;
        uniform vec3 light,fogColor;
        float grain(vec2 uv){
          vec3 v=fract(uv.xyx*vec3(.1031,.1030,.0973));
          v+=dot(v,v.yzx+33.33);
          return fract((v.x+v.y)*v.z);
        }
        float noiseAt(vec2 uv){
          vec2 n=floor(uv),t=fract(uv);
          t=t*t*(3.-2.*t);
          return mix(mix(grain(n),grain(n+vec2(1.,0.)),t.x),
                     mix(grain(n+vec2(0.,1.)),grain(n+1.),t.x),t.y);
        }
        void main(){
          float disc=max(0.,1.-dot(uv,uv));
          if(breakup.x>.5){
            vec2 at=uv*vec2(3.1,4.8)+breakup.yz;
            float torn=noiseAt(at)*.48+noiseAt(at*2.7)*.32+noiseAt(at*6.8)*.20;
            float coverage;
            if(breakup.x<1.5){
              float core=1.-abs(uv.x+.61*(torn-.5));
              coverage=smoothstep(0.,.6,disc)*(.15+.85*smoothstep(.42,.71,torn*.72+.26*core));
            }else if(breakup.x<2.5){
              coverage=disc*smoothstep(.11,.77,torn+.14*disc);
            }else{
              coverage=disc*smoothstep(.20,.65,torn+.18*disc);
            }
            vec3 tint=mix(vec3(.54,.73,.78),vec3(1.04,1.05,1.03),smoothstep(.24,.62,torn))*light;
            gl_FragColor=vec4(mix(fogColor,tint,haze),alpha*coverage*haze);
            return;
          }
          vec3 tint=mix(vec3(.82,.88,.92)*light,vec3(.05,.045,.04),shade);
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
    this.spouts = 0;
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
    if (kind === BURST_SPOUT) this.spouts++;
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
  apply(scene: Scene, eye: Vector3, light: Vector3, allowed: boolean, pixelAngle: number): boolean {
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
      .setVector3('light', light)
      // The air as the sea and the sky show it: graded, unlike the fog of the scene.
      .setColor3('fogColor', this.air.set(scene.clearColor.r, scene.clearColor.g, scene.clearColor.b))
      .setFloat('fogDensity', scene.fogDensity)
      .setFloat('pixelAngle', pixelAngle);
    return true;
  }

  dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
  }
}
