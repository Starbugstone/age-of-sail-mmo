import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import type { createEnvironment } from '@aos/ocean';
import { shoulder } from '../atlas/coastalMaterial';
import { coat, stuffLayer } from '../atlas/facadePaint';

/** Everything about the light that changes slowly along a wall is worked out per vertex: a town
 * covers each pixel several times over, and integrated graphics pay for every sum on every one. */
const vertexLight = `
  float skyward=.5+.5*vNormalW.y;
  streetGlow=vec4(quayBounce*(1.-.72*skyward)*exp(-.06*max(0.,vPositionW.y))+quaySky*.10*skyward,0.);
`;

/** Limewash of the flagstones where no picture tells it: its mean, and the dirt that goes with it. */
const evenDirt = 0.33;
const paved = 'abs(NORMAL.y)>.97 && abs(vPositionW.y)<.07';
const wetness = (broad: string) => `max(smoothstep(-3.2,-4.6,vPositionW.z+(${broad}-.88)*11.),quayRain*(.5+.5*dirt))`;
const pavingTint = 'mix(vec3(1.05,1.03,1.),vec3(.83,.79,.76),dirt)*(1.-.40*wet)';

/** A wet kerb, one flagstone at a time. High works it out per pixel instead, in `surfaces`. */
const vertexPaving = `
  #ifndef STREET_RICH
  if(${paved.replace('NORMAL', 'vNormalW')}){
    float dirt=${evenDirt}, wet=${wetness('.88')};
    vColor.rgb*=${pavingTint};
    float graze=pow(1.-max(0.,normalize(vEyePosition.xyz-vPositionW).y),4.);
    streetGlow.a=(.15+.75*wet)*(.05+.75*graze);
  }
  #endif
`;

/** What a captain sees from a few steps away and nobody sees from the sea: worn flagstones, and
 * plaster that has come off its bricks. High only. Paving and plaster share their reads of the
 * limewash, because Direct3D pays for a read inside a branch on every pixel.
 *
 * Plaster falls where a wall gets wet: at its foot, down its corners and under its window sills.
 * One patch at most in each bay of each floor, and most bays have none. */
const surfaces = `
  #ifdef STREET_RICH
  quayGloss=0.;
  bool paving=${paved.replace('NORMAL', 'normalW')};
  float plaster=floor(bayUV.z+.5)-${coat.plaster}.;
  vec2 at=paving?vPositionW.xz:bayUV.xy;
  float broad=texture2D(diffuseSampler,at*(paving?.031:.17)).r;
  float fine=texture2D(diffuseSampler,at.yx*(paving?.13:.71)+.37).r;
  float runs=texture2D(diffuseSampler,vec2(at.x*1.3,at.y*.045)).r;
  if(paving){
    baseColor.rgb*=.50+.65*fine;
    float dirt=smoothstep(.93,.80,broad), wet=${wetness('broad')};
    baseColor.rgb*=${pavingTint};
    quayGloss=.15+.75*wet;
  } else if(plaster>-.5 && plaster<111.5){
    float wide=2.+plaster*.125, side=1.-step(.9,-normalW.z);
    float own=dot(vPositionW.xz,normalW.xz)*1.7+wide;
    // The outline wanders with the brush marks, so that no patch is round.
    vec2 q=4.*at+(broad-.87)*vec2(5.,-4.)+(fine-.87)*vec2(-1.1,1.4);
    float bays=max(1.,floor(wide/3.1)), bay=wide/bays, i=clamp(floor(4.*at.x/bay),0.,bays-1.);
    float storey=floor((4.*at.y+1.2)/3.1);
    vec3 h=fract(sin(vec3(12.99,39.35,73.16)*(i+1.)+vec3(7.23,3.11,5.77)*storey+own)*437.5);
    vec2 middle=vec2((i+.5)*bay+(h.y-.5)*.7,storey<.5?.95:.42+3.1*storey);
    vec2 reach=storey<.5?vec2(.7+.6*h.z,.35+.4*h.y):vec2(.42+.3*h.z,.24+.2*h.y);
    float far=length((q-middle)/reach)+9.*step(storey<.5?.6:.3*side,h.x);
    // One long patch down a corner, on one wall in two.
    float left=step(.5,fract(own*3.7)), edge=mix(wide-q.x,q.x,left);
    vec2 corner=vec2(edge-.35,q.y-1.6-3.*fract(own*5.3))/vec2(.55,1.2);
    far=min(far,length(corner)+9.*step(.5,fract(own*2.3)));
    float open=(1.-smoothstep(.74,1.02,far))*facadeNight.z;
    float damp=exp(-1.1*max(0.,4.*at.y-.7));
    baseColor.rgb*=(.66+.38*runs)*(.82+.18*smoothstep(.95,1.6,far))*(1.-.16*damp);
    vec2 across=dFdx(at), up=dFdy(at);
    if(open>.01){
      // The pictures are courses and joints on clear glass, to lie over the clay or the stone.
      bool clay=fract(own*1.9)<.6;
      vec4 art=textureGrad(facadePaint,vec3(at,clay?${stuffLayer(coat.brick)}.:${stuffLayer(coat.rubble)}.),across,up);
      vec3 under=mix(clay?vec3(.60,.33,.22):vec3(.60,.53,.43),art.rgb,art.a);
      baseColor.rgb=mix(baseColor.rgb,under*fine*(.62+.5*vColor.g),open*.92);
    }
  }
  #endif
`;

/** Sunlit paving throws warm light up a wall in shade; the open sky cools what faces up. */
const light = `
  diffuseBase+=streetGlow.rgb;
  ${shoulder}
  color.rgb=max(vec3(0.),mix(vec3(dot(color.rgb,vec3(.3,.59,.11))),color.rgb,1.13));
`;
const gloss = `
  #ifdef STREET_RICH
  if(quayGloss>0.){
    float graze=pow(1.-max(0.,viewDirectionW.y),4.);
    color.rgb=mix(color.rgb,quaySky,quayGloss*(.05+.75*graze));
  }
  #else
  color.rgb=mix(color.rgb,quaySky,streetGlow.a);
  #endif
`;

type Sky = ReturnType<typeof createEnvironment>;

class StreetLight extends MaterialPluginBase {
  constructor(
    material: StandardMaterial,
    private readonly sky: Sky,
    private readonly paved: boolean,
    rich: boolean,
  ) {
    // Before the painted facades, so that their lamps shine over this light.
    super(material, 'Street light', 285, { STREET_LIGHT: true, STREET_RICH: rich }, true, true);
  }
  override getUniforms() {
    return {
      ubo: [
        { name: 'quayBounce', size: 3, type: 'vec3' },
        { name: 'quaySky', size: 3, type: 'vec3' },
        { name: 'quayRain', size: 1, type: 'float' },
      ],
      vertex: 'uniform vec3 quayBounce,quaySky; uniform float quayRain;',
      fragment: 'uniform vec3 quayBounce,quaySky; uniform float quayRain;',
    };
  }
  override bindForSubMesh(buffer: UniformBuffer, scene: Scene) {
    const { key, directDaylight = 0, environment } = this.sky;
    const { r, g, b } = key.diffuse,
      { fogColor } = scene;
    buffer.updateFloat3('quayBounce', 0.68 * r * directDaylight, 0.54 * g * directDaylight, 0.37 * b * directDaylight);
    buffer.updateFloat3('quaySky', fogColor.r, fogColor.g, fogColor.b);
    buffer.updateFloat('quayRain', Math.min(1, (environment.sky?.rainMm ?? 0) / 1.5));
  }
  override getCustomCode(stage: string): Record<string, string> | null {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying vec4 streetGlow;',
        CUSTOM_VERTEX_MAIN_END: vertexLight + (this.paved ? vertexPaving : ''),
      };
    if (stage !== 'fragment') return null;
    if (!this.paved)
      return { CUSTOM_FRAGMENT_DEFINITIONS: 'varying vec4 streetGlow;', CUSTOM_FRAGMENT_BEFORE_FOG: light };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying vec4 streetGlow; float quayGloss;',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: surfaces,
      CUSTOM_FRAGMENT_BEFORE_FOG: light + gloss,
    };
  }
}

/** The light of a street on its walls and people. `paved` also wets the kerb and, when
 * `rich`, wears the stone and plaster. It needs `paintFacades` on the same material. */
export const streetLight = (material: StandardMaterial, sky: Sky, paved = false, rich = false) =>
  new StreetLight(material, sky, paved, rich);
