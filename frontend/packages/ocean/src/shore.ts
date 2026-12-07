import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { ShoreInfo, WorldQuery } from '@aos/contracts';

/** Lab fallback for regions that expose a seabed query before their coastline texture ships. */
export function sampleShore(scene: Scene, query: WorldQuery): ShoreInfo {
  const { bounds: b } = query,
    size = 256,
    elevations = new Float32Array(size * size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = b.minX + ((i + 0.5) * (b.maxX - b.minX)) / size;
      const z = b.minZ + ((j + 0.5) * (b.maxZ - b.minZ)) / size;
      elevations[j * size + i] = query.elevationAt(x, z);
    }
  const elevationTexture = RawTexture.CreateRTexture(
    elevations,
    size,
    size,
    scene,
    false,
    false,
    Texture.NEAREST_SAMPLINGMODE,
    Constants.TEXTURETYPE_FLOAT,
  );
  elevationTexture.wrapU = elevationTexture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return { bounds: b, elevationTexture };
}

export const shoreDepthGLSL = `float depthAt(vec2 uv){
  if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.)))) return 80.;
  // Linear elevation even on WebGL2 devices without OES_texture_float_linear.
  ivec2 dim=textureSize(shoreMap,0);
  vec2 ij=uv*vec2(dim)-.5;
  ivec2 i=ivec2(floor(ij)),last=dim-1;
  vec2 f=fract(ij);
  float a=texelFetch(shoreMap,clamp(i,ivec2(0),last),0).r;
  float b=texelFetch(shoreMap,clamp(i+ivec2(1,0),ivec2(0),last),0).r;
  float c=texelFetch(shoreMap,clamp(i+ivec2(0,1),ivec2(0),last),0).r;
  float d=texelFetch(shoreMap,clamp(i+1,ivec2(0),last),0).r;
  return -mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
`;
