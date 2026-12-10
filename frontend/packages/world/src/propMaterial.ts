import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';

import type { WindState } from '@aos/contracts';
import { limestoneWashGLSL } from './limestone';

/** Break up the canopy edge and exposed bedding at close range. The pigment mip chain
 * averages the marks into the vertex wash as the silhouettes recede offshore. */
export class LittoralPigment extends MaterialPluginBase {
  constructor(
    mat: StandardMaterial,
    private readonly pigment: Texture,
    private readonly stone: boolean,
  ) {
    // Babylon caches the compiled effect by defines. Canopy and talus have different uniform layouts.
    super(mat, 'Littoral pigment', 302, stone ? { AOS_TALUS: true } : { AOS_CANOPY: true }, true, true);
  }
  private east = 0;
  private north = 0;
  private seconds = 0;
  setSway(wind: WindState | undefined, seconds: number, enabled: boolean) {
    const bend = enabled && wind ? Math.min(1, wind.speedMs / 15) : 0;
    this.east = -Math.sin(wind?.fromRad ?? 0) * bend;
    this.north = -Math.cos(wind?.fromRad ?? 0) * bend;
    this.seconds = seconds;
  }
  override getUniforms() {
    return this.stone
      ? {}
      : { ubo: [{ name: 'canopyWind', size: 3, type: 'vec3' }], vertex: 'uniform vec3 canopyWind;' };
  }
  override getSamplers(names: string[]) {
    names.push('propPigment');
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    if (!this.stone) buffer.updateFloat3('canopyWind', this.east, this.north, this.seconds);
    buffer.setTexture('propPigment', this.pigment);
  }
  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex' && !this.stone)
      return {
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
      if(dot(canopyWind.xy,canopyWind.xy)>0.){
        float crown=smoothstep(.15,8.,positionUpdated.y);
        float phase=dot(finalWorld[3].xz,vec2(.071,.095));
        float bend=.29+.14*sin(phase+canopyWind.z*1.7)+.07*sin(2.4*phase-canopyWind.z*2.9);
        worldPos.xz+=canopyWind.xy*crown*bend;
      }`,
      };
    if (stage !== 'fragment') return {};
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'uniform sampler2D propPigment;' + (this.stone ? limestoneWashGLSL : ''),
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: this.stone
        ? `
        vec3 p=vPositionW;
        vec3 grain=texture2D(propPigment,vec2(p.x*.87-p.z*.62,p.y*.84+p.z*.21)/4.3).rgb;
        vec3 broad;vec4 ground;
        sampleLimestone(propPigment,p.xz,broad,ground);
        vec3 chalk=mix(vec3(.40,.365,.32),vec3(.75,.71,.64),.64*grain.r+.36*ground.r);
        float dry=smoothstep(.35,2.9,p.y+.5*(grain.g-.5));
        vec3 crust=chalk*limestoneWash(broad.g,ground.g);
        float fracture=smoothstep(.15,.80,grain.r)*(.42+.58*max(normalW.y,0.));
        vec3 cutFace=vec3(.69,.69,.65)*(.88+.21*(broad.g-.5));
        baseColor.rgb=mix(crust,cutFace,.80*fracture)*(.80+.67*baseColor.r)*mix(vec3(.38,.40,.405),vec3(1.),dry);
      `
        : `
        vec3 p=vPositionW;
        vec2 uv=vec2(p.x*.73-p.z*.64, p.y+(p.x+p.z)*.22);
        vec3 spray=texture2D(propPigment,uv/5.4).rgb;
        float needles=texture2D(propPigment,uv/1.94).b;
        // The baked olive bark ends below -.007 in linear G-R; the darkest leaves start at .004.
        float leaf=smoothstep(-.006,.010,baseColor.g-baseColor.r);
        float tuft=smoothstep(.25,.70,.67*spray.g+.33*needles);
        float rim=abs(dot(normalW,viewDirectionW));
        if(leaf>.65 && rim<.28 && tuft<.44*(1.0-rim/.28)) discard;
        baseColor.rgb*=mix(.85+.28*spray.r,.76+.42*tuft,leaf);
        baseColor.rgb+=leaf*tuft*max(0.,normalW.y)*vec3(.063,.060,.021);
      `,
    };
  }
}
