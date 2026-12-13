import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';

import type { WindState } from '@aos/contracts';
import type { ElevationField } from './field';
import { limestoneWashGLSL } from './limestone';

/** Break up the canopy edge and exposed bedding at close range. The pigment mip chain
 * averages the marks into the vertex wash as the silhouettes recede offshore. */
export class LittoralPigment extends MaterialPluginBase {
  constructor(
    mat: StandardMaterial,
    private readonly pigment: Texture,
    private readonly site?: { biome: RawTexture; field: ElevationField },
  ) {
    // Babylon caches the compiled effect by defines. Canopy and talus have different uniform layouts.
    super(mat, 'Littoral pigment', 302, site ? { AOS_TALUS: true } : { AOS_CANOPY: true }, true, true);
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
    return this.site
      ? { ubo: [{ name: 'talusMap', size: 4, type: 'vec4' }], vertex: 'uniform vec4 talusMap;' }
      : { ubo: [{ name: 'canopyWind', size: 3, type: 'vec3' }], vertex: 'uniform vec3 canopyWind;' };
  }
  override getSamplers(names: string[]) {
    names.push('propPigment');
    if (this.site) names.push('talusBiome');
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    if (this.site) {
      const { biome, field: f } = this.site;
      buffer.setTexture('talusBiome', biome);
      buffer.updateFloat4(
        'talusMap',
        f.bounds.minX - f.spacing * 0.5,
        f.bounds.minZ - f.spacing * 0.5,
        1 / (f.width * f.spacing),
        1 / (f.height * f.spacing),
      );
    } else buffer.updateFloat3('canopyWind', this.east, this.north, this.seconds);
    buffer.setTexture('propPigment', this.pigment);
  }
  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex' && this.site)
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'uniform sampler2D talusBiome; varying float talusSoil;',
        CUSTOM_VERTEX_MAIN_END: `
          vec4 site=texture2D(talusBiome,(finalWorld[3].xz-talusMap.xy)*talusMap.zw);
          vec2 slope=site.rg*2.-1.;
          talusSoil=site.a*smoothstep(.58,.88,sqrt(max(.002,1.-dot(slope,slope))));
        `,
      };
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
      if(dot(canopyWind.xy,canopyWind.xy)>0.){
        float crown=smoothstep(.15,8.,positionUpdated.y);
        float phase=dot(finalWorld[3].xz,vec2(.071,.095));
        float bend=.29+.14*sin(phase+canopyWind.z*1.7)+.07*sin(2.4*phase-canopyWind.z*2.9);
        float spray=smoothstep(.4,2.4,positionUpdated.y);
        float flutter=sin(phase*3.+dot(positionUpdated.xz,vec2(.71,.56))-canopyWind.z*3.4);
        worldPos.xz+=canopyWind.xy*(crown*bend+.069*spray*flutter);
        worldPos.y+=.036*spray*flutter*length(canopyWind.xy);
      }`,
      };
    if (stage !== 'fragment') return {};
    return {
      CUSTOM_FRAGMENT_DEFINITIONS:
        'uniform sampler2D propPigment;' + (this.site ? 'varying float talusSoil;' + limestoneWashGLSL : ''),
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: this.site
        ? `
        vec3 p=vPositionW;
        vec3 grain=texture2D(propPigment,vec2(p.x*.87-p.z*.62,p.y*.84+p.z*.21)/4.3).rgb;
        vec3 broad;vec4 ground;
        sampleLimestone(propPigment,p.xz,broad,ground);
        vec3 chalk=mix(vec3(.445,.425,.407),vec3(.86,.798,.686),
                       smoothstep(.29,.74,.64*grain.r+.36*ground.r));
        float dry=smoothstep(.35,3.55,p.y+.5*(grain.g-.5));
        float fracture=smoothstep(.15,.80,grain.r)*max(normalW.y,0.);
        vec3 pigment=mix(chalk,vec3(.69,.668,.57),.22*fracture)*limestoneWash(broad.g,ground.g);
        // A block in a scrub pocket carries more lichen in the pores of its weathered face.
        float lichen=smoothstep(.19,.62,talusSoil)*(.80+.20*grain.g)*dry*(1.-.54*max(normalW.y,0.));
        pigment*=mix(vec3(1.),vec3(.69,.716,.60),lichen);
        float vertexShade=min(.98,.65+.48*baseColor.r);
        baseColor.rgb=pigment*vertexShade*mix(vec3(.38,.40,.405),vec3(1.),dry);
      `
        : `
        vec3 p=vPositionW;
        vec2 uv=vec2(p.x*.73-p.z*.64, p.y+(p.x+p.z)*.22);
        vec3 spray=texture2D(propPigment,uv/5.4).rgb;
        float needles=texture2D(propPigment,uv/1.94).b;
        // After display conversion, olive bark stays below -.016 in G-R and leaves start at +.008.
        float leaf=smoothstep(-.006,.010,baseColor.g-baseColor.r);
        float tuft=smoothstep(.25,.70,.67*spray.g+.33*needles);
        float rim=abs(dot(normalW,viewDirectionW));
        if(leaf>.65 && rim<.28 && tuft<.44*(1.0-rim/.28)) discard;
        baseColor.rgb*=mix(.85+.28*spray.r,.68+.58*tuft,leaf);
        baseColor.rgb*=mix(vec3(1.),vec3(.84,.95,.79),leaf);
        baseColor.rgb+=leaf*vec3(.071,.077,.034)*smoothstep(.24,.70,spray.b);
        baseColor.rgb+=leaf*tuft*max(0.,normalW.y)*vec3(.063,.060,.021);
      `,
    };
  }
}
