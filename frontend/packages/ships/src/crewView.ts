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
import type { SternLanterns } from './sternLanterns';
import { createSailingWatch } from './crewPatrol';
import { rushStation, writeRushPose } from './rushCrew';
import { vesselPhase } from './cloth';

const stationTransform = new Matrix();
function writeStation(matrices: Float32Array, i: number, p: DeckStation) {
  const a = (p.yaw * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  // Shear the soles onto the planking while preserving the standing height in ship space.
  Matrix.FromValuesToRef(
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
    stationTransform,
  );
  stationTransform.copyToArray(matrices, i * 16);
}

/** The skipper and helm share a draw. Restrict only the port copy's index buffer at load time. */
function keepHelm(mesh: Mesh) {
  const indices = mesh.getIndices();
  const colors = mesh.getVerticesData('color');
  const uv = mesh.getVerticesData('uv');
  if (!indices || !colors || !uv) throw new Error(`Missing helm attributes on ${mesh.name}`);
  const helm: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    // crew.py assigns whole triangles to the wheel (4) or tiller (8).
    // The oak post shares joint 0 with the boots, but uses the wood atlas column (7).
    const vertex = indices[i]!;
    const joint = Math.round(colors[vertex * 4]! * 10);
    if (joint === 4 || joint === 8 || (joint === 0 && Math.floor(uv[vertex * 2]! * 8) === 7))
      helm.push(vertex, indices[i + 1]!, indices[i + 2]!);
  }
  mesh.setIndices(helm);
}

export function createCrew(
  meshes: AbstractMesh[],
  stations: readonly DeckStation[],
  spindleZ: number,
  deck: CapstanDeck,
  hull: string,
  vesselId: string,
  watch: ReadonlyMap<DeckStation, DeckStation>,
  captainAshore = false,
  stern?: SternLanterns,
) {
  const material = meshes.find((m) => m.name === 'SkipperNear')?.material;
  if (!(material instanceof PBRMaterial)) throw new Error('Missing deck figure material');
  material.metallic = 0;
  const figures = new CrewMaterial(material, stern);
  const deckhands = stations.filter((p) => p.job !== 'captain');
  const handPhases = deckhands.map((p, i) => vesselPhase(vesselId + p.job) + i * 2.39996);
  const sailingWatch = createSailingWatch(hull, deckhands, handPhases);
  const batches = (['full', 'simple'] as const).flatMap((lod) =>
    [false, true].map((captain) => {
      const name = (captain ? 'Skipper' : 'Deckhand') + (lod === 'full' ? 'Near' : 'Distant');
      const mesh = meshes.find((m) => m.name === name);
      if (!(mesh instanceof Mesh)) throw new Error(`Missing ${name}`);
      const equipmentOnly = captain && captainAshore;
      if (equipmentOnly) keepHelm(mesh);
      const hands = captain ? stations.filter((p) => p.job === 'captain') : deckhands;
      const matrices = new Float32Array(16 * hands.length);
      const poses = new Float32Array(4 * hands.length);
      const livery = new Float32Array(4 * hands.length);
      hands.forEach((p, i) => {
        livery[4 * i] = captain ? 3 : i % 3;
        livery[4 * i + 2] = p.job === 'rail' ? 1 : 0;
      });
      const phases = captain ? [vesselPhase(vesselId + 'captain')] : handPhases;
      hands.forEach((p, i) => writeStation(matrices, i, p));
      mesh.setEnabled(false);
      mesh.isPickable = false;
      mesh.position.setAll(0);
      mesh.thinInstanceSetBuffer('matrix', matrices, 16, captain);
      mesh.thinInstanceSetBuffer('crewPose', poses, 4, false);
      mesh.thinInstanceSetBuffer('crewLivery', livery, 4, false);
      mesh.thinInstanceRefreshBoundingInfo();
      const activities: CrewActivity[] = equipmentOnly ? [] : hands.map(() => 'idle');
      return {
        mesh,
        equipmentOnly,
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
      const recalled = calm || !!rig.boarding || !!grips || rig.weighRemainingSec !== undefined;
      const damage = Math.max(rig.damageFraction ?? 0, rig.priorDamageFraction ?? 0);
      const patrols = sailingWatch(time, rig.sails, recalled, lod !== 'hidden');
      if (lod !== 'hidden') {
        figures.balance = deckBalance(roll, pitch, calm);
        figures.setSkipper(rig.skipper);
      }
      for (const batch of batches) {
        if (lod !== active) batch.mesh.setEnabled(lod === batch.lod);
        if (lod !== batch.lod || batch.equipmentOnly) continue;
        const changeStations = !!rig.boarding || batch.boarding || !!grips || batch.rowing || angle !== batch.lastAngle;
        let moved = changeStations;
        for (const [i, p] of batch.hands.entries()) {
          const phase = batch.phases[i]!;
          const patrol = p.job !== 'captain' && patrols[i];
          if (patrol) {
            moved = true;
            writeStation(batch.matrices, i, patrol);
            batch.livery[i * 4] = i % 3;
            batch.livery[i * 4 + 1] = patrol.stride;
            batch.livery[i * 4 + 2] = -2;
            batch.livery[i * 4 + 3] = patrol.lift;
            batch.activities[i] = 'patrol';
            writeCrewPose(batch.poses, i * 4, 'patrol', time, phase, 0, calm, undefined, patrol.walking);
            continue;
          }
          if (batch.activities[i] === 'patrol' || batch.activities[i] === 'boarding') {
            moved = true;
            writeStation(batch.matrices, i, p);
            batch.livery[i * 4] = i % 3;
            batch.livery[i * 4 + 1] = 0;
            batch.livery[i * 4 + 2] = p.job === 'rail' ? 1 : 0;
            batch.livery[i * 4 + 3] = 0;
          }
          const party = rig.boarding;
          const grip = grips?.get(p);
          const atSweep = grip && grip.attendance > 0;
          if (party?.rush && p.job !== 'captain' && !atSweep) {
            const station = rushStation(p, party, calm);
            if (station) {
              writeStation(batch.matrices, i, station);
              batch.livery[i * 4] = party.defenders ? 1 : 2;
              batch.livery[i * 4 + 1] = station.stride;
              batch.livery[i * 4 + 2] = station.stride || station.lift ? -2 : p.job === 'lookout' ? 0 : 1;
              batch.livery[i * 4 + 3] = station.lift;
              batch.activities[i] = 'boarding';
              writeRushPose(batch.poses, i * 4, p.job, party.rush, time, phase, calm);
              continue;
            }
          }
          if (p.job !== 'captain' && party && !party.rush && i < 4) {
            const station = boardingStation(p, party, i, calm);
            writeStation(batch.matrices, i, station);
            batch.livery[i * 4] = party.defenders ? 1 : 2;
            batch.livery[i * 4 + 1] = calm ? 0 : Math.sin(time * 9 + phase);
            batch.livery[i * 4 + 2] = -1;
            batch.activities[i] = 'boarding';
            writeCrewPose(batch.poses, i * 4, 'boarding', time, phase, 0, calm);
            continue;
          }
          const activity = atSweep
            ? 'rowing'
            : crewActivity(
                p.job,
                time < (rig.haulUntilSec ?? -Infinity),
                rig.weighRemainingSec !== undefined,
                calm,
                rig.netSide === Math.sign(p.x),
                damage,
                p.z < 0,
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
            writeStation(batch.matrices, i, station);
            batch.livery[i * 4 + 2] = atSweep ? -1 : p.job === 'rail' ? 1 : 0;
            batch.livery[i * 4 + 1] = atSweep
              ? calm
                ? 0
                : Math.sin(grip.attendance * 15) * Math.sin(Math.PI * grip.attendance)
              : angle && p.job === 'capstan'
                ? Math.sin(4 * angle + phase)
                : 0;
          }
          writeCrewPose(batch.poses, i * 4, activity, time, phase, rig.rudder ?? 0, calm, grip);
          if (party?.rush && p.job === 'captain')
            writeRushPose(batch.poses, i * 4, p.job, party.rush, time, phase, calm);
        }
        if (moved && batch.hands[0]?.job !== 'captain') {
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
