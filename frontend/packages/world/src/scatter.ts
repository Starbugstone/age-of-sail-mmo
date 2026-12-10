import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { HarbourLayout } from './harbourLayout';
import { shadeFootprint } from './groundShade';
import { InstanceBatch } from './batches';
import { species, type ElevationField } from './field';

import { LittoralPigment } from './propMaterial';
import { patchSampler } from './patch';
import {
  closestOlives,
  oliveCaps,
  oliveGrove,
  oliveLod,
  oliveViewDistance,
  type OliveView,
  type OliveCandidate,
} from './groves';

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

/** Make a repeatable stand for each tile once. Larger worlds select the same local stand. */
function populate(f: ElevationField, tile: number, samplers: ReturnType<typeof patchSampler>[]) {
  const result: Placement[] = [];
  if (f.tileMax[tile]! < -2) return result;
  const { region } = f;
  const west = f.bounds.minX + (tile % f.columns) * region.chunkSize;
  const south = f.bounds.minZ + Math.floor(tile / f.columns) * region.chunkSize;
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
      const k = Math.round((z - f.bounds.minZ) / f.spacing) * f.width + Math.round((x - f.bounds.minX) / f.spacing);
      const sand = (f.surface[k]! >> 4) / 15,
        scrub = (f.surface[k]! & 15) / 15;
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
  return result;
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
  const samplers = [1, 4, 8].map((stride) => patchSampler(f.region.cellsPerChunk, stride));
  const stands = Array.from({ length: f.tileMax.length }, (_, tile) =>
    populate(f, tile, samplers).filter(
      (p) =>
        !layouts.some(
          ({ port, parts }) =>
            Math.abs(p.x - port.quay.x) < 145 &&
            Math.abs(p.z - port.quay.z) < 145 &&
            parts.some((part) => Math.abs(p.x - part.x) < 9 && Math.abs(p.z - part.z) < 9),
        ),
    ),
  );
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
  const olives: OliveCandidate<Placement>[] = [];
  return {
    batches,
    canopy,
    materials: [mat, rock],
    paintTalus: (biome: RawTexture) => new LittoralPigment(rock, pigment, { biome, field: f }),
    shade: groundShade(f, stands, layouts),
    select(tile: number, x: number, z: number, detail: number, terrainLod: number, view: OliveView) {
      const stand = stands[tile]!;
      const near = detail * 230,
        far = detail * 2050;
      for (let i = 0; i < stand.length; i++) {
        const p = stand[i]!;
        if (p.type === 4) {
          const d2 = oliveViewDistance(p.x, p.z, view);
          const lod = oliveLod(d2, detail, p.rank);
          if (lod >= 0) olives.push({ tree: p, d2, lod, terrainLod });
          continue;
        }
        const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d2 > far * far || p.rank > detail) continue;
        // Low shrubs disappear first. Thin the remaining distant grove before switching geometry.
        if (d2 > (800 * detail) ** 2 && p.rank > (p.type === 2 ? 0.1 : 0.49)) continue;
        if (d2 > (1300 * detail) ** 2 && p.rank > (p.type === 2 ? 0.025 : 0.23)) continue;
        const batch = batches[p.type]![d2 < near * near ? 0 : 1]!;
        batch.add(p.x, p.heights[terrainLod]!, p.z, p.sx, p.sy, p.sz, p.cos, p.sin);
      }
    },
    finishOlives() {
      const drawn = closestOlives(olives);
      const shadeTrees: Placement[] = [];
      for (const [lod, trees] of drawn.entries()) {
        for (const { tree: p, terrainLod } of trees) {
          batches[4]![lod]!.add(p.x, p.heights[terrainLod]!, p.z, p.sx, p.sy, p.sz, p.cos, p.sin);
          shadeTrees.push(p);
        }
      }
      olives.length = 0;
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
