import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { smooth } from '@aos/contracts';

/** Metres above the sea to which the hide still streams with water. */
export function wetLine(second: number) {
  return 2.4 + 21 * (1 - smooth((second - 3.4) / 5));
}

/** The atlas holds a drying hide. Skin near the sea, or fresh out of it,
 * darkens and takes back its gloss. No texture and no extra pass. */
export class WetHide extends MaterialPluginBase {
  line = 2.4;
  sea = 0;
  constructor(material: PBRMaterial) {
    super(material, 'Wet hide', 190, {}, true, true);
  }
  override getUniforms() {
    return { ubo: [{ name: 'hideWater', size: 2, type: 'vec2' }], fragment: 'uniform vec2 hideWater;' };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.updateFloat2('hideWater', this.sea, this.line);
  }
  override getCustomCode(stage: string): Record<string, string> | null {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        float hideDry=smoothstep(.35,1.,(vPositionW.y-hideWater.x)/hideWater.y);
        surfaceAlbedo*=mix(.8,1.,hideDry);
      `,
      '!reflectivityBlock\\(\\s*vReflectivityColor':
        'reflectivityBlock(vReflectivityColor*vec4(1.,mix(.52,1.,hideDry),1.,1.)',
    };
  }
}
