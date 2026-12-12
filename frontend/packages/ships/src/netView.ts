import { makeWeb } from './netWeb';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext, QualityPreset, ShipVisual, WaveSampler } from '@aos/contracts';
import type { DeckStation } from './crew';
import { catchFishCount, fishBreach, netDepth, netPose, placeCork, type NetPoint, type NetReading } from './nets';
import { makeNetGear } from './netGear';

const MAX_CORKS = 32,
  MAX_FISH = 20;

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

export function createNetView(ship: ShipVisual, waves: WaveSampler, stations: readonly DeckStation[]) {
  const { root, spec } = ship,
    scene = root.getScene();
  const cork = instanceBatch(scene, 'cork', MAX_CORKS),
    fish = instanceBatch(scene, 'fish', MAX_FISH);
  const rim: NetPoint[] = Array.from({ length: MAX_CORKS }, () => ({ x: 0, y: 0, z: 0, waterY: 0 }));
  const centre = new Vector3(),
    rail = new Vector3(),
    mast = new Vector3(),
    railLocal = new Vector3();
  const rails = stations.filter((p) => p.job === 'rail').sort((a, b) => Math.abs(a.z) - Math.abs(b.z));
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
      const detailed = quality !== 'low' && distance < 125;
      count = !detailed ? 12 : quality === 'high' && distance < 78 ? MAX_CORKS : 22;

      const station = rails.find((p) => Math.sign(p.x) === side)!;
      railLocal.set(side * spec.beamM * 0.49, station.y + 0.86, station.z);
      Vector3.TransformCoordinatesToRef(railLocal, root.computeWorldMatrix(true), rail);
      railLocal.y = rail.y;
      centre.setAll(0);
      for (let i = 0; i < count; i++) {
        const p = rim[i]!;
        placeCork(p, i / count, phase, spec.beamM, side, railLocal, root.position, heading, waves, ctx.timeSec);
        centre.x += p.x;
        centre.y += p.y;
        centre.z += p.z;
      }
      centre.scaleInPlace(1 / count);
      for (let i = 0; i < count; i++) {
        const p = rim[i]!,
          next = rim[(i + 1) % count]!;
        const scale = (i % 6 === 0 ? 1.35 : 0.94 + 0.12 * Math.sin(7 * i)) * (0.55 + 0.45 * phase.spread);
        const pitch = Math.atan2(p.y - next.y, Math.hypot(next.x - p.x, next.z - p.z));
        cork.place(i, p.x, p.y, p.z, Math.atan2(next.x - p.x, next.z - p.z), 0.14 * Math.sin(i), scale, pitch);
      }
      cork.show(count);
      if (detailed) {
        if (!web) {
          web = makeWeb(scene);
          web.mesh.onBeforeDrawObservable.add(drawn);
        }
        web.mesh.setEnabled(true);
        const depth = netDepth(phase);
        const head = spec.anchors.flagTop!;
        mast.set(head.x, head.y * 0.76, head.z);
        Vector3.TransformCoordinatesToRef(mast, root.getWorldMatrix(), mast);
        web.draw(ctx, rim, count, rail, mast, centre, phase, depth, waves);
        const hauling = phase.phase === 'haul';
        const fishLimit = hauling
          ? catchFishCount(phase.catchUnits)
          : Math.ceil(phase.fullness * ('bout' in reading && reading.bout ? 9 : 4));
        for (let i = 0; i < fishLimit; i++) {
          const a = i * 2.39996,
            beat = ctx.reducedMotion ? 0 : Math.sin(ctx.timeSec * 6.2 + a);
          if (hauling) {
            const r = 0.77 * Math.sqrt((i + 0.5) / fishLimit);
            const y = centre.y - depth * (0.57 + 0.21 * Math.cos(3 * a)) + 0.07 * beat;
            fish.place(
              fishCount++,
              centre.x + r * Math.cos(a),
              y,
              centre.z + r * Math.sin(a),
              a + beat * 0.15,
              0.8 + 0.4 * beat,
              0.82 + 0.08 * Math.cos(2 * a),
              0.3 * beat + 0.36 * Math.sin(a),
            );
          } else if (!ctx.reducedMotion && phase.phase !== 'cast') {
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
      } else web?.mesh.setEnabled(false);
      fish.show(fishCount);
    },
    workingSide() {
      return phase.phase === 'cast' || phase.phase === 'haul' ? side : 0;
    },
    inspect() {
      return {
        phase: phase.phase,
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
