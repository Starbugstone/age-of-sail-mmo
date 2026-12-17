import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Vec3 } from '@aos/contracts';

/** Matches the player ship's stern PointLights (range 9 m, warm amber diffuse, intensity 9 * glow). */
export const STERN_LANTERN_RANGE_M = 9;
export const STERN_LANTERN_INTENSITY = 9;
const invRangeSq = (1 / (STERN_LANTERN_RANGE_M * STERN_LANTERN_RANGE_M)).toFixed(8);

/**
 * Analytic stern-lantern lighting for ships that must not add Babylon PointLights to `scene.lights`
 * (traffic, remote captains, moored hulls, lab encounters). Evaluates the two fixed stern anchors
 * in world space inside the ship's PBR material plugins so `scene.lights.length` stays within
 * Babylon's default `maxSimultaneousLights = 4` and glTF loads never trigger scene-wide shader
 * recompilation or mesh blanking.
 */
export class SternLanterns {
  private readonly localPort: Vector3;
  private readonly localStarboard: Vector3;
  private readonly worldPort = new Vector3();
  private readonly worldStarboard = new Vector3();
  private readonly active: boolean;
  glow = 0;

  constructor(
    private readonly root: TransformNode,
    port?: Vec3,
    starboard?: Vec3,
  ) {
    this.active = Boolean(port && starboard);
    this.localPort = port ? new Vector3(port.x, port.y, port.z) : Vector3.Zero();
    this.localStarboard = starboard ? new Vector3(starboard.x, starboard.y, starboard.z) : Vector3.Zero();
  }

  get intensity() {
    return this.active && this.glow > 0 ? STERN_LANTERN_INTENSITY * this.glow : 0;
  }

  /** Transform both anchors with the hull's current world matrix and upload to the material UBO. */
  bind(buffer: UniformBuffer) {
    const intensity = this.intensity;
    if (intensity <= 0) {
      buffer.updateFloat4('sternPort', 0, 0, 0, 0);
      buffer.updateFloat4('sternStarboard', 0, 0, 0, 0);
      return;
    }
    const world = this.root.computeWorldMatrix();
    Vector3.TransformCoordinatesToRef(this.localPort, world, this.worldPort);
    Vector3.TransformCoordinatesToRef(this.localStarboard, world, this.worldStarboard);
    buffer.updateFloat4('sternPort', this.worldPort.x, this.worldPort.y, this.worldPort.z, intensity);
    buffer.updateFloat4('sternStarboard', this.worldStarboard.x, this.worldStarboard.y, this.worldStarboard.z, 0);
  }
}

export function bindSternLanterns(buffer: UniformBuffer, lanterns?: SternLanterns) {
  if (lanterns) {
    lanterns.bind(buffer);
  } else {
    buffer.updateFloat4('sternPort', 0, 0, 0, 0);
    buffer.updateFloat4('sternStarboard', 0, 0, 0, 0);
  }
}

export const sternLanternUniforms = {
  ubo: [
    { name: 'sternPort', size: 4, type: 'vec4' },
    { name: 'sternStarboard', size: 4, type: 'vec4' },
  ],
  fragment: ' uniform vec4 sternPort, sternStarboard;',
};

export const sternLanternGlsl = {
  definitions: `
vec3 sternLanternGlow(vec3 posW, vec3 nW, vec3 lampW, float wrap) {
  vec3 d = lampW - posW;
  float d2 = dot(d, d);
  float f = d2 * ${invRangeSq};
  float w = clamp(1. - f * f, 0., 1.);
  float ndl = dot(nW, d) * inversesqrt(max(0.0001, d2));
  float lit = max(0., ndl) + wrap * max(0., -ndl);
  return vec3(1., .53, .19) * (lit * (w * w) / (3.14159265 * max(0.25, d2)));
}`,
  apply(linenEndV?: number) {
    const wrap =
      linenEndV === undefined
        ? 'float sternWrap = 0.;'
        : `float sternWrap = 0.;
#if defined(ALBEDO) && (NUM_BONE_INFLUENCERS > 0 || defined(MORPHTARGETS))
  if (vAlbedoUV.y < ${linenEndV}) sternWrap = .35;
#endif`;
    return `
#ifndef UNLIT
if (sternPort.w > 0.) {
  ${wrap}
  vec3 sternSum = sternLanternGlow(vPositionW, normalW, sternPort.xyz, sternWrap)
                + sternLanternGlow(vPositionW, normalW, sternStarboard.xyz, sternWrap);
  finalDiffuse += sternSum * sternPort.w * surfaceAlbedo * vLightingIntensity.x;
}
#endif`;
  },
};
