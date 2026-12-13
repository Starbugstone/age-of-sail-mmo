import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3, type Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, TAU, type ShipVisualSpec } from '@aos/contracts';
import { Paint } from './distressBoat';

const segments = 20;
const sides = 6;

/** One flexible hemp line, with a whipped eye at the rail and a weighted end to throw. */
export function createHeavingLine(scene: Scene) {
  const hemp = new StandardMaterial('rescue hemp', scene);
  hemp.specularColor.setAll(0.03);
  hemp.emissiveColor.set(0.28, 0.18, 0.07);
  const rope = new Paint();
  const circle = Array.from(
    { length: sides },
    (_, i) => [Math.cos((i * TAU) / sides), Math.sin((i * TAU) / sides)] as const,
  );
  for (let j = 0; j <= segments; j++) {
    const edge = Math.min(j, segments - j);
    for (let k = 0; k < sides; k++) {
      const [x, y] = circle[k]!;
      const p = rope.vertex([x, y, j], edge === 2 ? 0x893822 : 0xffdc89, (k + j) % 3 ? 1 : 0.8);
      const q = k === sides - 1 ? p - k : p + 1;
      if (j) rope.quad(p - sides, p, q, q - sides);
    }
  }
  const mesh = rope.mesh('rescue line', hemp, true);
  const normals = new Float32Array(rope.xyz.length);
  const rail = new Vector3(),
    bow = new Vector3(),
    across = new Vector3(),
    tangent = new Vector3(),
    up = new Vector3();
  return {
    mesh,
    update(
      player: Matrix,
      boat: Matrix,
      size: Pick<ShipVisualSpec, 'lengthM' | 'beamM'>,
      side: number,
      progress: number,
      release: number,
      range: number,
      still: boolean,
    ) {
      // Forward of the boarding lanes, at the rail stations of the player hull and the tender's sheer band.
      rail.set(side * size.beamM * 0.463, 3.27 * Math.max(0.6, size.lengthM / 30), size.lengthM * 0.125);
      Vector3.TransformCoordinatesToRef(rail, player, rail);
      bow.set(-side * 0.66, 0.9, 2.2);
      Vector3.TransformCoordinatesToRef(bow, boat, bow);

      const flight = still ? 1 : Math.min(1, progress / 0.125);
      const reach = flight * (1 - release);
      const dx = (bow.x - rail.x) * reach,
        dz = (bow.z - rail.z) * reach;
      const gap = Math.hypot(dx, dz);
      const lift = 4 * flight * (1 - flight) * clamp(Vector3.Distance(rail, bow) * 0.3, 1.8, 4.5);
      const dy = (bow.y - rail.y - 1.4 * release) * reach + lift;
      const slack = still ? 0 : clamp((0.34 - progress) / 0.215, 0, 1);
      const sag = reach * (0.08 + 0.68 * slack + 0.5 * release + Math.min(gap * 0.02, 0.45));
      const radius = clamp(range * 0.00165, 0.053, 0.14);
      if (gap > 0.0001) across.set(dz / gap, 0, -dx / gap);
      else across.set(1, 0, 0);
      // Keep bindings short even on a long throw. The analytic tangent gives each ring its own normal plane.
      const cuff = Math.min(0.1, 0.33 / Math.max(0.01, Math.hypot(gap, dy)));
      for (let j = 0; j <= segments; j++) {
        const edge = Math.min(j, segments - j);
        const t =
          edge < 2
            ? j < 2
              ? (j * cuff) / 2
              : 1 - (edge * cuff) / 2
            : cuff + ((1 - 2 * cuff) * (j - 2)) / (segments - 4);
        const r = radius * (edge === 1 ? 1.95 : edge === 2 ? 1.34 : 1);
        tangent.set(dx, dy - 4 * sag * (1 - 2 * t), dz).normalize();
        Vector3.CrossToRef(tangent, across, up);
        for (let k = 0; k < sides; k++) {
          const [a, b] = circle[k]!;
          const idx = (j * sides + k) * 3;
          normals[idx] = across.x * a + up.x * b;
          normals[idx + 1] = up.y * b;
          normals[idx + 2] = across.z * a + up.z * b;
          rope.xyz[idx] = rail.x + t * dx + r * normals[idx];
          rope.xyz[idx + 1] = rail.y + t * dy - 4 * sag * t * (1 - t) + r * normals[idx + 1]!;
          rope.xyz[idx + 2] = rail.z + t * dz + r * normals[idx + 2]!;
        }
      }
      mesh.updateVerticesData(VertexBuffer.PositionKind, rope.xyz, true);
      mesh.updateVerticesData(VertexBuffer.NormalKind, normals);
    },
    dispose() {
      mesh.dispose();
      hemp.dispose();
    },
  };
}
