import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { clamp, TAU, type BoardingParty, type ShipVisual } from '@aos/contracts';
import { patrol, type Encounter } from '@aos/trade-lab';
import { canHold, chooseSpan, railStations, type Span } from './rushRails';

const lines = 3,
  sides = 8,
  segments = 20;
const rings = segments + 1;
const partSec = 0.32,
  stagger = 0.085;
type Vessel = Pick<ShipVisual, 'spec' | 'root'>;

// One dynamic mesh for all three hawsers. Tapered amber lashings and dark bindings
// at either end stay readable against the ship's own dark standing rigging.
function ropes(pirate: Vessel) {
  const scene = pirate.root.getScene();
  const mesh = new Mesh('Kestrel boarding lines', scene);
  const hemp = new StandardMaterial('honey hemp', scene);
  hemp.specularColor.setAll(0.06);
  hemp.emissiveColor.set(0.26, 0.12, 0.035);
  mesh.material = hemp;
  mesh.isPickable = false;
  const data = new VertexData();
  const positions = new Float32Array(lines * rings * sides * 3);
  const normals = new Float32Array(positions.length);
  const indices: number[] = [],
    colors: number[] = [];
  for (let i = 0; i < lines; i++) {
    for (let j = 0; j < rings; j++) {
      const edge = Math.min(j, segments - j);
      for (let k = 0; k < sides; k++) {
        const shade = edge === 2 ? 0.38 : edge === 1 ? 1 : (k + j) % 3 === 0 ? 0.78 : 0.94;
        colors.push(shade, shade * 0.68, shade * 0.32, 1);
        if (!j) continue;
        const a = (i * rings + j - 1) * sides;
        const p = a + k,
          q = a + ((k + 1) % sides);
        indices.push(p, p + sides, q, q, p + sides, q + sides);
      }
    }
  }
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  data.colors = colors;
  data.applyToMesh(mesh, true);
  const tangent = new Vector3(),
    across = new Vector3(),
    up = new Vector3(),
    normal = new Vector3();
  const circle = Array.from(
    { length: sides },
    (_, i) => [Math.cos((i * TAU) / sides), Math.sin((i * TAU) / sides)] as const,
  );

  function write(index: number, span: Span, age: number, part: number, radius: number) {
    const start = span.start.point,
      end = span.end.point;
    const dx = end.x - start.x,
      dz = end.z - start.z,
      gap = Math.hypot(dx, dz);
    const flight = clamp((age - stagger * index) / 0.34, 0, 1);
    const reach = flight * (1 - part * part);
    const throwLift = 4 * flight * (1 - flight) * Math.min(1.9, gap * 0.28);
    const drop = Math.min(1.15, gap * reach * 0.42) * part * part;
    const dy = (end.y - start.y) * reach + throwLift - drop;
    const slack = clamp((0.82 + stagger * index - age) / 0.48, 0, 1);
    const sag = Math.min(0.75, gap * (0.032 + 0.006 * index + 0.075 * slack * slack)) * reach;
    across.set(dz, 0, -dx).normalize();
    const cuff = Math.min(0.1, 0.32 / Math.max(0.01, gap * reach));
    for (let j = 0; j < rings; j++) {
      const edge = Math.min(j, segments - j);
      const t =
        j < 2
          ? (j * cuff) / 2
          : j > segments - 2
            ? 1 - (edge * cuff) / 2
            : cuff + ((1 - 2 * cuff) * (j - 2)) / (segments - 4);
      const x = start.x + dx * reach * t,
        y = start.y + dy * t - 4 * sag * t * (1 - t),
        z = start.z + dz * reach * t;
      tangent.set(dx * reach, dy - 4 * sag * (1 - 2 * t), dz * reach).normalize();
      Vector3.CrossToRef(tangent, across, up);
      const r = radius * (edge === 0 ? 0.68 : edge === 1 ? 2.15 : edge === 2 ? 1.35 : 1);
      for (let k = 0; k < sides; k++) {
        const [c, s] = circle[k]!;
        normal.set(c * across.x + s * up.x, s * up.y, c * across.z + s * up.z);
        const offset = ((index * rings + j) * sides + k) * 3;
        normal.toArray(normals, offset);
        positions[offset] = x + r * normal.x;
        positions[offset + 1] = y + r * normal.y;
        positions[offset + 2] = z + r * normal.z;
      }
    }
  }
  return {
    mesh,
    write,
    draw(count: number) {
      mesh.setEnabled(count > 0);
      if (!count) return;
      mesh.subMeshes[0]!.indexCount = count * sides * segments * 6;
      mesh.updateVerticesData(VertexBuffer.PositionKind, positions, true);
      mesh.updateVerticesData(VertexBuffer.NormalKind, normals);
    },
    dispose() {
      mesh.dispose();
      hemp.dispose();
    },
  };
}

function pose(ship: Vessel, stations: ReturnType<typeof railStations>) {
  const world = ship.root.computeWorldMatrix(true);
  for (const station of stations) {
    Vector3.TransformCoordinatesToRef(station.local, world, station.point);
    Vector3.TransformNormalToRef(station.out, world, station.normal);
  }
}

export function createRushView(pirate: Vessel) {
  const rig = ropes(pirate);
  const from = railStations(pirate.spec);
  let to: typeof from = [];
  const spans: Span[] = [];
  let active: number | undefined,
    beam = 0,
    age = 0;
  return {
    update(ship: Vessel, e: Encounter | null, still: boolean): BoardingParty | undefined {
      const caught = !!e && !e.outcome && !e.boardAt && e.rush?.stage === 'latched';
      const since =
        e && e.id === active && !e.outcome && !e.boardAt && !still && e.rushEndedAt !== undefined
          ? e.elapsed - e.rushEndedAt
          : Infinity;
      if (!caught && since >= partSec) {
        active = undefined;
        if (rig.mesh.isEnabled()) rig.mesh.setEnabled(false);
        return;
      }
      if (caught) {
        if (active !== e.id || ship.spec.beamM !== beam) {
          if (ship.spec.beamM !== beam) to = railStations(ship.spec);
          beam = ship.spec.beamM;
          spans.length = 0;
          active = e.id;
        }
        age = patrol.rush.latchSec - e.rush.until + e.elapsed;
      }
      pose(ship, to);
      pose(pirate, from);
      for (let i = spans.length - 1; i >= 0; i--) {
        if (!canHold(spans[i]!)) spans.splice(i, 1);
      }
      while (caught && spans.length < lines) {
        const pair = chooseSpan(from, to, spans);
        if (!pair) break;
        spans.push(pair);
      }
      // Give distant lines a little more width without inflating the knots indefinitely.
      const eye = pirate.root.getScene().activeCamera?.globalPosition;
      const radius = eye ? clamp(Vector3.Distance(eye, ship.root.position) * 0.00155, 0.076, 0.46) : 0.08;
      let count = 0;
      for (const span of spans) {
        if (!still && age <= count * stagger) break;
        rig.write(count++, span, still ? 1 : age, caught ? 0 : since / partSec, radius);
      }
      rig.draw(count);
      // The existing defence stations are amidships. They cannot face down the bow or stern.
      const rail = spans[0]?.end.local;
      if (caught && rail && Math.abs(rail.z) < ship.spec.lengthM * 0.32)
        return { age: Math.min(2.6, age), beam, side: Math.sign(rail.x), defenders: true };
    },
    dispose() {
      rig.dispose();
    },
  };
}
