import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { CrewActivity, CrewInspection, CrewLod, RigState } from '@aos/contracts';
import { atHandspike, crewActivity, writeCrewPose, type CapstanDeck, type DeckStation } from './crew';
import { CrewMaterial } from './crewMaterial';
import { vesselPhase } from './cloth';

function stationMatrix(p: DeckStation): Matrix {
  const a = (p.yaw * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  // Shear the soles onto the planking while preserving the standing height in ship space.
  return Matrix.FromValues(
    c,
    c * p.slopeX - s * p.slopeZ,
    -s,
    0,
    0,
    1,
    0,
    0,
    s,
    s * p.slopeX + c * p.slopeZ,
    c,
    0,
    p.x,
    p.y,
    p.z,
    1,
  );
}

export function createCrew(
  meshes: AbstractMesh[],
  stations: readonly DeckStation[],
  spindleZ: number,
  deck: CapstanDeck,
  vesselId: string,
) {
  const material = meshes.find((m) => m.name === 'SkipperNear')?.material;
  if (!(material instanceof PBRMaterial)) throw new Error('Missing deck figure material');
  material.metallic = 0;
  new CrewMaterial(material);
  const batches = (['full', 'simple'] as const).flatMap((lod) =>
    [false, true].map((captain) => {
      const name = (captain ? 'Skipper' : 'Deckhand') + (lod === 'full' ? 'Near' : 'Distant');
      const mesh = meshes.find((m) => m.name === name);
      if (!(mesh instanceof Mesh)) throw new Error(`Missing ${name}`);
      const hands = stations.filter((p) => (p.job === 'captain') === captain);
      const matrices = new Float32Array(16 * hands.length);
      const poses = new Float32Array(4 * hands.length);
      const livery = new Float32Array(3 * hands.length);
      hands.forEach((p, i) => {
        livery[3 * i] = captain ? 3 : i % 3;
        livery[3 * i + 2] = p.job === 'rail' ? 1 : 0;
      });
      const phases = hands.map((p, i) => vesselPhase(vesselId + p.job) + i * 2.39996);
      hands.forEach((p, i) => stationMatrix(p).copyToArray(matrices, i * 16));
      mesh.setEnabled(false);
      mesh.isPickable = false;
      mesh.position.setAll(0);
      mesh.thinInstanceSetBuffer('matrix', matrices, 16, captain);
      mesh.thinInstanceSetBuffer('crewPose', poses, 4, false);
      mesh.thinInstanceSetBuffer('crewLivery', livery, 3, false);
      mesh.thinInstanceRefreshBoundingInfo();
      const activities: CrewActivity[] = hands.map(() => 'idle');
      return { mesh, lod, poses, phases, hands, activities, matrices, livery, lastAngle: 0 };
    }),
  );
  let active: CrewLod = 'hidden';
  return {
    update(lod: CrewLod, time: number, rig: RigState, calm: boolean, angle: number) {
      for (const batch of batches) {
        if (lod !== active) batch.mesh.setEnabled(lod === batch.lod);
        if (lod !== batch.lod) continue;
        for (const [i, p] of batch.hands.entries()) {
          const activity = crewActivity(
            p.job,
            time < (rig.haulUntilSec ?? -Infinity),
            rig.weighRemainingSec !== undefined,
            calm,
            rig.netSide === Math.sign(p.x),
          );
          batch.activities[i] = activity;
          if (p.job === 'capstan' && angle !== batch.lastAngle) {
            const station = angle ? atHandspike(p, spindleZ, deck, angle) : p;
            stationMatrix(station).copyToArray(batch.matrices, i * 16);
            batch.livery[i * 3 + 1] = angle ? Math.sin(4 * angle + batch.phases[i]!) : 0;
          }
          writeCrewPose(batch.poses, i * 4, activity, time, batch.phases[i]!, rig.rudder ?? 0, calm);
        }
        if (angle !== batch.lastAngle && batch.hands.some((p) => p.job === 'capstan')) {
          batch.mesh.thinInstanceBufferUpdated('matrix');
          batch.mesh.thinInstanceBufferUpdated('crewLivery');
          batch.lastAngle = angle;
        }
        batch.mesh.thinInstanceBufferUpdated('crewPose');
      }
      active = lod;
    },
    inspect(): CrewInspection {
      const shown = batches.filter((b) => b.mesh.isEnabled());
      const activities = shown.flatMap((b) => b.activities);
      return { lod: shown.length ? active : 'hidden', count: activities.length, activities };
    },
  };
}
