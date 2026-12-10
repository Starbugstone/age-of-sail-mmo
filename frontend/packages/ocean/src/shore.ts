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
  function elevationAt(x: number, z: number) {
    const u = Math.max(0, Math.min(size - 1, ((x - b.minX) / (b.maxX - b.minX)) * size - 0.5));
    const v = Math.max(0, Math.min(size - 1, ((z - b.minZ) / (b.maxZ - b.minZ)) * size - 0.5));
    const i = Math.min(size - 2, Math.floor(u)),
      j = Math.min(size - 2, Math.floor(v)),
      fx = u - i,
      fz = v - j;
    const at = j * size + i;
    return (
      (elevations[at]! * (1 - fx) + elevations[at + 1]! * fx) * (1 - fz) +
      (elevations[at + size]! * (1 - fx) + elevations[at + size + 1]! * fx) * fz
    );
  }
  return { bounds: b, elevationTexture, elevationAt };
}

export const shoreDepthGLSL = `uniform float nodeAligned;
float depthAt(vec2 uv,out vec2 depthGradient){
  depthGradient=vec2(0.);
  if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.)))) return 80.;
  // Fetch the posts explicitly so float-linear filtering is optional.
  ivec2 dim=textureSize(shoreMap,0);
  vec2 ij=mix(uv*vec2(dim)-.5,uv*vec2(dim-1),nodeAligned);
  ivec2 i=ivec2(floor(ij)),last=dim-1;
  vec2 f=fract(ij);
  float a=texelFetch(shoreMap,clamp(i,ivec2(0),last),0).r;
  float d=texelFetch(shoreMap,clamp(i+1,ivec2(0),last),0).r;
  if(nodeAligned>.5) {
    // The terrain draws two triangles per cell. Each needs just one of the other posts.
    bool east=f.x>=f.y;
    ivec2 corner=east?ivec2(1,0):ivec2(0,1);
    float h=texelFetch(shoreMap,clamp(i+corner,ivec2(0),last),0).r;
    vec2 slope=east?vec2(h-a,d-h):vec2(d-h,h-a);
    depthGradient=-slope*vec2(dim-1);
    return -(a+dot(f,slope));
  }
  float b=texelFetch(shoreMap,clamp(i+ivec2(1,0),ivec2(0),last),0).r;
  float c=texelFetch(shoreMap,clamp(i+ivec2(0,1),ivec2(0),last),0).r;
  depthGradient=-vec2(mix(b-a,d-c,f.y),mix(c-a,d-b,f.x))*vec2(dim);
  return -mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
float depthAt(vec2 uv){vec2 unused;return depthAt(uv,unused);}
`;
