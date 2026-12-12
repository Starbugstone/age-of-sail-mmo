import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { CrewActivity, CrewInspection, CrewLod, RigState } from '@aos/contracts';
import {
  deckBalance,
  boardingStation,
  atHandspike,
  crewActivity,
  writeCrewPose,
  type CapstanDeck,
  type DeckStation,
} from './crew';
import type { SweepGrip } from './sweeps';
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
  watch: ReadonlyMap<DeckStation, DeckStation>,
) {
  const material = meshes.find((m) => m.name === 'SkipperNear')?.material;
  if (!(material instanceof PBRMaterial)) throw new Error('Missing deck figure material');
  material.metallic = 0;
  const figures = new CrewMaterial(material);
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
      return {
        mesh,
        lod,
        poses,
        phases,
        hands,
        activities,
        matrices,
        livery,
        lastAngle: 0,
        boarding: false,
        rowing: false,
      };
    }),
  );
  let active: CrewLod = 'hidden';
  return {
    update(
      lod: CrewLod,
      time: number,
      rig: RigState,
      calm: boolean,
      angle: number,
      roll: number,
      pitch: number,
      grips?: ReadonlyMap<DeckStation, SweepGrip>,
    ) {
      if (lod !== 'hidden') figures.balance = deckBalance(roll, pitch, calm);
      for (const batch of batches) {
        if (lod !== active) batch.mesh.setEnabled(lod === batch.lod);
        if (lod !== batch.lod) continue;
        const changeStations = !!rig.boarding || batch.boarding || !!grips || batch.rowing || angle !== batch.lastAngle;
        for (const [i, p] of batch.hands.entries()) {
          if (p.job !== 'captain' && rig.boarding && i < 4) {
            const party = rig.boarding;
            const station = boardingStation(p, party, i, calm);
            stationMatrix(station).copyToArray(batch.matrices, i * 16);
            batch.livery[i * 3] = party.defenders ? 1 : 2;
            batch.livery[i * 3 + 1] = calm ? 0 : Math.sin(time * 9 + batch.phases[i]!);
            batch.livery[i * 3 + 2] = -1;
            batch.activities[i] = 'boarding';
            writeCrewPose(batch.poses, i * 4, 'boarding', time, batch.phases[i]!, 0, calm);
            continue;
          }
          if (batch.boarding && p.job !== 'captain') {
            stationMatrix(p).copyToArray(batch.matrices, i * 16);
            batch.livery[i * 3] = i % 3;
            batch.livery[i * 3 + 1] = 0;
            batch.livery[i * 3 + 2] = p.job === 'rail' ? 1 : 0;
          }
          const grip = grips?.get(p);
          const atSweep = grip && grip.attendance > 0;
          const activity = atSweep
            ? 'rowing'
            : crewActivity(
                p.job,
                time < (rig.haulUntilSec ?? -Infinity),
                rig.weighRemainingSec !== undefined,
                calm,
                rig.netSide === Math.sign(p.x),
              );
          batch.activities[i] = activity;
          if (changeStations && (watch.has(p) || p.job === 'capstan')) {
            let station = angle && p.job === 'capstan' ? atHandspike(p, spindleZ, deck, angle) : p;
            if (atSweep) {
              const seat = watch.get(p)!;
              const a = grip.attendance;
              const turn = ((seat.yaw - station.yaw + 540) % 360) - 180;
              const dx = grip.x - station.x,
                dz = grip.z - station.z;
              const landing = seat.y + seat.slopeX * (grip.x - seat.x) + seat.slopeZ * (grip.z - seat.z);
              const climb = landing - station.y;
              // Follow the sheer between the two known plank heights and tangent planes.
              const startSlope = station.slopeX * dx + station.slopeZ * dz;
              const endSlope = seat.slopeX * dx + seat.slopeZ * dz;
              station = {
                ...seat,
                x: station.x + dx * a,
                y: station.y + climb * a + a * (1 - a) * ((1 - a) * (startSlope - climb) + a * (climb - endSlope)),
                z: station.z + dz * a,
                yaw: station.yaw + turn * a,
              };
            }
            stationMatrix(station).copyToArray(batch.matrices, i * 16);
            batch.livery[i * 3 + 2] = atSweep ? -1 : p.job === 'rail' ? 1 : 0;
            batch.livery[i * 3 + 1] = atSweep
              ? calm
                ? 0
                : Math.sin(grip.attendance * 15) * Math.sin(Math.PI * grip.attendance)
              : angle && p.job === 'capstan'
                ? Math.sin(4 * angle + batch.phases[i]!)
                : 0;
          }
          writeCrewPose(batch.poses, i * 4, activity, time, batch.phases[i]!, rig.rudder ?? 0, calm, grip);
        }
        if (changeStations && batch.hands[0]?.job !== 'captain') {
          batch.boarding = !!rig.boarding;
          batch.mesh.thinInstanceBufferUpdated('matrix');
          batch.mesh.thinInstanceBufferUpdated('crewLivery');
          batch.lastAngle = angle;
          batch.rowing = !!grips;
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
