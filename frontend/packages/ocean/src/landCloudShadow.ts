import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { EnvironmentSystem } from '@aos/contracts';
import { cloudShadowGLSL, cloudShadowLook } from './cloudShadow';
import { MarineOptics } from './sky';

/** Where a land material looks the cloud shadows up: nowhere, once a vertex or at every pixel. */
export type CloudShadowMode = 'off' | 'vertex' | 'pixel';

/**
 * The clouds' shadows for a land material plugin, from the same deck, drift and anchor as the sea
 * (cloudShadow.ts). Add `sampler` and `ubo` to the plugin, `declarations` to its uniform strings
 * and `glsl` to each shader stage that looks the shadow up, then call landCloudShade(world
 * position) in the stage that cloudShadowShift.z selects: below one half at the vertex, above it
 * at the pixel.
 */
export const landCloudShadow = {
  sampler: 'cloudShadowMap',
  ubo: [
    { name: 'cloudShadow', size: 4, type: 'vec4' },
    { name: 'cloudShadowShift', size: 4, type: 'vec4' },
    { name: 'cloudShadowView', size: 4, type: 'vec4' },
  ],
  declarations: 'uniform vec4 cloudShadow,cloudShadowShift,cloudShadowView;',
  glsl: `${cloudShadowGLSL}
// Shade at a world position: the sea lies at height zero.
float landCloudShade(vec3 world){
  return cloudShade(world.xz-cloudShadowView.xy,world.y,cloudShadow,cloudShadowView.zw,cloudShadowShift.xy);
}`,
  /** Colour a full shadow leaves of the ground, and the share of light it takes from foliage. */
  ground: cloudShadowLook.landGround,
  foliage: cloudShadowLook.landFoliage,
  bind(buffer: UniformBuffer, environment: EnvironmentSystem | undefined, mode: CloudShadowMode): void {
    const optics =
      environment && 'optics' in environment && environment.optics instanceof MarineOptics
        ? environment.optics
        : undefined;
    if (!optics) {
      buffer.updateFloat4('cloudShadow', 0, 0, 0, 1);
      return;
    }
    const { params, edge, anchor } = optics.cloudShadows;
    const shift = optics.clouds.shadowShift;
    buffer.updateFloat4('cloudShadow', params.x, params.y, mode === 'off' ? 0 : params.z, params.w);
    buffer.updateFloat4('cloudShadowShift', shift.x, shift.y, mode === 'pixel' ? 1 : 0, 0);
    buffer.updateFloat4('cloudShadowView', anchor.x, anchor.y, edge.x, edge.y);
    buffer.setTexture('cloudShadowMap', optics.cloudShadowMap);
  },
};
