import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import type { createEnvironment } from '@aos/ocean';
import { shoulder } from '../atlas/coastalMaterial';
import { coat, stuffLayer } from '../atlas/facadePaint';

/** What a captain sees from a few steps away and nobody sees from the sea: a wet kerb and, on High,
 * worn flagstones and plaster that has come off its bricks. Paving and plaster share their reads
 * of the limewash, because Direct3D pays for a read inside a branch on every pixel. */
const surfaces = `
  quayGloss=0.;
  bool paving=abs(normalW.y)>.97 && abs(vPositionW.y)<.07;
  float broad=.88;
  #ifdef STREET_RICH
  bool plaster=abs(bayUV.z-${coat.plaster}.)<.5;
  vec2 at=paving?vPositionW.xz:bayUV.xy;
  broad=texture2D(diffuseSampler,at*(paving?.031:.17)).r;
  float fine=texture2D(diffuseSampler,at.yx*(paving?.13:.71)+.37).r;
  float runs=texture2D(diffuseSampler,vec2(at.x*1.3,at.y*.045)).r;
  if(paving) baseColor.rgb*=.50+.65*fine;
  else if(plaster){
    float worn=(.86-broad)*3.6+(.87-fine)*.6+.34*exp(-.6*max(0.,vPositionW.y-.7))-.42;
    float open=smoothstep(0.,.09,worn)*facadeNight.z;
    baseColor.rgb*=(.66+.38*runs)*(1.-.24*smoothstep(-.16,0.,worn));
    vec2 across=dFdx(at), up=dFdy(at);
    if(open>.01) baseColor.rgb=mix(baseColor.rgb,textureGrad(facadePaint,vec3(at,${stuffLayer(coat.brick)}.),across,up).rgb*(.62+.5*vColor.g),open*.8);
  }
  #endif
  if(paving){
    float dirt=smoothstep(.93,.80,broad);
    float wet=max(smoothstep(-3.2,-4.6,vPositionW.z+(broad-.88)*11.),quayRain*(.5+.5*dirt));
    baseColor.rgb*=mix(vec3(1.05,1.03,1.),vec3(.83,.79,.76),dirt)*(1.-.40*wet);
    quayGloss=.15+.75*wet;
  }
`;

/** Sunlit paving throws warm light up a wall in shade; the open sky cools what faces up. */
const light = `
  float skyward=.5+.5*normalW.y;
  diffuseBase+=quayBounce*(1.-.72*skyward)*exp(-.06*max(0.,vPositionW.y))+quaySky*.10*skyward;
  ${shoulder}
  color.rgb=max(vec3(0.),mix(vec3(dot(color.rgb,vec3(.3,.59,.11))),color.rgb,1.13));
`;
const gloss = `
  if(quayGloss>0.){
    float graze=pow(1.-max(0.,viewDirectionW.y),4.);
    color.rgb=mix(color.rgb,quaySky,quayGloss*(.05+.75*graze));
  }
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
    if (stage !== 'fragment') return null;
    if (!this.paved) return { CUSTOM_FRAGMENT_BEFORE_FOG: light };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'float quayGloss;',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: surfaces,
      CUSTOM_FRAGMENT_BEFORE_FOG: light + gloss,
    };
  }
}

/** The light of a street on its walls and people. `paved` also wets the kerb and, when
 * `rich`, wears the stone and plaster. It needs `paintFacades` on the same material. */
export const streetLight = (material: StandardMaterial, sky: Sky, paved = false, rich = false) =>
  new StreetLight(material, sky, paved, rich);
