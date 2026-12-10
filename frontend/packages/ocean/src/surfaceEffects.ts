import { shoreDepthGLSL } from './shore';
import { waveGLSL } from './waves';

export const surfaceUniforms = [
  'gridCentre',
  'eyeOffset',
  'bridgeExtra',
  'gridLod',
  'gridEdge',
  'gridMaxEdge',
  'waveK',
  'waveA',
  'slopeHeadroom',
  'waveSeconds',
  'swellOrigin',
  'amplitudeSum',
  'phaseBounds',
  'shoreBounds',
  'nodeAligned',
];

// Use the same undisplaced coordinates and finite-depth phase as the water under a mark.
export const surfaceEffectGLSL = `
uniform vec4 shoreBounds;
uniform sampler2D shoreMap;
${waveGLSL}
${shoreDepthGLSL}
vec3 waterPoint(vec2 p,out float depth,out float ridge){
  depth=depthAt((p-shoreBounds.xy)*shoreBounds.zw);
  vec3 displacement,n;
  surface(p-gridCentre,textureSize(phaseMap,0).x>1?depth:1000.,displacement,n,ridge);
  return vec3(p.x,0.,p.y)+displacement;
}`;
