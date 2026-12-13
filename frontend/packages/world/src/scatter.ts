import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { distanceToLanding, type HarbourLayout } from './harbourLayout';
import { shadeFootprint } from './groundShade';
import { InstanceBatch } from './batches';
import { species, type ElevationField } from './field';

import { LittoralPigment } from './propMaterial';
import { patchSampler, terrainStrides } from './patch';
import { oliveCaps, oliveGrove, pineStand, vegetationPost } from './groves';
import { propRange, visitVisible, viewDistance, type SceneryView } from './distance';

const renderSpecies = [...species, 'olive'] as const;

const limits = [[36, 650], [30, 260], [90, 640], [100, 480], oliveCaps] as const;
interface Placement {
  type: number;
  x: number;
  heights: number[];
  z: number;
  sx: number;
  sy: number;
  sz: number;
  cos: number;
  sin: number;
  rank: number;
}

/** Spread low growth along the contour. Keep the exposed, loose blocks at
 * the waterline and seat the inland outcrops lower in the slope. */
function settle(f: ElevationField, p: Placement) {
  const { x, z } = p;
  const dx = f.elevationAt(x + 4, z) - f.elevationAt(x - 4, z);
  const dz = f.elevationAt(x, z + 4) - f.elevationAt(x, z - 4);
  const slope = Math.hypot(dx, dz) / 8;
  const y = f.elevationAt(x, z);
  let spread = 0.38;
  if (p.type === 2) {
    const soil = vegetationPost(f, x, z);
    const cover = (soil & 15) / 15;
    if (cover < 0.24 || (y < 16 && soil >> 4 > 9) || slope > f.region.placement.macchia.maxSlope) return false;
    const growth = Math.min(1, Math.max(0, 1.75 * cover - 0.42 * slope - 0.12));
    p.sx *= 1.15 + 0.98 * growth;
    p.sz *= 1.08 + 0.62 * growth;
    p.sy *= 1.16 + 1.03 * growth;
    // On gentle shelves the lobes can spread across the slope as well.
    spread = Math.max(0.35, 1.47 - 1.8 * slope);
    // One lobe of the coarse mesh starts just above the root. Sink its
    // scaled base as well as the downhill side, equally on every terrain LOD.
    const sink = 0.23 * Math.max(0, p.sy - 1) + slope * p.sz * 0.48;
    for (let i = 0; i < p.heights.length; i++) p.heights[i] = p.heights[i]! - sink;
    // Let broad, well-rooted clumps survive offshore. Small tufts still retire first.
    if (p.sx > 1.1) p.rank *= Math.max(0.14, 1 - growth);
  } else {
    if (y < 6) return true;
    p.sy *= 0.64 + 0.25 * Math.min(1, slope);
    p.sz *= 0.83;
  }
  const angle = Math.atan2(-dx, dz) + (p.cos < 0 ? Math.PI : 0) + p.sin * spread;
  p.cos = Math.cos(angle);
  p.sin = Math.sin(angle);
  return true;
}

/** Make a repeatable stand for each tile once. Larger worlds select the same local stand. */
export function populate(
  f: ElevationField,
  tile: number,
  samplers: ReturnType<typeof patchSampler>[],
  layouts: readonly HarbourLayout[],
) {
  const result: Placement[] = [];
  if (f.tileMax[tile]! < -2) return result;
  const { region } = f;
  const west = f.bounds.minX + (tile % f.columns) * region.chunkSize;
  const south = f.bounds.minZ + Math.floor(tile / f.columns) * region.chunkSize;
  const insideTile = (x: number, z: number) =>
    x >= west && z >= south && x < west + region.chunkSize && z < south + region.chunkSize;
  let seed = (region.placement.seed ^ Math.imul(tile + 1, 0x9e3779b1)) >>> 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let type = 0; type < species.length; type++) {
    const name = species[type]!;
    const rules = region.placement[name];
    for (let i = 0; i < rules.attempts; i++) {
      const x = west + random() * region.chunkSize,
        z = south + random() * region.chunkSize;
      const y = f.elevationAt(x, z);
      if (y < rules.minHeight || y > rules.maxHeight) continue;
      const slope =
        Math.hypot(
          f.elevationAt(x + 4, z) - f.elevationAt(x - 4, z),
          f.elevationAt(x, z + 4) - f.elevationAt(x, z - 4),
        ) / 8;
      if (slope > rules.maxSlope) continue;
      const soil = vegetationPost(f, x, z);
      const sand = (soil >> 4) / 15,
        scrub = (soil & 15) / 15;
      let scale = 0.73 + random() * 0.83;
      if (name === 'talus') {
        if ((sand > 0.65 && random() < 0.95) || (y > 12 && random() > 0.09)) continue;
        scale *= 0.65 + random() * 1.25;
        // A projecting rock must be entirely inside the shoal, even at the smallest lab draft.
        const r = scale * 5;
        if (
          Math.min(f.elevationAt(x - r, z), f.elevationAt(x + r, z), f.elevationAt(x, z - r), f.elevationAt(x, z + r)) <
          -1.6
        )
          continue;
      } else {
        if ((y < 16 && sand > 0.65) || scrub < 0.24 + (name === 'macchia' ? 0 : 0.07)) continue;
        if (name === 'cypress' && scrub < 0.58) continue;
        if (
          name !== 'macchia' &&
          y < 28 &&
          Math.min(
            f.elevationAt(x - 16, z),
            f.elevationAt(x + 16, z),
            f.elevationAt(x, z - 16),
            f.elevationAt(x, z + 16),
          ) < 2
        )
          continue;
      }
      const a = random() * Math.PI * 2;
      result.push({
        type,
        x,
        heights: samplers.map(
          (sample) => sample(f, tile, x, z) - (name === 'talus' ? scale * (0.95 + 1.4 * slope) : 0.3),
        ),
        z,
        sx: scale,
        sy: scale * (0.86 + random() * 0.26),
        sz: scale * (0.86 + random() * 0.32),
        cos: Math.cos(a),
        sin: Math.sin(a),
        rank: random(),
      });
    }
  }
  // Scatter smaller neighbours along contours instead of placing isolated, equally tall crowns.
  const count = result.length;
  for (let i = 0; i < count; i++) {
    const parent = result[i]!;
    if (parent.type === 1 || parent.rank > 0.73) continue;
    const rock = parent.type === 3;
    const gradientX = f.elevationAt(parent.x + 4, parent.z) - f.elevationAt(parent.x - 4, parent.z);
    const gradientZ = f.elevationAt(parent.x, parent.z + 4) - f.elevationAt(parent.x, parent.z - 4);
    const bearing = Math.atan2(gradientX, -gradientZ);
    for (let j = 0; j < 3; j++) {
      const turn = bearing + (j === 1 ? Math.PI : 0) + (random() - 0.5) * 1.12;
      const r = (rock ? 4 : 5) + j * 2 + random() * 3;
      let x = parent.x + r * Math.cos(turn),
        z = parent.z + r * Math.sin(turn);
      if (!insideTile(x, z)) continue;
      const h = f.elevationAt(x, z);
      const scale = (0.39 + 0.42 * random()) * Math.min(1.6, parent.sx);
      if (rock) {
        const radius = 5 * scale;
        if (
          h > 20 ||
          Math.min(
            h,
            f.elevationAt(x - radius, z),
            f.elevationAt(x + radius, z),
            f.elevationAt(x, z - radius),
            f.elevationAt(x, z + radius),
          ) < -1.6
        )
          continue;
      } else if (h < 3 || Math.abs(h - f.elevationAt(parent.x, parent.z)) > 4) continue;
      const angle = random() * 2 * Math.PI;
      if (parent.type === 2) {
        // Let neighbouring bushes overlap, with some offshoots on either side of the contour.
        const offset = turn + Math.sin(angle);
        const px = parent.x + r * 0.68 * Math.cos(offset);
        const pz = parent.z + r * 0.68 * Math.sin(offset);
        if (insideTile(px, pz) && f.elevationAt(px, pz) >= region.placement.macchia.minHeight) {
          x = px;
          z = pz;
        }
      }
      result.push({
        type: rock ? 3 : parent.type === 0 && j === 2 ? 0 : 2,
        x,
        z,
        heights: samplers.map((sample) => sample(f, tile, x, z) - (rock ? scale * 1.03 : 0.23)),
        sx: scale,
        sy: scale * (0.81 + 0.42 * random()),
        sz: scale * (1 + 0.33 * random()),
        cos: Math.cos(angle),
        sin: Math.sin(angle),
        rank: random(),
      });
    }
  }
  for (let i = 0; i < count; i++) {
    const tree = result[i]!;
    if (tree.type !== 0) continue;
    for (const { x, z, scale, rank } of pineStand(f, tree.x, tree.z, tree.rank, random)) {
      if (!insideTile(x, z)) continue;
      const a = random() * Math.PI * 2;
      result.push({
        type: 0,
        x,
        z,
        heights: samplers.map((sample) => sample(f, tile, x, z) - 0.4),
        sx: scale,
        sy: scale * (0.72 + random() * 0.35),
        sz: scale * (0.82 + random() * 0.29),
        cos: Math.cos(a),
        sin: Math.sin(a),
        rank,
      });
    }
  }
  // Shape the final patches after seeding neighbours, so tuning the undergrowth
  // does not move nearby trees or change the positions of coastal rocks.
  return result.filter((p) => {
    if ((p.type === 2 || p.type === 3) && !settle(f, p)) return false;
    const reach = Math.max(9, (p.type === 0 ? 7 : 5) * Math.max(p.sx, p.sz));
    return !layouts.some(
      ({ port, parts }) =>
        Math.abs(p.x - port.quay.x) < 145 &&
        Math.abs(p.z - port.quay.z) < 145 &&
        (distanceToLanding(layouts, p.x, p.z) < reach ||
          parts.some((part) => Math.abs(p.x - part.x) < reach && Math.abs(p.z - part.z) < reach)),
    );
  });
}

/** Local ambient occlusion under the crowns and stone feet, baked once from actual placements. */
function groundShade(f: ElevationField, stands: Placement[][], layouts: readonly HarbourLayout[]) {
  const sizeX = f.width - 1,
    sizeZ = f.height - 1;
  const pixels = new Uint8Array(sizeX * sizeZ);
  const canopy = [7.8, 3.8, 4.1, 4.5];
  function stamp(px: number, pz: number, radius: number, opacity = 1) {
    shadeFootprint(f, px, pz, radius, (k, value) => {
      pixels[k] = Math.max(pixels[k]!, Math.round(value * opacity));
    });
  }
  for (const stand of stands)
    for (const p of stand) if (p.type < 4) stamp(p.x, p.z, canopy[p.type]! * Math.max(p.sx, p.sz));
  for (const { parts } of layouts)
    for (const p of parts) {
      if (p.kind.includes('house') || p.kind === 'warehouse' || p.kind === 'watchtower' || p.kind === 'chapel')
        stamp(p.x, p.z, 16, 0.77);
      else if (p.kind === 'terrace' && p.width > 5) stamp(p.x, p.z, p.width * 0.92, 0.63);
    }
  return pixels;
}

export async function createScatter(scene: Scene, f: ElevationField, base: string, layouts: readonly HarbourLayout[]) {
  const container = await LoadAssetContainerAsync(base + 'littoral.glb', scene);
  const mat = new StandardMaterial('Coastal foliage and talus', scene);
  mat.specularColor = Color3.Black();
  const rock = new StandardMaterial('Weathered talus', scene);
  rock.specularColor = Color3.Black();
  const pigment = new Texture(base + 'earth.png', scene);
  const canopy = new LittoralPigment(mat, pigment);
  const batches: InstanceBatch[][] = [];
  for (let type = 0; type < renderSpecies.length; type++) {
    const name = renderSpecies[type]!;
    const pair: InstanceBatch[] = [];
    for (let lod = 0; lod < 2; lod++) {
      const mesh = container.meshes.find((m) => m.name === `${name}-${lod}`);
      if (!(mesh instanceof Mesh)) throw new Error(`Missing littoral mesh ${name}-${lod}`);
      mesh.parent = null;
      mesh.material = name === 'talus' ? rock : mat;
      // glTF stores linear pigments. StandardMaterial's vertex tint is in display space.
      const colours = mesh.getVerticesData(VertexBuffer.ColorKind);
      if (colours) {
        for (let i = 0; i < colours.length; i++) if (i % 4 !== 3) colours[i] = Math.pow(colours[i]!, 1 / 2.2);
        mesh.setVerticesData(VertexBuffer.ColorKind, colours, false, 4);
      }
      scene.addMesh(mesh);
      pair.push(new InstanceBatch(mesh, limits[type]![lod]!));
    }
    batches.push(pair);
  }
  const samplers = terrainStrides.map((stride) => patchSampler(f.region.cellsPerChunk, stride));
  const stands = Array.from({ length: f.tileMax.length }, (_, tile) => populate(f, tile, samplers, layouts));
  for (const [tile, stand] of stands.entries()) {
    for (const tree of oliveGrove(f, tile, layouts)) {
      const { x, z, scale, angle, rank } = tree;
      if (stand.some((p) => p.type < 2 && (p.x - x) ** 2 + (p.z - z) ** 2 < 45)) continue;
      stand.push({
        // Some gaps in the cultivated stands retain low maquis.
        type: rank < 0.19 ? 2 : 4,
        x,
        z,
        heights: samplers.map((sample) => sample(f, tile, x, z) - 0.2),
        sx: scale,
        sy: scale,
        sz: scale,
        cos: Math.cos(angle),
        sin: Math.sin(angle),
        rank,
      });
    }
  }
  type Candidate = { p: Placement; d: number; lod: number; morphEnd: number; split: number; end: number };
  const visible = renderSpecies.map(() => [] as Candidate[]);
  return {
    batches,
    canopy,
    materials: [mat, rock],
    paintTalus: (biome: RawTexture) => new LittoralPigment(rock, pigment, { biome, field: f }),
    shade: groundShade(f, stands, layouts),
    select(tile: number, detail: number, lod: number, morphEnd: number, view: SceneryView, guard: number) {
      for (const p of stands[tile]!) {
        const d2 = viewDistance(p.x, p.z, view);
        if (!Number.isFinite(d2)) continue;
        const range = propRange(p.type, p.sx, p.rank, detail);
        if (!range || d2 > (range.end + guard) ** 2) continue;
        visible[p.type]!.push({ p, d: Math.sqrt(d2), lod, morphEnd, ...range });
      }
    },
    finish(guard: number) {
      const shadeTrees: Placement[] = [];
      for (const [type, stand] of visible.entries()) {
        const near = batches[type]![0]!,
          far = batches[type]![1]!;
        visitVisible(stand, limits[type]!, guard, ({ p, lod, morphEnd, split, end }, fine, coarse) => {
          const y = p.heights[lod]!;
          const lift = (p.heights[lod + 1] ?? y) - y;
          if (fine) near.add(p.x, y, p.z, morphEnd, lift, split, end, p);
          if (coarse) far.add(p.x, y, p.z, morphEnd, lift, fine ? -split : 0, end, p);
          if (type === 4) shadeTrees.push(p);
        });
        stand.length = 0;
      }
      return shadeTrees;
    },
    dispose() {
      container.dispose();
      mat.dispose();
      rock.dispose();
      pigment.dispose();
    },
  };
}
