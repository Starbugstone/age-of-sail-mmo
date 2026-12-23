import { Constants } from '@babylonjs/core/Engines/constants';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { QualityPreset } from '@aos/contracts';
import type { FacadeLayers, FacadeRequest } from './facade.worker';

/** Windows, doors, tiles and stone courses painted on the walls of a town, one texture read
 * for the picture and one more after dark for the lamps behind it. */

/** Texels along one floor of one bay. A phone never comes close enough to see more. */
const facadeTexels = { low: 64, medium: 128, high: 128 } as const;

const pictures = new WeakMap<Scene, ReturnType<typeof openPictures>>();

function openPictures(scene: Scene) {
  const array = (
    data: Uint8Array,
    size: number,
    depth: number,
    format: number,
    mips: boolean,
    filter: number = Texture.NEAREST_SAMPLINGMODE,
  ) => {
    const texture = new RawTexture2DArray(data, size, size, depth, format, scene, mips, false, filter);
    texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
    return texture;
  };
  // A sampler of arrays needs an array from the first frame.
  const held = {
    ready: 0,
    paint: array(new Uint8Array(4), 1, 1, Constants.TEXTUREFORMAT_RGBA, false),
    lights: array(new Uint8Array(1), 1, 1, Constants.TEXTUREFORMAT_R, false),
  };
  let wanted = 0;
  let worker: Worker | undefined;
  function stop() {
    worker?.terminate();
    worker = undefined;
    scene.removePendingData(held);
  }
  /** Fetches the pictures at this size. The ones on the walls stay up until the new ones are here. */
  function load(tile: number) {
    if (tile === wanted) return;
    stop();
    wanted = tile;
    scene.addPendingData(held);
    worker = new Worker(new URL('./facade.worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = () => {
      stop();
      // The next town or change of preset asks again.
      wanted = 0;
    };
    worker.onmessage = ({ data }: MessageEvent<FacadeLayers | null>) => {
      stop();
      if (!data) {
        wanted = 0;
        return;
      }
      const filter = tile > 64 ? Texture.TRILINEAR_SAMPLINGMODE : Texture.BILINEAR_SAMPLINGMODE;
      held.paint.dispose();
      held.lights.dispose();
      held.paint = array(data.paint, data.tile, 256, Constants.TEXTUREFORMAT_RGBA, true, filter);
      held.paint.anisotropicFilteringLevel = tile > 64 ? 4 : 1;
      held.lights = array(data.lights, data.tile / 2, 256, Constants.TEXTUREFORMAT_R, true, filter);
      held.ready = 1;
    };
    const assets = import.meta.env.BASE_URL + 'assets/world/';
    const request: FacadeRequest = {
      paint: new URL(assets + 'facades.webp', location.href).href,
      lights: new URL(assets + 'facade-lights.webp', location.href).href,
      tile,
    };
    worker.postMessage(request);
  }
  scene.onDisposeObservable.addOnce(() => {
    stop();
    held.paint.dispose();
    held.lights.dispose();
  });
  return Object.assign(held, { load });
}

/** How many of the windows of a waking town show a lamp: nearly all at nightfall, few
 * before dawn. `hour` is local solar time. */
export function wakeful(hour: number) {
  const late = (hour + 6) % 24;
  return late < 2 ? 0.86 : Math.max(0.3, 0.86 - 0.14 * (late - 2));
}

export interface TownLight {
  readonly lampLevel: number;
  /** Moves the flags. Left out, they hang still. */
  readonly timeSec?: number;
  readonly environment?: { readonly timeOfDayHours: number };
  /** Towards the sun, and how much of it reaches the walls. Left out, no wall is in the shade. */
  readonly lightDirection?: Vector3;
  readonly directDaylight?: number;
}

const glsl = {
  definitions: `
    varying vec4 bayUV;
    uniform highp sampler2DArray facadePaint;
    uniform highp sampler2DArray facadeLights;
    vec3 facadeGlow;
    float bayHash(vec2 p){
      vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
      q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
  `,
  diffuse: `
    facadeGlow=vec3(0.);
    // Metres above the street, or above the quays for what is no house.
    float coat=floor(bayUV.z+.5), street=vPositionW.y-1.6;
    if(coat<142.5 && facadeNight.z>.5){
      float layer, lit=0.;
      if(coat>127.5) layer=(coat>141.5?10.:coat-128.)*16.+15.;
      else {
        float style=floor(coat*.125), floorKind=coat-8.*style;
        vec2 cell=floor(bayUV.xy), home=floor(cell*.125);
        float h=bayHash(cell+.5), of=bayHash(home+vec2(71.5,13.5)), level=cell.y-8.*home.y;
        street=3.1*(bayUV.y-8.*home.y);
        float pick;
        if(floorKind<.5){
          // One door, then shops, an arcade or a shut front along the rest.
          pick=abs(cell.x-8.*home.x)<.5 ? 1. : of<.3 ? 2. : of<.62 ? (h<.62?3.:2.) : h<.24 ? 2. : 0.;
        } else if(floorKind<1.5){
          float grand=bayHash(home+vec2(3.5,37.5));
          pick=level<1.5 && grand<.5 ? 8. : h<.46 ? 4. : h<.68 ? 5. : h<.88 ? 6. : 7.;
        } else if(floorKind<2.5) pick=of<.55 ? 9. : of<.82 ? 10. : h<.5 ? 9. : 11.;
        else if(floorKind<3.5) pick=h<.42 ? 0. : h<.72 ? 12. : h<.9 ? 13. : 14.;
        else pick=h<.70 ? 12. : h<.82 ? 4. : h<.92 ? 14. : 13.;
        layer=style*16.+pick;
        if(facadeNight.x>.02){
          // Lamps come on one after another. A quiet house keeps one or two, a lively one most.
          float turn=bayHash(cell+vec2(19.5,83.5)), lively=mix(.34,1.15,bayHash(home+vec2(47.5,5.5)));
          float open=floorKind<.5 ? .92 : facadeNight.y*lively;
          lit=step(turn,open)*smoothstep(.62*h,.62*h+.3,facadeNight.x);
          lit*=.62+.5*of;
        }
      }
      vec4 art=texture(facadePaint,vec3(bayUV.xy,layer));
      // Dressed stone shows its joints, no more.
      if(coat>131.5 && coat<132.5) art.a*=.6;
      baseColor.rgb=mix(baseColor.rgb,art.rgb*(.86+.14*baseColor.g),art.a);
      // Stains and shutters grey a wall seen from the sea. The pigment is laid on stronger for it.
      baseColor.rgb=max(vec3(0.),1.296*baseColor.rgb-dot(baseColor.rgb,vec3(.0648,.1274,.0238)));
      // One answer for the whole draw, so that daylight never pays for the second picture.
      if(facadeNight.x>.02){
        float lamp=texture(facadeLights,vec3(bayUV.xy,layer)).r;
        // Far off a window is smaller than a pixel, and still the brightest thing in it.
        float far=smoothstep(350.,2600.,distance(vEyePosition.xyz,vPositionW));
        facadeGlow=lamp*lit*mix(vec3(1.,.55,.19),vec3(1.,.74,.40),fract(layer*.37+7.*lit))*(1.1+1.9*far);
      }
    }
    // Lanterns and open doors warm the foot of every wall along the street.
    float foot=clamp(1.-.07*street,0.,1.);
    foot*=foot;
    facadeGlow+=baseColor.rgb*vec3(1.,.56,.24)*facadeNight.x*.52*foot;
    // By day a wall in the shade is warm at its foot, from the paving, and cool above, from the sky.
    baseColor.rgb*=1.+bayUV.w*mix(vec3(-.10,-.03,.09),vec3(.13,.04,-.06),foot);
  `,
};

export class Facades extends MaterialPluginBase {
  constructor(
    material: StandardMaterial,
    private readonly light: TownLight,
    private readonly pictures: ReturnType<typeof openPictures>,
  ) {
    // Before the air of the coast, so that a lamp fades with its wall.
    super(material, 'Painted facades', 290, { PAINTED_FACADES: true }, true, true);
  }
  override getSamplers(names: string[]) {
    names.push('facadePaint', 'facadeLights');
  }
  override getUniforms() {
    return {
      ubo: [
        { name: 'facadeNight', size: 4, type: 'vec4' },
        { name: 'facadeSun', size: 4, type: 'vec4' },
      ],
      vertex: 'uniform vec4 facadeNight; uniform vec4 facadeSun;',
      fragment: 'uniform vec4 facadeNight;',
    };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    const { lampLevel, environment, lightDirection: sun, directDaylight = 0, timeSec = 0 } = this.light;
    buffer.updateFloat4(
      'facadeNight',
      lampLevel,
      wakeful(environment?.timeOfDayHours ?? 21),
      this.pictures.ready,
      timeSec,
    );
    buffer.updateFloat4('facadeSun', sun?.x ?? 0, sun?.y ?? 0, sun?.z ?? 0, directDaylight);
    buffer.setTexture('facadePaint', this.pictures.paint);
    buffer.setTexture('facadeLights', this.pictures.lights);
  }
  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying vec4 bayUV;',
        CUSTOM_VERTEX_UPDATE_POSITION: `
        // The standard shader drops the alpha of a vertex colour.
        bayUV=vec4(uvUpdated,color.a*255.,0.);
        // The brush marks of the limewash keep their own scale, so no two bays share them.
        if(color.a<.5) uvUpdated*=.61;
        else if(abs(color.a*255.-142.)<.5)
          positionUpdated+=normal*uv.x*.42*sin(facadeNight.w*4.6-uv.x*9.+dot(position.xz,vec2(.13,.17)));`,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: 'bayUV.w=facadeSun.w*clamp(1.-1.7*dot(vNormalW,facadeSun.xyz),0.,1.);',
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: glsl.definitions,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: glsl.diffuse,
      CUSTOM_FRAGMENT_BEFORE_FOG: 'color.rgb+=facadeGlow;',
    };
  }
}

/** Torches at the foot of a great building, which has no painted windows to show after dark. */
class Torchlight extends MaterialPluginBase {
  constructor(
    material: StandardMaterial,
    private readonly light: TownLight,
  ) {
    super(material, 'Torchlight', 290, { TORCHLIGHT: true }, true, true);
  }
  override getUniforms() {
    return { ubo: [{ name: 'torches', size: 1, type: 'float' }], fragment: 'uniform float torches;' };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.updateFloat('torches', this.light.lampLevel);
  }
  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex') return {};
    return {
      CUSTOM_FRAGMENT_BEFORE_FOG: `
      color.rgb+=baseColor.rgb*vec3(1.,.56,.24)*torches*(.10+.46*exp(-max(0.,vPositionW.y-1.6)*.055));`,
    };
  }
}

export const torchlight = (material: StandardMaterial, light: TownLight) => new Torchlight(material, light);

/** Paint the houses of a town. Call before the material is first drawn. The walls stay
 * plain until the pictures arrive. */
export function paintFacades(scene: Scene, material: StandardMaterial, light: TownLight, quality: QualityPreset) {
  let held = pictures.get(scene);
  if (!held) pictures.set(scene, (held = openPictures(scene)));
  held.load(facadeTexels[quality]);
  return new Facades(material, light, held);
}

/** Change the size of the pictures already on the walls. */
export function setFacadeQuality(scene: Scene, quality: QualityPreset) {
  pictures.get(scene)?.load(facadeTexels[quality]);
}
