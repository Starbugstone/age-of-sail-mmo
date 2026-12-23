import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { ShipVisualSpec } from '@aos/contracts';

export const STERN_LAMP = 24;
export const MAST_LAMP = 20;
const RANGE_M = 17;
const names = ['lanternPort', 'lanternStarboard', 'lampMain', 'lampFore'] as const;

/**
 * The lamps a ship carries, lit inside her own shaders. No Babylon light enters `scene.lights`, so
 * the scene never outgrows `maxSimultaneousLights` and a new ship never recompiles the others.
 */
export class ShipLamps {
  readonly data = new Float32Array(4 * names.length);
  glow = 0;
  readonly lamps: readonly { readonly at: Vector3; readonly strength: number }[];
  private readonly world = new Vector3();
  private frame = -1;

  constructor(
    private readonly root: TransformNode,
    anchors: ShipVisualSpec['anchors'],
  ) {
    this.lamps = names.flatMap((name) => {
      const at = anchors[name];
      return at
        ? [{ at: new Vector3(at.x, at.y, at.z), strength: name.startsWith('lamp') ? MAST_LAMP : STERN_LAMP }]
        : [];
    });
  }

  bind(buffer: UniformBuffer) {
    const frame = this.root.getScene().getFrameId();
    if (this.frame !== frame) {
      this.frame = frame;
      this.data.fill(0);
      if (this.glow > 0) {
        const matrix = this.root.computeWorldMatrix();
        this.lamps.forEach(({ at, strength }, i) => {
          Vector3.TransformCoordinatesToRef(at, matrix, this.world).toArray(this.data, 4 * i);
          this.data[4 * i + 3] = strength * this.glow;
        });
      }
    }
    buffer.updateFloatArray('shipLamps', this.data);
  }
}

export const shipLampUniforms = {
  ubo: [{ name: 'shipLamps', size: 4, type: 'vec4', arraySize: names.length }],
  fragment: ` uniform vec4 shipLamps[${names.length}];`,
};

export const shipLampGlsl = {
  definitions: `
// The through term lets a lamp shine out of the far side of a sheet.
vec3 lampLight(vec3 at, vec3 normal, float through) {
  float sum = 0.;
  for (int i = 0; i < ${names.length}; i++) {
    vec3 ray = shipLamps[i].xyz - at;
    float d2 = dot(ray, ray);
    float reach = max(0., 1. - d2 * ${(1 / RANGE_M ** 2).toFixed(6)});
    float facing = dot(normal, ray) * inversesqrt(max(.0001, d2));
    sum += shipLamps[i].w * reach * reach * (max(0., .82 * facing + .18) + through * max(0., -facing)) / (4. + 1.5 * d2);
  }
  return sum * vec3(1., .52, .19);
}`,
  apply: (through = '0.') => `
#ifndef UNLIT
if (shipLamps[0].w > 0.)
  finalDiffuse += lampLight(vPositionW, normalW, ${through}) * surfaceAlbedo * vLightingIntensity.x;
#endif`,
};
