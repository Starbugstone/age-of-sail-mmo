import { makeWeb } from './netWeb';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import {
  angleDelta,
  clamp,
  type FrameContext,
  type QualityPreset,
  type ShipVisual,
  type WaveSampler,
} from '@aos/contracts';
import type { DeckStation } from './crew';
import {
  bagRadius,
  NET_FLOATS,
  catchFishCount,
  fishBreach,
  netDepth,
  netPose,
  placeCork,
  placeTowCork,
  type NetPoint,
  type NetReading,
} from './nets';
import { makeNetGear } from './netGear';

const MAX_FISH = 20;

function instanceBatch(scene: Scene, kind: 'cork' | 'fish', capacity: number) {
  const mesh = makeNetGear(scene, kind);
  const matrices = new Float32Array(16 * capacity);
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
  const pos = new Vector3(),
    size = new Vector3(),
    rot = new Quaternion(),
    matrix = new Matrix();
  return {
    mesh,
    place(i: number, x: number, y: number, z: number, yaw: number, roll: number, scale: number, pitch = 0) {
      pos.set(x, y, z);
      size.setAll(scale);
      Quaternion.RotationYawPitchRollToRef(yaw, pitch, roll, rot);
      Matrix.ComposeToRef(size, rot, pos, matrix);
      matrix.copyToArray(matrices, i * 16);
    },
    show(n: number) {
      mesh.setEnabled(n > 0);
      mesh.thinInstanceCount = n;
      if (n) mesh.thinInstanceBufferUpdated('matrix');
    },
  };
}

export function createNetView(
  ship: Pick<ShipVisual, 'root' | 'spec'>,
  waves: WaveSampler,
  stations: readonly DeckStation[],
) {
  const { root, spec } = ship,
    scene = root.getScene();
  const cork = instanceBatch(scene, 'cork', NET_FLOATS),
    fish = instanceBatch(scene, 'fish', MAX_FISH);
  const rim: NetPoint[] = Array.from({ length: NET_FLOATS }, () => ({ x: 0, y: 0, z: 0, waterY: 0 }));
  const centre = new Vector3(),
    rail = new Vector3(),
    mast = new Vector3(),
    railLocal = new Vector3();
  const rails = stations.filter((p) => p.job === 'rail').sort((a, b) => Math.abs(a.z) - Math.abs(b.z));
  const port = new Vector3(),
    starboard = new Vector3();
  const stern = { y: 0, z: spec.anchors.lanternPort!.z };
  let towHeading = 0;
  let castId = -1,
    side = 1,
    phase = netPose({ kind: 'idle' }),
    count = 0,
    fishCount = 0,
    drawCalls = 0;
  let web: ReturnType<typeof makeWeb> | undefined;
  const drawn = () => {
    drawCalls++;
  };
  cork.mesh.onBeforeDrawObservable.add(drawn);
  fish.mesh.onBeforeDrawObservable.add(drawn);
  return {
    update(ctx: FrameContext, quality: QualityPreset, heading: number, reading: NetReading) {
      phase = netPose(reading);
      count = 0;
      fishCount = 0;
      drawCalls = 0;
      const active = phase.phase !== 'idle' && phase.phase !== 'cooldown';
      if (active && 'id' in reading && castId !== reading.id) {
        castId = reading.id;
        towHeading = heading;
        side = Math.sin((ctx.wind?.fromRad ?? heading) - heading) > 0 ? -1 : 1;
        if (!rails.some((p) => Math.sign(p.x) === side)) side = -side;
      }
      if (!active) castId = -1;
      const distance = Vector3.Distance(ctx.camera.globalPosition, root.position);
      if (!active || distance > 240) {
        cork.show(0);
        fish.show(0);
        web?.mesh.setEnabled(false);
        return;
      }
      const detail = distance > 125 ? 'low' : distance > 78 && quality === 'high' ? 'medium' : quality;
      count = NET_FLOATS;

      const lag = phase.towed ? clamp(angleDelta(heading, towHeading) * Math.exp(-ctx.dtSec / 1.65), -0.52, 0.52) : 0;
      towHeading = heading + lag;
      const world = root.computeWorldMatrix(true);
      if (phase.towed) {
        const lamp = spec.anchors.lanternPort!;
        port.set(lamp.x, lamp.y * 0.83, lamp.z);
        starboard.set(-lamp.x, port.y, lamp.z);
        Vector3.TransformCoordinatesToRef(port, world, port);
        Vector3.TransformCoordinatesToRef(starboard, world, starboard);
        stern.y = (port.y + starboard.y) / 2;
      } else {
        const station = rails.find((p) => Math.sign(p.x) === side)!;
        railLocal.set(side * spec.beamM * 0.49, station.y + 0.86, station.z);
        Vector3.TransformCoordinatesToRef(railLocal, world, rail);
        railLocal.y = rail.y;
      }
      centre.setAll(0);
      for (let i = 0; i < count; i++) {
        const p = rim[i]!;
        if (phase.towed)
          placeTowCork(p, i / (count - 1), phase, spec.beamM, stern, root.position, heading, lag, waves, ctx.timeSec);
        else
          placeCork(p, i / (count - 1), phase, spec.beamM, side, railLocal, root.position, heading, waves, ctx.timeSec);
        const weight = phase.towed && (i === 0 || i === count - 1) ? 0.5 : i === count - 1 ? 0 : 1;
        centre.x += p.x * weight;
        centre.y += p.y * weight;
        centre.z += p.z * weight;
      }
      centre.scaleInPlace(1 / (count - 1));
      for (let i = 0; i < count; i++) {
        const p = rim[i]!,
          prev = rim[Math.max(i - 1, 0)]!,
          next = rim[Math.min(i + 1, count - 1)]!;
        const leader = i % 4 === 0 && (i !== count - 1 || phase.towed);
        const size = leader ? 0.43 + 0.39 * phase.spread : 0.67 * Math.sqrt(phase.spread);
        const scale =
          size *
          (phase.towed && (i === 0 || i === count - 1) ? 1 + 0.65 * phase.spread : 1) *
          (1 + 0.11 * Math.sin(7 * i)) *
          (1 - phase.cleared ** 3);
        const pitch = Math.atan2(prev.y - next.y, Math.hypot(next.x - prev.x, next.z - prev.z));
        cork.place(i, p.x, p.y, p.z, Math.atan2(next.x - prev.x, next.z - prev.z), 0.14 * Math.sin(i), scale, pitch);
      }
      cork.show(count);
      if (!web) {
        web = makeWeb(scene);
        web.mesh.onBeforeDrawObservable.add(drawn);
      }
      web.mesh.setEnabled(true);
      const depth = netDepth(phase);
      const head = spec.anchors.flagTop!;
      mast.set(head.x, head.y * 0.76, head.z);
      Vector3.TransformCoordinatesToRef(mast, world, mast);
      web.draw(
        ctx,
        rim,
        detail,
        phase.towed ? port : rail,
        phase.towed ? starboard : rail,
        mast,
        centre,
        phase,
        depth,
        waves,
      );
      const hauling = phase.phase === 'haul';
      const fishLimit = hauling
        ? catchFishCount(phase.catchUnits)
        : Math.ceil(phase.fullness * ('bout' in reading && reading.bout ? 9 : 4));
      for (let i = 0; i < fishLimit; i++) {
        const a = i * 2.39996,
          beat = ctx.reducedMotion ? 0 : Math.sin(ctx.timeSec * 6.2 + a);
        if (hauling) {
          // Pack the silver flanks in the rounded foot, tangential to the mesh.
          const v = 0.85 - 0.23 * ((i * 0.382 + 0.2) % 1);
          const size = (1.03 + 0.16 * Math.cos(2 * a)) * (1 - phase.cleared ** 2);
          const r = Math.max(0, bagRadius(phase, v) - 0.39) * (0.93 - 0.32 * Math.sin(1.7 * a) ** 4);
          const y = centre.y - depth * v + 0.042 * beat;
          fish.place(
            fishCount++,
            centre.x + r * Math.cos(a),
            y,
            centre.z + r * Math.sin(a),
            -a + (i % 2) * Math.PI + beat * 0.09,
            0.92 * Math.sin(3 * a) + 0.36 * beat,
            size,
            0.16 * beat + 0.32 * Math.sin(a),
          );
        } else if (!phase.towed && !ctx.reducedMotion && detail !== 'low' && phase.phase !== 'cast') {
          // A stationary seine can show fish breaking inside it. A moving tow
          // only carries the catch on haul, leaving feeding fish on their ground.
          const arc = fishBreach(ctx.timeSec, i);
          if (arc.splash >= 1) continue;
          const p = rim[(i * 7 + 3) % count]!;
          const x = centre.x + (p.x - centre.x) * 0.63 + Math.sin(a) * arc.along,
            z = centre.z + (p.z - centre.z) * 0.63 + Math.cos(a) * arc.along;
          const y = waves.heightAt?.(x, z, ctx.timeSec) ?? waves.sample(x, z, ctx.timeSec).height;
          if (arc.rise > -0.4)
            fish.place(fishCount++, x, y + arc.rise, z, a, 0.56 * beat, 1.1 + 0.16 * Math.cos(a), arc.pitch);
          if (arc.splash > 0) web.splash(x, y, z, 1.05, arc.splash, a);
        }
      }
      web.upload();

      fish.show(fishCount);
    },
    workingSide() {
      return phase.phase === 'cast' || phase.phase === 'haul' ? side : 0;
    },
    inspect() {
      return {
        phase: phase.phase,
        towed: phase.towed,
        side,
        spread: phase.spread,
        lift: phase.lift,
        trail: phase.trail,
        catchUnits: phase.catchUnits,
        floatCount: count,
        fishCount,
        drawCalls,
        floats: rim.slice(0, count).map((p) => ({ ...p })),
      };
    },
    dispose() {
      cork.mesh.dispose(false, true);
      fish.mesh.dispose(false, true);
      web?.mesh.dispose(false, true);
    },
  };
}
