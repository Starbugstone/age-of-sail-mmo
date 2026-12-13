import { outskirts } from './outskirts';
import { limewash } from '../port/artMesh';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { OceanSystem, Vec2 } from '@aos/contracts';
import { radius, side, step, type Terrain } from './relief';
import { distance, ports } from './geography';
import { createWaterfront } from './townScene';

/** Keep the high-resolution seabed under the ship while the next patch is built off-thread. */
export function createCoastline(scene: Scene, ocean: OceanSystem, origin: Vec2, fail: (message: string) => void) {
  const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
  const land = new StandardMaterial('Coastal slopes', scene);
  land.specularColor = Color3.Black();
  land.backFaceCulling = false;
  land.diffuseTexture = limewash(scene);
  const towns = new Map<string, ReturnType<typeof createWaterfront>['waterfront']>();
  let tile: { mesh: Mesh; texture: RawTexture; center: Vec2 } | undefined;
  let requested: Vec2 | undefined, lastCheck: Vec2 | undefined;
  worker.onerror = () => fail('The coastline could not be loaded.');
  worker.onmessage = ({ data }: MessageEvent<Terrain | null>) => {
    if (!data) {
      fail('Coastal elevation data unavailable. Reload to try again.');
      return;
    }
    const { center, heights, positions, indices, colors, uv } = data;
    if (!requested || distance(center, requested) > 0) return;
    const mesh = new Mesh('Mediterranean coast', scene);
    if (indices.length) {
      const vd = new VertexData();
      vd.positions = positions;
      vd.indices = indices;
      vd.colors = colors;
      vd.uvs = uv;
      const normals = new Float32Array(positions.length);
      VertexData.ComputeNormals(positions, indices, normals);
      vd.normals = normals;
      vd.applyToMesh(mesh);
      mesh.material = land;
      mesh.receiveShadows = true;
      if (data.sites.length) {
        const suburbs = outskirts(scene, data.sites);
        suburbs.unfreezeWorldMatrix();
        suburbs.parent = mesh;
        suburbs.material = land;
      }
    }
    const texture = RawTexture.CreateRTexture(
      heights,
      side,
      side,
      scene,
      false,
      false,
      Texture.NEAREST_SAMPLINGMODE,
      Constants.TEXTURETYPE_FLOAT,
    );
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    mesh.position.set(center.x - origin.x, 0, center.z - origin.z);
    const minX = mesh.position.x - radius,
      minZ = mesh.position.z - radius;
    ocean.setShore({
      bounds: { minX, minZ, maxX: minX + 2 * radius, maxZ: minZ + 2 * radius },
      nodeAligned: true,
      elevationTexture: texture,
      reflectionMeshes: indices.length ? [mesh] : [],
      elevationAt(x, z) {
        const u = (x - minX) / step,
          v = (z - minZ) / step;
        const i = Math.min(side - 2, Math.floor(u)),
          j = Math.min(side - 2, Math.floor(v)),
          fx = u - i,
          fz = v - j;
        const k = j * side + i;
        const a = heights[k]!,
          b = heights[k + 1]!,
          c = heights[k + side]!,
          d = heights[k + side + 1]!;
        return fx >= fz ? a + fx * (b - a) + fz * (d - b) : a + fx * (d - c) + fz * (c - a);
      },
    });
    tile?.mesh.dispose();
    tile?.texture.dispose();
    tile = { mesh, texture, center };
  };
  return {
    update(p: Vec2, rebase = false) {
      if (rebase || !lastCheck || distance(lastCheck, p) > 80) {
        lastCheck = { ...p };
        for (const port of ports) {
          const { town } = port;
          let root = towns.get(town.id);
          const range = distance(port, p);
          if (range > 2600) {
            if (root) {
              root.dispose(false, true);
              towns.delete(town.id);
            }
            continue;
          }
          if (!root && range < 2300) {
            root = createWaterfront(scene, town, (ok) => {
              if (!ok) console.warn('Landmark unavailable', town.id);
            }).waterfront;
            towns.set(town.id, root);
          }
          if (root) {
            root.rotation.y = port.headingRad;
            root.position.set(port.x - origin.x, 1.65, port.z - origin.z);
          }
        }
      }
      if (rebase || !requested || distance(p, requested) > 490) {
        const snap = (n: number) => Math.round(n / 512) * 512;
        requested = { x: snap(p.x), z: snap(p.z) };
        worker.postMessage({ center: requested, base: new URL('assets/world/relief/', document.baseURI).href });
      }
      if (tile && rebase) tile.mesh.position.set(tile.center.x - origin.x, 0, tile.center.z - origin.z);
      return !!tile && distance(p, tile.center) < radius;
    },
    dispose() {
      worker.terminate();
      tile?.texture.dispose();
    },
  };
}
