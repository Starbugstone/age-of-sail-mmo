import type { Scene } from '@babylonjs/core/scene';
import type { EnvironmentSystem, QualityPreset, WorldSystem } from '@aos/contracts';
import { terrainBands } from './distance';
import { sceneryRange } from './sceneryRange';
import { createHorizon } from './horizon';
import { loadRegion } from './region';
import { createScatter } from './scatter';
import { distanceToLanding, harbourLayouts, harbourObstruction } from './harbourLayout';
import { createHarbours } from './harbours';
import { createLandLight } from './landLight';
import { createTerrain } from './terrain';

export interface WorldOptions {
  readonly environment?: EnvironmentSystem;
  readonly regionId: string;
  readonly quality: QualityPreset;
  readonly assetBaseUrl: string;
}

export async function createWorld(scene: Scene, options: WorldOptions): Promise<WorldSystem> {
  const { field, chart } = await loadRegion(options.regionId);
  const base = options.assetBaseUrl + 'world/';
  const layouts = harbourLayouts(options.regionId, field);
  const [props, harbours] = await Promise.all([
    createScatter(scene, field, base, layouts),
    createHarbours(scene, layouts, base),
  ]);
  const terrain = createTerrain(scene, field, base, props.shade);
  props.paintTalus(terrain.biome);
  const range = sceneryRange(field.region);
  range.attach(terrain.material, true);
  for (const mat of props.materials) range.attach(mat);
  const light = createLandLight(scene, field, options.environment);
  const horizon = createHorizon(scene, field.region, terrain.pigment, options.environment);
  for (const material of [terrain.material, ...props.materials, ...harbours.materials]) light.attach(material);
  function setSurfaceQuality(q: QualityPreset) {
    terrain.surface.detail = q === 'high' ? 2 : q === 'medium' ? 1 : 0;
    light.setQuality(q);
    horizon.setQuality(q);
  }
  setSurfaceQuality(options.quality);
  const batches = [...terrain.lods, ...props.batches.flat()];
  const { chunkSize: size } = field.region;
  // A fixed neighbourhood bounds selection work even on larger charts.
  const offsets: { x: number; z: number }[] = [];
  for (let z = -9; z <= 9; z++) for (let x = -9; x <= 9; x++) offsets.push({ x, z });
  offsets.sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z);
  let quality = options.quality;
  let cellX = NaN,
    cellZ = NaN;
  let cameraCellX = NaN,
    cameraCellZ = NaN,
    sector = NaN,
    aspect = NaN;
  return {
    query: {
      bounds: field.bounds,
      elevationAt: (x, z) => field.elevationAt(x, z),
      distanceToLanding: (x, z) => distanceToLanding(layouts, x, z),
      obstructionAt: (x, z) => harbourObstruction(layouts, x, z),
    },
    chart,
    shore: {
      reflectionMeshes: [...terrain.lods.map((batch) => batch.mesh), ...harbours.reflections],
      elevationTexture: terrain.heights,
      bounds: field.bounds,
      nodeAligned: true,
      elevationAt: (x, z) => field.elevationAt(x, z),
    },
    terrainOccludes: (from, to) => field.occludes(from, to),
    spawn: field.region.spawn,
    update(ctx) {
      range.update(ctx);
      horizon.update();
      harbours.update(ctx, quality, options.environment?.isDark ?? false);
      props.canopy.setSway(
        ctx.wind ?? options.environment?.environment.wind,
        ctx.timeSec,
        quality !== 'low' && !ctx.reducedMotion,
      );
      const selectionStep = size / 8;
      const col = Math.floor((ctx.focus.x - field.bounds.minX) / selectionStep);
      const row = Math.floor((ctx.focus.z - field.bounds.minZ) / selectionStep);
      const camera = ctx.camera;
      const eyeX = Math.floor((camera.position.x - field.bounds.minX) / selectionStep);
      const eyeZ = Math.floor((camera.position.z - field.bounds.minZ) / selectionStep);
      const turn = Math.round(
        (Math.atan2(ctx.focus.x - camera.position.x, ctx.focus.z - camera.position.z) * 8) / Math.PI,
      );
      const ratio = scene.getEngine().getAspectRatio(camera);
      if (
        col === cellX &&
        row === cellZ &&
        eyeX === cameraCellX &&
        eyeZ === cameraCellZ &&
        turn === sector &&
        ratio === aspect
      )
        return;
      cameraCellX = eyeX;
      cameraCellZ = eyeZ;
      sector = turn;
      aspect = ratio;
      const east = Math.sin((turn * Math.PI) / 8),
        north = Math.cos((turn * Math.PI) / 8);
      // Enclose the camera frustum plus the half-sector, tile radius and snapped eye cell.
      const halfAngle = Math.min(1.55, Math.atan(Math.tan(camera.fov * 0.5) * ratio) * 1.12 + Math.PI / 16);
      const sinHalf = Math.sin(halfAngle),
        cosHalf = Math.cos(halfAngle);
      const margin = size * 0.71 + selectionStep * 1.5;
      const eyeWorldX = field.bounds.minX + (eyeX + 0.5) * selectionStep;
      const eyeWorldZ = field.bounds.minZ + (eyeZ + 0.5) * selectionStep;
      const view = {
        x: eyeWorldX,
        z: eyeWorldZ,
        east,
        north,
        sinHalf,
        cosHalf,
        margin: selectionStep + 8,
      };
      cellX = col;
      cellZ = row;
      const focusX = (col + 0.5) * selectionStep + field.bounds.minX,
        focusZ = (row + 0.5) * selectionStep + field.bounds.minZ;
      const detail = quality === 'high' ? 1 : quality === 'medium' ? 0.79 : 0.56;
      const bands = terrainBands(size, detail);
      const guard = selectionStep * Math.SQRT1_2 + 1;
      for (let i = 0; i < batches.length; i++) batches[i]!.count = 0;
      for (let i = 0; i < offsets.length; i++) {
        const offset = offsets[i]!;
        const x = Math.floor(col / 8) + offset.x,
          z = Math.floor(row / 8) + offset.z;
        if (x < 0 || z < 0 || x >= field.columns || z >= field.rows) continue;
        const tile = z * field.columns + x;
        if (field.tileMax[tile]! < -4) continue;
        const west = field.bounds.minX + x * size,
          south = field.bounds.minZ + z * size;
        const rx = west + size * 0.5 - eyeWorldX,
          rz = south + size * 0.5 - eyeWorldZ;
        const ahead = rx * east + rz * north,
          side = Math.abs(rx * north - rz * east);
        if (side * cosHalf - ahead * sinHalf > margin || ahead < -margin) continue;
        const dx = Math.max(0, west - focusX, focusX - (west + size));
        const dz = Math.max(0, south - focusZ, focusZ - (south + size));
        const d2 = dx * dx + dz * dz;
        if (d2 > bands[2]!.limit2) continue;
        const lod = d2 < bands[0]!.limit2 ? 0 : d2 < bands[1]!.limit2 ? 1 : 2;
        const end = bands[lod]!.morphEnd;
        terrain.lods[lod]!.add(west, 0, south, end);
        const nearEye = Math.hypot(Math.max(0, Math.abs(rx) - size * 0.5), Math.max(0, Math.abs(rz) - size * 0.5));
        if (nearEye < detail * 2050 + guard) props.select(tile, detail, lod, end, view, guard);
      }
      terrain.shadeOlives(props.finish(guard));
      for (let i = 0; i < batches.length; i++) batches[i]!.apply();
    },
    setQuality(next) {
      if (next !== quality) {
        quality = next;
        setSurfaceQuality(next);
        cellX = NaN;
      }
    },
    dispose() {
      harbours.dispose();
      props.dispose();
      terrain.dispose();
      light.dispose();
      horizon.dispose();
    },
  };
}
