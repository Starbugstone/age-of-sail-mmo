import { Constants } from '@babylonjs/core/Engines/constants';
import type { Engine } from '@babylonjs/core/Engines/engine';
import '@babylonjs/core/Engines/Extensions/engine.rawTexture';
import '@babylonjs/core/Engines/Extensions/engine.renderTarget';
import type { RenderTargetWrapper } from '@babylonjs/core/Engines/renderTargetWrapper';
import { EffectRenderer, EffectWrapper } from '@babylonjs/core/Materials/effectRenderer';
import { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { RawTexture3D } from '@babylonjs/core/Materials/Textures/rawTexture3D';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { QualityPreset } from '@aos/contracts';
import sky from '@shared/data/ocean/sky.json';
import type { DeckPoint } from './cloudDrift';
import noiseUrl from '../art/sky-noise.webp?url';

const glsl = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const { curve, tile } = sky.deck;
/** Width of the shadow map in deck heights: past the range at which cloud shadows fade out. */
export const shadowWindow = 17;

const PLATE = 512;
const SLICES = 64;

/** Everything one panorama of the clouds depends on. */
export interface CloudScene {
  /** Place of the eye on the noise tile, and the slow change of shape. */
  readonly place: DeckPoint;
  readonly churn: number;
  /** Direction of the sun, or of the moon at night. */
  readonly keyX: number;
  readonly keyY: number;
  readonly keyZ: number;
  readonly cumulus: number;
  readonly cirrus: number;
  readonly tower: number;
  readonly overcast: number;
  readonly rain: number;
  /** Lean of the rain with the wind, in deck heights from cloud to sea. */
  readonly leanX: number;
  readonly leanZ: number;
}

const cloudGLSL = `precision highp float;
varying vec2 vUV;
uniform sampler2D plates;
uniform highp sampler3D volume;
uniform vec3 place,key;
uniform vec4 cloud;
const float K=${glsl(curve)},TILE=${glsl(tile)},SIGMA=15.;
vec4 plate(vec2 p){return textureLod(plates,p/TILE,0.);}
// The thin rims of the clouds hide little: a fifth more of the map gives the cover asked for.
float strength(vec4 m){
  float share=1.2*cloud.x;
  return clamp((m.r-1.+share)/(.10+.62*share),0.,1.);
}
// Clouds are far wider than tall; only the heart of a tall cell climbs.
float thickness(vec4 m,float s){
  return .07+.50*s*(2.-s)+cloud.z*1.2*s*s*smoothstep(.55,.95,m.g);
}
// How dense the cloud is at a point: a level base, and a top that swells into rounded heads.
float densityAt(vec3 p,float s,float thick,float lod){
  float y=p.y-1.;
  if(y<=0. || y>=thick*1.25) return 0.;
  vec2 n=textureLod(volume,vec3(p.x,p.y+place.z,p.z)/1.6,lod).rg;
  float top=thick*(.10+.72*n.r+.55*n.g);
  float d=min((top-y)/(.10+.25*thick),s*3.4+(n.r-.5)*.9+(n.g-.5)*.6);
  if(d<=0.) return 0.;
  float e=textureLod(volume,vec3(p.x,p.y-place.z*.5,p.z)/.4,lod+2.).g;
  d-=(1.-smoothstep(0.,1.,d))*((1.-n.g)*.30+(1.-e)*.22);
  return clamp(d*1.6,0.,1.)*smoothstep(0.,.05,y);
}
`;

const skyBakeFragment = `${cloudGLSL}
uniform vec3 wet;
float deckHit(float y,float h){return 2.*h/(y+sqrt(y*y+4.*K*h));}
void main(){
  float azimuth=vUV.x*6.2831853,y=vUV.y*vUV.y,across=sqrt(max(0.,1.-y*y));
  vec3 d=vec3(sin(azimuth)*across,y,cos(azimuth)*across);
  float toward=max(0.,dot(d,key));
  float silver=.66+.26*toward*toward*toward+1.05*pow(toward,20.);
  float jitter=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  float clear=1.;
  vec2 light=vec2(0.);
  float base=deckHit(y,1.);
  // Under the deck: rain falling from the tall cells, and sunlight let through the breaks.
  vec2 slope=key.xz/max(.14,key.y);
  slope*=min(1.,4./max(.001,length(slope)));
  float shaft=0.,weight=0.,span=min(base,18.);
  for(int i=0;i<20;i++){
    float t=span*(float(i)+jitter)/20.;
    vec2 at=place.xy+d.xz*t;
    float h=clamp(y*t+K*t*t,0.,1.);
    float w=exp(-t*.10);
    shaft+=w*(1.-smoothstep(.05,.55,strength(plate(at+slope*(1.-h)))));
    weight+=w;
    if(wet.x>.0 && t>1.1){
      vec4 m=plate(at-wet.yz*(1.-h));
      float cell=smoothstep(1.02-.50*wet.x,1.10-.42*wet.x,m.g*.72+.34*m.r);
      float strands=.45+1.1*plate(at*3.1+7.)[0];
      float a=1.-exp(-cell*strands*span/20.*(.4+1.2*wet.x)*(1.-.35*h));
      light+=clear*a*vec2(.12*silver,.34);
      clear*=1.-a;
    }
  }
  // The cloud layer itself, front to back: long strides through open air, short ones in a cloud.
  float end=min(deckHit(y,1.7+cloud.z*1.4),38.);
  vec3 toKey=normalize(vec3(key.x,max(.07,key.y),key.z));
  float t=base,stride=max(.022,base*FINE);
  // More jitter frays the edges on Low and Medium.
  t+=stride*(.8+jitter);
  bool inside=false;
  for(int i=0;i<STEPS;i++){
    if(t>end || clear<.012) break;
    vec3 p=vec3(place.x+d.x*t,y*t+K*t*t,place.y+d.z*t);
    vec4 m=plate(p.xz);
    float s=strength(m);
    stride=max(.022,t*FINE);
    float thick=thickness(m,s);
    if(s<=0. || p.y>1.+thick*1.25){inside=false;t+=stride*2.6;continue;}
    // A long stride may have carried the ray some way into the cloud: go back to its edge.
    if(!inside){inside=true;t-=stride*1.6;continue;}
    float lod=log2(stride*20.);
    float den=densityAt(p,s,thick,lod);
    if(den>.004){
      float tau=0.,reach=.045;
      for(int j=0;j<LIGHT_STEPS;j++){
        vec3 q=p+toKey*reach;
        vec4 n=plate(q.xz);
        float b=strength(n);
        if(b>0.) tau+=densityAt(q,b,thickness(n,b),lod+float(j)*.7)*reach*.62;
        reach*=1.85;
      }
      tau*=SIGMA;
      float direct=.68*exp(-tau*.60)+.32*exp(-tau*.12);
      direct*=.42+.58*(1.-exp(-den*3.2));
      float open=clamp((p.y-1.)/thick,0.,1.);
      float fill=.47+.53*sqrt(open);
      float a=1.-exp(-den*stride*SIGMA);
      light+=clear*a*vec2(direct*silver,fill);
      clear*=1.-a;
    }
    t+=stride;
  }
  // A closed rain deck above: folded from below, thin where the folds part.
  if(cloud.w>.02){
    vec2 at=place.xy+d.xz*deckHit(y,1.45);
    float folds=plate(at*1.5+3.).a*.5+plate(at*4.1).a*.30+plate(at*.55+9.).g*.34;
    float gap=smoothstep(.40,.74,folds);
    float a=clamp(smoothstep(.03,.62,cloud.w)*(1.18-.30*gap*(1.-cloud.w)),0.,1.);
    light+=clear*a*vec2(.18*silver*gap,mix(.72,.36,cloud.w)+.62*gap*sqrt(gap));
    clear*=1.-a;
  }
  if(cloud.y>.01){
    vec2 at=place.xy+d.xz*deckHit(y,5.6);
    float fibre=plate(at*.62+4.).b,fine=plate(at*1.7+2.).b;
    float a=clamp(cloud.y*(fibre*1.05*(.62+.6*fine)),0.,.85);
    light+=clear*a*vec2(.78*silver,.9);
    clear*=1.-a;
  }
  gl_FragColor=vec4(1.-clear,sqrt(clamp(light.x*.4,0.,1.)),sqrt(clamp(light.y,0.,1.)),shaft/weight);
}`;

const shadowFragment = `${cloudGLSL}
void main(){
  vec2 at=place.xy+(vUV-.5)*${glsl(shadowWindow)};
  float s=strength(plate(at));
  float n=textureLod(volume,vec3(at.x,1.35+place.z,at.y)/2.4,0.).r;
  gl_FragColor=vec4(smoothstep(.02,.62,s*(.55+.75*n)));
}`;

interface Noise {
  readonly plates: Uint8Array;
  readonly volume: Uint8Array;
}
let noise: Promise<Noise> | undefined;

/** The noise plates (art/bake_sky_noise.py), unpacked once: four flat maps and a small volume. */
async function loadNoise(): Promise<Noise> {
  const response = await fetch(noiseUrl);
  if (!response.ok) throw new Error(`Cloud noise: ${response.status}`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = PLATE;
  canvas.height = PLATE * 6;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  image.close();
  const grey = context.getImageData(0, 0, PLATE, PLATE * 6).data;
  const area = PLATE * PLATE;
  const plates = new Uint8Array(area * 4);
  for (let c = 0; c < 4; c++) for (let i = 0; i < area; i++) plates[i * 4 + c] = grey[((c + 2) * area + i) * 4]!;
  const volume = new Uint8Array(SLICES ** 3 * 2);
  let to = 0;
  for (let slice = 0; slice < SLICES; slice++) {
    const corner = ((slice >> 3) * SLICES * PLATE + (slice & 7) * SLICES) * 4;
    for (let y = 0; y < SLICES; y++)
      for (let x = 0; x < SLICES; x++) {
        const from = corner + (y * PLATE + x) * 4;
        volume[to++] = grey[from]!;
        volume[to++] = grey[from + area * 4]!;
      }
  }
  return { plates, volume };
}

interface Target<Job = unknown> {
  readonly wrapper: RenderTargetWrapper;
  readonly texture: BaseTexture;
  /** What a panorama shows. */
  job?: Job;
}

/**
 * Paints the clouds into a panorama a strip at a time, off screen. The dome looks up the last two
 * finished panoramas and fades from one to the next while a third is painted, so the clouds never
 * pop and a frame pays for one strip however rich they are.
 *
 * A panorama wraps round the horizon in x; its height is the square root of the sine of the
 * elevation, which gives the low sky the most rows. Red is opacity; green and blue are the square
 * roots of the sunlight (times 0.4) and the sky light the cloud sends to the eye; alpha is the share
 * of the air below the clouds that stands in the sun.
 */
export class SkyBake<Job extends CloudScene = CloudScene> {
  readonly shadow: BaseTexture;
  /** Zero alpha everywhere: what the dome shows until the first panorama is painted. */
  private readonly blank: RawTexture;
  private readonly shadowTarget: Target;
  private readonly engine: Engine;
  private readonly painter: EffectRenderer;
  private readonly painters = new Map<QualityPreset, EffectWrapper>();
  private readonly shade: EffectWrapper;
  private plateMap: RawTexture | undefined;
  private volume: RawTexture3D | undefined;
  private panoramas: Target<Job>[] = [];
  private size: QualityPreset = 'low';
  private strips = 1;
  private done = 0;
  private painted = 0;
  private job: Job | undefined;
  private disposed = false;
  private readonly restored;

  constructor(
    private readonly scene: Scene,
    private quality: QualityPreset,
  ) {
    this.engine = scene.getEngine() as Engine;
    this.painter = new EffectRenderer(this.engine);
    this.blank = RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene, false, false);
    this.shadowTarget = this.target('cloud shadows', 256, 256, false);
    this.shadow = this.shadowTarget.texture;
    this.shade = this.wrapper('cloud shadow bake', shadowFragment, ['place', 'cloud'], '');
    this.restored = this.engine.onContextRestoredObservable.add(() => {
      this.painted = 0;
      // The new context's panoramas are blank: with no job on show the next update paints a whole one.
      for (const panorama of this.panoramas) panorama.job = undefined;
    });
    noise ??= loadNoise();
    noise
      .then(({ plates, volume }) => {
        if (this.disposed) return;
        const { TEXTUREFORMAT_RGBA, TEXTUREFORMAT_RG } = Constants;
        this.plateMap = new RawTexture(plates, PLATE, PLATE, TEXTUREFORMAT_RGBA, scene, true, false);
        this.volume = new RawTexture3D(
          volume,
          SLICES,
          SLICES,
          SLICES,
          TEXTUREFORMAT_RG,
          scene,
          true,
          false,
          Texture.TRILINEAR_SAMPLINGMODE,
        );
        for (const map of [this.plateMap, this.volume]) map.wrapU = map.wrapV = map.wrapR = Texture.WRAP_ADDRESSMODE;
      })
      .catch((error: unknown) => {
        noise = undefined;
        console.warn('The cloud noise did not load; the sky stays clear.', error);
      });
  }

  /** The noise is loaded and the shaders are compiled. */
  get ready(): boolean {
    return !!this.volume && this.brush(this.quality).effect.isReady() && this.shade.effect.isReady();
  }
  /** At least one panorama has been painted. */
  get shown(): boolean {
    return this.painted > 0;
  }
  get plates(): BaseTexture {
    return this.plateMap ?? this.blank;
  }
  get from(): BaseTexture {
    return this.panoramas[0]?.texture ?? this.blank;
  }
  get to(): BaseTexture {
    return this.panoramas[1]?.texture ?? this.blank;
  }
  /** What each of the two panoramas on show was painted from. */
  get jobs(): readonly [Job | undefined, Job | undefined] {
    return [this.panoramas[0]?.job, this.panoramas[1]?.job];
  }
  /** Share of the next panorama already painted: how far the dome has faded from `from` to `to`. */
  get progress(): number {
    return this.painted > 1 ? this.done / this.strips : 1;
  }

  setQuality(quality: QualityPreset): void {
    this.quality = quality;
  }

  /** Paint a whole panorama now and show it alone: at the start, and after a jump in place or time. */
  paintAll(job: Job): void {
    this.fit();
    this.begin(job);
    this.stroke(0, this.strips);
    this.finish();
    this.painted = 1;
  }

  /** Start the next panorama; `advance` paints it. */
  begin(job: Job): void {
    this.job = job;
    this.done = 0;
  }

  /** Paint up to `strips` more. True when the panorama is complete and on show. */
  advance(strips: number): boolean {
    const count = Math.min(strips, this.strips - this.done);
    if (count > 0) this.stroke(this.done, count);
    this.done += count;
    if (this.done < this.strips) return false;
    this.finish();
    return true;
  }

  /** Frames a panorama is spread over at most. */
  get length(): number {
    return this.strips;
  }

  paintShadow(place: DeckPoint, churn: number, cumulus: number, tower: number): void {
    this.draw(this.shade, this.shadowTarget.wrapper, () => {
      const { effect } = this.shade;
      effect.setFloat3('place', place.x, place.z, churn);
      effect.setFloat4('cloud', cumulus, 0, tower, 0);
      this.bindNoise(this.shade);
    });
  }

  /** Draw a full picture with another module's shader (the reflected sky). */
  draw(brush: EffectWrapper, to: RenderTargetWrapper, bind: () => void): void {
    this.painter.saveStates();
    this.engine.bindFramebuffer(to);
    this.painter.setViewport();
    this.painter.applyEffectWrapper(brush);
    bind();
    this.painter.draw();
    this.engine.unBindFramebuffer(to);
    this.painter.restoreStates();
  }

  target(name: string, width: number, height: number, mips: boolean): Target<never> {
    const wrapper = this.engine.createRenderTargetTexture(
      { width, height },
      {
        generateMipMaps: mips,
        generateDepthBuffer: false,
        generateStencilBuffer: false,
        samplingMode: mips ? Texture.TRILINEAR_SAMPLINGMODE : Texture.BILINEAR_SAMPLINGMODE,
        type: Constants.TEXTURETYPE_UNSIGNED_BYTE,
        format: Constants.TEXTUREFORMAT_RGBA,
      },
    );
    const texture = new BaseTexture(this.scene, wrapper.texture);
    texture.name = name;
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    return { wrapper, texture };
  }

  wrapper(name: string, fragmentShader: string, uniformNames: string[], defines: string, samplers?: string[]) {
    return new EffectWrapper({
      engine: this.engine,
      name,
      fragmentShader,
      uniformNames,
      samplerNames: samplers ?? ['plates', 'volume'],
      defines,
      useShaderStore: false,
    });
  }

  private brush(quality: QualityPreset): EffectWrapper {
    let brush = this.painters.get(quality);
    if (!brush) {
      brush = this.wrapper(
        `sky bake ${quality}`,
        skyBakeFragment,
        ['place', 'key', 'cloud', 'wet'],
        `#define STEPS ${sky.bake[quality].steps}\n#define FINE ${glsl(sky.bake[quality].stride)}\n#define LIGHT_STEPS ${quality === 'low' ? 4 : 5}`,
      );
      this.painters.set(quality, brush);
    }
    return brush;
  }

  /** Give the panoramas the size of the preset in use. */
  private fit(): void {
    if (this.panoramas.length && this.size === this.quality) return;
    for (const old of this.panoramas) old.texture.dispose();
    const { width, height, strip } = sky.bake[this.quality];
    this.size = this.quality;
    this.strips = width / strip;
    this.panoramas = [0, 1, 2].map((i) => {
      const target: Target<Job> = this.target(`clouds ${i}`, width, height, false);
      target.texture.wrapU = Texture.WRAP_ADDRESSMODE;
      return target;
    });
  }

  private stroke(first: number, count: number): void {
    const { job } = this;
    const target = this.panoramas[2]!;
    if (!job) return;
    const brush = this.brush(this.size);
    const { width, height } = sky.bake[this.size];
    const strip = width / this.strips;
    this.engine.enableScissor(first * strip, 0, count * strip, height);
    this.draw(brush, target.wrapper, () => {
      const { effect } = brush;
      effect.setFloat3('place', job.place.x, job.place.z, job.churn);
      effect.setFloat3('key', job.keyX, job.keyY, job.keyZ);
      effect.setFloat4('cloud', job.cumulus, job.cirrus, job.tower, job.overcast);
      effect.setFloat3('wet', job.rain, job.leanX, job.leanZ);
      this.bindNoise(brush);
    });
    this.engine.disableScissor();
  }

  private bindNoise({ effect }: EffectWrapper): void {
    effect.setTexture('plates', this.plateMap!);
    effect.setTexture('volume', this.volume!);
  }

  private finish(): void {
    const [from, to, next] = this.panoramas as [Target<Job>, Target<Job>, Target<Job>];
    next.job = this.job;
    this.panoramas = [to, next, from];
    this.painted++;
    this.done = 0;
  }

  dispose(): void {
    this.disposed = true;
    this.engine.onContextRestoredObservable.remove(this.restored);
    for (const { texture } of [...this.panoramas, this.shadowTarget]) texture.dispose();
    for (const brush of [...this.painters.values(), this.shade]) brush.dispose();
    this.blank.dispose();
    this.plateMap?.dispose();
    this.volume?.dispose();
    this.painter.dispose();
  }
}
