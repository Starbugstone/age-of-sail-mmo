import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext, QualityPreset, ShipVisual, WaveSampler } from '@aos/contracts';
import type { DeckStation } from './crew';
import { catchFishCount, netPose, placeCork, type NetPoint, type NetReading } from './nets';
import { makeNetGear } from './netGear';

const MAX_CORKS = 32,
  MAX_FISH = 20;
const TAU = 2 * Math.PI;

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
    place(i: number, x: number, y: number, z: number, yaw: number, roll: number, scale: number) {
      pos.set(x, y, z);
      size.setAll(scale);
      Quaternion.RotationYawPitchRollToRef(yaw, 0, roll, rot);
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

/** A cork rope, two hauling warps and staggered knots down the hanging web, all in one line draw. */
function makeWeb(scene: Scene, n: number, rows: number) {
  const pairs: [number, number][] = [];
  const colors: Color4[][] = [];
  const rope = new Color4(0.53, 0.42, 0.27, 1),
    twine = new Color4(0.29, 0.34, 0.3, 0.76);
  function link(a: number, b: number, color: Color4) {
    pairs.push([a, b]);
    colors.push([color, color]);
  }
  const railIndex = (rows + 1) * n;
  link(railIndex, 0, rope);
  link(railIndex, n - 2, rope);
  for (let i = 0; i < n; i++) {
    link(i, (i + 1) % n, rope);
    for (let j = 0; j < rows; j++) {
      const base = (j + 1) * n;
      link(j * n + i, base + i, twine);
      link(j * n + i, base + ((i + n + (j % 2 ? 1 : -1)) % n), twine);
    }
  }
  const drops = 8;
  const drip = new Color4(0.65, 0.79, 0.8, 0.65);
  for (let i = 0; i < drops; i++) link(railIndex + 1 + 2 * i, railIndex + 2 + 2 * i, drip);
  const points = Array.from({ length: railIndex + 1 + drops * 2 }, () => new Vector3());
  const lines = pairs.map(([a, b]) => [points[a]!, points[b]!]);
  const mesh = CreateLineSystem('net knotted hemp', { lines, colors, updatable: true }, scene);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  const vertices = new Float32Array(6 * pairs.length);
  return {
    mesh,
    n,
    rows,
    points,
    railIndex,
    drops,
    upload() {
      for (let i = 0; i < pairs.length; i++) {
        const [a, b] = pairs[i]!;
        points[a]!.toArray(vertices, 6 * i);
        points[b]!.toArray(vertices, 6 * i + 3);
      }
      mesh.geometry!.updateVerticesDataDirectly('position', vertices, 0);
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
      const rows = count === MAX_CORKS ? 7 : 4;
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
        const scale = (i % 6 === 0 ? 1.48 : 0.96 + 0.08 * Math.sin(7 * i)) * (0.72 + 0.28 * phase.spread);
        cork.place(i, p.x, p.y, p.z, Math.atan2(next.x - p.x, next.z - p.z), 0.14 * Math.sin(i), scale);
      }
      cork.show(count);
      if (detailed) {
        if (web?.n !== count) {
          web?.mesh.dispose(false, true);
          web = makeWeb(scene, count, rows);
          web.mesh.onAfterRenderObservable.add(drawn);
        }
        web.mesh.setEnabled(true);
        web.points[web.railIndex]!.copyFrom(rail);
        // The leadline hangs below the corks. Gathering the mouth pulls the full pocket into daylight.
        const depth = 1.05 + 0.11 * catchFishCount(phase.catchUnits);
        const wetBand = 0.25 * phase.spread;
        for (let row = 0; row <= rows; row++) {
          const v = row / rows,
            taper = 0.91 * v * v + wetBand * Math.min(row, 2) * (1 - v);
          for (let i = 0; i < count; i++) {
            const p = rim[i]!,
              q = rim[(i + 1) % count]!,
              shift = (row % 2) * 0.5;
            const x = p.x + (q.x - p.x) * shift,
              y = p.y + (q.y - p.y) * shift,
              z = p.z + (q.z - p.z) * shift;
            const px = x + (centre.x - x) * taper,
              pz = z + (centre.z - z) * taper;
            // The sea is opaque. Project the first course of wet twine into its surface skin,
            // then let the deeper knots disappear behind crests and emerge naturally on the haul.
            let py = y - depth * v;
            if (row === 1 && wetBand > 0) {
              const surface = waves.heightAt?.(px, pz, ctx.timeSec) ?? waves.sample(px, pz, ctx.timeSec).height;
              py += (surface + 0.025 - py) * phase.spread;
            }
            web.points[row * count + i]!.set(px, py, pz);
          }
        }
        for (let i = 0; i < web.drops; i++) {
          const a = (TAU * i) / web.drops,
            t = (ctx.timeSec * 1.1 + i * 0.618) % 1;
          const p = web.points[web.railIndex + 1 + 2 * i]!,
            q = web.points[web.railIndex + 2 + 2 * i]!;
          p.set(centre.x + 0.4 * Math.cos(a), centre.y - depth - 1.6 * t * t, centre.z + 0.6 * Math.sin(a));
          q.copyFrom(p);
          if (!ctx.reducedMotion && phase.lift > 0.25) q.y -= 0.06 + 0.09 * t;
        }
        web.upload();
        const hauling = phase.phase === 'haul';
        const fishLimit = hauling
          ? catchFishCount(phase.catchUnits)
          : Math.ceil(phase.fullness * ('bout' in reading && reading.bout ? 9 : 4));
        for (let i = 0; i < fishLimit; i++) {
          const a = i * 2.39996,
            beat = ctx.reducedMotion ? 0 : Math.sin(ctx.timeSec * 6.2 + a);
          if (hauling) {
            const r = 0.6 * Math.sqrt((i + 0.5) / fishLimit);
            const y = centre.y - depth * (0.5 + 0.18 * Math.cos(3 * a)) + 0.07 * beat;
            fish.place(
              fishCount++,
              centre.x + r * Math.cos(a),
              y,
              centre.z + r * Math.sin(a),
              a + beat * 0.15,
              0.8 + 0.4 * beat,
              0.73,
            );
          } else if (!ctx.reducedMotion) {
            const pulse = (ctx.timeSec * 0.31 + i * 0.618) % 1;
            if (pulse > 0.22) continue;
            const p = rim[(i * 7 + 3) % count]!,
              crest = Math.sin((Math.PI * pulse) / 0.22);
            const x = centre.x + (p.x - centre.x) * 0.81,
              z = centre.z + (p.z - centre.z) * 0.81;
            const y = waves.heightAt?.(x, z, ctx.timeSec) ?? waves.sample(x, z, ctx.timeSec).height;
            fish.place(fishCount++, x + 0.5 * pulse, y - 0.18 + 0.46 * crest, z, a, 1.3 * crest, 0.82);
          }
        }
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
