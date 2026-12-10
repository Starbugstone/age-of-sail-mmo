import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import type { EnvironmentSystem, QualityPreset } from '@aos/contracts';
import type { ElevationField } from './field';

// The lab sun crosses the southern sky. At either horizon its horizontal bearing is 22° south of east/west.
const bearings = [
  [0.93, -0.36],
  [0, -1],
  [-0.93, -0.36],
  [0, 1],
] as const;

/** Sine of the highest ridge angle along each bearing. Open sky encodes as zero. */
export function ridgeHorizons(field: Pick<ElevationField, 'metres' | 'width' | 'height' | 'spacing'>) {
  const { width, height, spacing, metres } = field;
  const stride = 4;
  const w = Math.ceil((width - 1) / stride) + 1,
    h = Math.ceil((height - 1) / stride) + 1;
  const pixels = new Uint8Array(w * h * 4);
  for (let row = 0; row < h; row++)
    for (let col = 0; col < w; col++) {
      const x = Math.min(width - 1, col * stride),
        z = Math.min(height - 1, row * stride);
      const y = metres[z * width + x]!;
      if (y < -8) continue;
      for (const [i, [east, north]] of bearings.entries()) {
        let rise = 0;
        for (const posts of [2, 5, 10, 19, 34, 58, 95]) {
          const ix = Math.max(0, Math.min(width - 1, Math.round(x + posts * east)));
          const iz = Math.max(0, Math.min(height - 1, Math.round(z + posts * north)));
          rise = Math.max(rise, (metres[iz * width + ix]! - y - 2) / (spacing * posts));
        }
        pixels[(row * w + col) * 4 + i] = Math.round((255 * rise) / Math.sqrt(1 + rise * rise));
      }
    }
  return { pixels, w, h, stride };
}

export function createLandLight(scene: Scene, field: ElevationField, environment: EnvironmentSystem | undefined) {
  const { pixels, w, h, stride } = ridgeHorizons(field);
  const texture = RawTexture.CreateRGBATexture(pixels, w, h, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  texture.name = 'Southern ridge horizons and northern sky';
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  const pitch = field.spacing * stride;
  let strength = 1;
  class LandLight extends MaterialPluginBase {
    constructor(mat: StandardMaterial) {
      super(mat, 'Island skylight', 304, {}, true, true);
    }
    override getSamplers(names: string[]) {
      names.push('landHorizons');
    }
    override getUniforms() {
      return {
        ubo: [
          { name: 'landMap', size: 4, type: 'vec4' },
          { name: 'landDirect', size: 1, type: 'float' },
          { name: 'landKey', size: 4, type: 'vec4' },
        ],
        vertex: 'uniform vec4 landMap,landKey; uniform float landDirect;',
      };
    }
    override bindForSubMesh(buffer: UniformBuffer) {
      const dir = environment?.lightDirection;
      buffer.updateFloat('landDirect', environment?.directDaylight ?? 1);
      buffer.setTexture('landHorizons', texture);
      buffer.updateFloat4(
        'landMap',
        field.bounds.minX - pitch * 0.5,
        field.bounds.minZ - pitch * 0.5,
        1 / (pitch * w),
        1 / (pitch * h),
      );
      buffer.updateFloat4('landKey', dir?.x ?? 0, dir?.y ?? 1, dir?.z ?? 0, strength);
    }
    override getCustomCode(stage: string): Record<string, string> {
      if (stage === 'vertex')
        return {
          CUSTOM_VERTEX_DEFINITIONS: 'uniform sampler2D landHorizons; varying vec2 ridgeShade;',
          CUSTOM_VERTEX_MAIN_END: `
          ridgeShade=vec2(0.);
          if(landKey.w>.0){
            vec4 ridge=texture2D(landHorizons,(worldPos.xz-landMap.xy)*landMap.zw);
            float across=clamp(abs(landKey.x)/max(.001,-landKey.z)*.39,0.,1.);
            float angle=mix(ridge.g,landKey.x>0.?ridge.r:ridge.b,across);
            ridgeShade.x=landDirect*smoothstep(-.075,.075,angle-max(.001,landKey.y))*smoothstep(.0,.08,angle);
            ridgeShade.y=dot(ridge,vec4(.25));
          }`,
        };
      return {
        // StandardMaterial routes point and directional lights through computeLighting.
        // Its light data has w=1 for directional lights, 0 for points. Sky fill has its own function.
        CUSTOM_FRAGMENT_DEFINITIONS: `
          varying vec2 ridgeShade;
          #define computeLighting(v,n,d,c,s,r,g) computeLighting(v,n,d,(c)*(1.-.62*(d).w*ridgeShade.x),(s)*(1.-.62*(d).w*ridgeShade.x),r,g)
        `,
        CUSTOM_FRAGMENT_BEFORE_LIGHTS: 'baseColor.rgb*=1.-.12*ridgeShade.y;',
      };
    }
  }
  return {
    attach: (mat: StandardMaterial) => new LandLight(mat),
    setQuality(q: QualityPreset) {
      strength = q === 'low' ? 0 : 1;
    },
    dispose() {
      texture.dispose();
    },
  };
}
