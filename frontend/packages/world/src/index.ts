/**
 * PLACEHOLDER region. Owner: scenery & land agent, who replaces this with a data-driven,
 * chunked/streamed coastal region (shared/data/world) matching the concept art.
 * Keep `createWorld` and the WorldSystem contract.
 */
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { Bounds2, ChartData, QualityPreset, Vec2, WorldQuery, WorldSystem } from '@aos/contracts';

export interface WorldOptions {
  readonly regionId: string;
  readonly quality: QualityPreset;
  readonly assetBaseUrl: string;
}

const BOUNDS: Bounds2 = { minX: -4000, minZ: -4000, maxX: 4000, maxZ: 4000 };
const ISLAND = { x: 900, z: -600, r: 450 };
const coastZ = (x: number): number => 2200 + 250 * Math.sin(x / 600) + 120 * Math.sin(x / 230);

function elevationAt(x: number, z: number): number {
  const mainland = (z - coastZ(x)) * 0.06;
  const island = (ISLAND.r - Math.hypot(x - ISLAND.x, z - ISLAND.z)) * 0.08;
  const e = Math.max(mainland, island);
  return e > 0 ? Math.min(160, e + 6 * Math.sin(x / 90) * Math.cos(z / 110)) : Math.max(-45, e);
}

function buildChart(): ChartData {
  const mainland: Vec2[] = [];
  for (let x = BOUNDS.minX; x <= BOUNDS.maxX; x += 40) mainland.push({ x, z: coastZ(x) });
  mainland.push({ x: BOUNDS.maxX, z: BOUNDS.maxZ }, { x: BOUNDS.minX, z: BOUNDS.maxZ });
  const island: Vec2[] = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    island.push({ x: ISLAND.x + Math.sin(a) * ISLAND.r, z: ISLAND.z + Math.cos(a) * ISLAND.r });
  }
  return {
    regionId: 'lab-region',
    bounds: BOUNDS,
    coastlines: [mainland, island],
    shallows: [],
    places: [
      { id: 'isola', name: 'Isola Bianca', kind: 'island', pos: { x: ISLAND.x, z: ISLAND.z } },
      { id: 'wild-shore', name: 'Wild Shore', kind: 'bay', pos: { x: -600, z: 2050 } },
    ],
  };
}

export async function createWorld(scene: Scene, _options: WorldOptions): Promise<WorldSystem> {
  const query: WorldQuery = { bounds: BOUNDS, elevationAt };
  const size = BOUNDS.maxX - BOUNDS.minX;
  const ground = CreateGround('ph-terrain', { width: size, height: size, subdivisions: 200, updatable: true }, scene);
  const positions = ground.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i + 1] = elevationAt(positions[i]!, positions[i + 2]!);
  }
  ground.updateVerticesData(VertexBuffer.PositionKind, positions);
  ground.createNormals(true);
  const mat = new StandardMaterial('ph-terrain-mat', scene);
  mat.diffuseColor = Color3.FromHexString('#C5BA98');
  mat.specularColor = Color3.Black();
  ground.material = mat;

  return {
    query,
    chart: buildChart(),
    shore: null,
    spawn: { pos: { x: 0, z: -1500 }, headingRad: 0.35 },
    update() {},
    setQuality() {},
    dispose() {
      ground.dispose();
      mat.dispose();
    },
  };
}
