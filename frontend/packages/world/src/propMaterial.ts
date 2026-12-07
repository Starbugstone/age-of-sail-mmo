import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';

/** Break up the canopy edge and exposed bedding at close range. The pigment mip chain
 * averages the marks into the vertex wash as the silhouettes recede offshore. */
export class LittoralPigment extends MaterialPluginBase {
  constructor(
    mat: StandardMaterial,
    private readonly pigment: Texture,
    private readonly stone: boolean,
  ) {
    super(mat, 'Littoral pigment', 302, {}, true, true);
  }
  override getSamplers(names: string[]) {
    names.push('propPigment');
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.setTexture('propPigment', this.pigment);
  }
  override getCustomCode(stage: string): Record<string, string> {
    if (stage !== 'fragment') return {};
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'uniform sampler2D propPigment;',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: this.stone
        ? `
        vec3 p=vPositionW;
        vec3 grain=texture2D(propPigment,vec2(p.x*.87-p.z*.62,p.y*.84+p.z*.21)/4.3).rgb;
        float bed=texture2D(propPigment,p.xz/7.1).r;
        vec3 chalk=mix(vec3(.47,.415,.35),vec3(.86,.78,.65),.62*grain.r+.38*bed);
        float dry=smoothstep(.35,2.9,p.y+.5*(grain.g-.5));
        baseColor.rgb=chalk*(.68+.54*baseColor.r)*mix(vec3(.38,.40,.405),vec3(1.),dry);
      `
        : `
        vec3 p=vPositionW;
        vec2 uv=vec2(p.x*.73-p.z*.64, p.y+(p.x+p.z)*.22);
        vec3 spray=texture2D(propPigment,uv/5.4).rgb;
        float needles=texture2D(propPigment,uv/1.94).b;
        float leaf=smoothstep(-.01,.04,baseColor.g-baseColor.r);
        float tuft=smoothstep(.25,.70,.67*spray.g+.33*needles);
        float rim=abs(dot(normalW,viewDirectionW));
        if(leaf>.65 && rim<.28 && tuft<.44*(1.0-rim/.28)) discard;
        baseColor.rgb*=mix(.85+.28*spray.r,.76+.42*tuft,leaf);
        baseColor.rgb+=leaf*tuft*max(0.,normalW.y)*vec3(.063,.060,.021);
      `,
    };
  }
}
