import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Pigment, ShipVisualSpec } from '@aos/contracts';

export const STERN_LAMP = 24;
export const MAST_LAMP = 20;
const RANGE_M = 17;
export const FLAME: Pigment = [1, 0.52, 0.19];
const names = ['lanternPort', 'lanternStarboard', 'lampMain', 'lampFore'] as const;

/**
 * The lamps a ship carries, lit inside her own shaders. No Babylon light enters `scene.lights`, so
 * the scene never outgrows `maxSimultaneousLights` and a new ship never recompiles the others.
 */
export class ShipLamps {
  /** Four lamps side by side, so the shader works them out at once: every x, every y, every z, every strength, then the tint. */
  readonly data = new Float32Array(4 * names.length + 4);
  /** Colour of the stern lanterns' glass. The lamps on the masts keep their plain flame. */
  tint: Pigment = FLAME;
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
        this.data.set(this.tint, 4 * names.length);
        const matrix = this.root.computeWorldMatrix();
        this.lamps.forEach(({ at, strength }, i) => {
          const { x, y, z } = Vector3.TransformCoordinatesToRef(at, matrix, this.world);
          this.data[i] = x;
          this.data[4 + i] = y;
          this.data[8 + i] = z;
          this.data[12 + i] = strength * this.glow;
        });
      }
    }
    buffer.updateFloatArray('shipLamps', this.data);
  }
}

export const shipLampUniforms = {
  ubo: [{ name: 'shipLamps', size: 4, type: 'vec4', arraySize: 5 }],
  fragment: ' uniform vec4 shipLamps[5];',
};

export const shipLampGlsl = {
  definitions: `
// The through term lets a lamp shine out of the far side of a sheet.
vec3 lampLight(vec3 at, vec3 normal, float through) {
  vec4 x = shipLamps[0] - at.x, y = shipLamps[1] - at.y, z = shipLamps[2] - at.z;
  vec4 d2 = x * x + y * y + z * z;
  vec4 reach = max(vec4(0.), 1. - d2 * ${(1 / RANGE_M ** 2).toFixed(6)});
  vec4 facing = (normal.x * x + normal.y * y + normal.z * z) * inversesqrt(max(vec4(.0001), d2));
  vec4 lit = max(vec4(0.), .82 * facing + .18) + through * max(vec4(0.), -facing);
  vec4 falls = shipLamps[3] * reach * reach * lit / (4. + 1.5 * d2);
  return (falls.x + falls.y) * shipLamps[4].rgb + (falls.z + falls.w) * vec3(1., .52, .19);
}`,
  apply: (through = '0.') => `
#ifndef UNLIT
if (shipLamps[3].x > 0.)
  finalDiffuse += lampLight(vPositionW, normalW, ${through}) * surfaceAlbedo * vLightingIntensity.x;
#endif`,
};
