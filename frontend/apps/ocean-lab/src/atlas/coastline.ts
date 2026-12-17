import { coastalAir, coastalMaterials } from './coastalMaterial';
import { scatter } from './coastalScatter';
import { nearElevation } from './coastalMesh';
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
import type { EnvironmentSystem, OceanSystem, QualityPreset, Vec2 } from '@aos/contracts';
import { radius, side, step, type Terrain } from './relief';
import { distance, ports } from './geography';
import { createWaterfront, fillLight } from './townScene';

/** Keep the high-resolution seabed under the ship while the next patch is built off-thread. */
export function createCoastline(
  scene: Scene,
  ocean: OceanSystem,
  origin: Vec2,
  fail: (message: string) => void,
  lighting: EnvironmentSystem & { readonly lampLevel: number },
) {
  const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
  const materials = coastalMaterials(scene, origin, lighting);
  const plaster = new StandardMaterial('Outer district limewash', scene);
  plaster.specularColor = Color3.Black();
  plaster.backFaceCulling = false;
  plaster.twoSidedLighting = true;
  plaster.diffuseTexture = limewash(scene);
  // Towns fade into the distance with the hills they stand on.
  coastalAir(plaster);
  const amber = new StandardMaterial('Distant lamplight', scene);
  amber.disableLighting = true;
  let quality: QualityPreset = 'medium';
  let setScatter: ReturnType<typeof scatter> | undefined;
  const towns = new Map<string, ReturnType<typeof createWaterfront>['waterfront']>();
  let tile: { mesh: Mesh; texture: RawTexture; center: Vec2 } | undefined;
  let requested: Vec2 | undefined, lastCheck: Vec2 | undefined;
  worker.onerror = () => fail('The coastline could not be loaded.');
  worker.onmessage = ({ data }: MessageEvent<Terrain | null>) => {
    if (!data) {
      fail('Coastal elevation data unavailable. Reload to try again.');
      return;
    }
    const { center, heights, positions, indices, colors, normals, sky } = data;
    if (!requested || distance(center, requested) > 0) return;
    const mesh = new Mesh('Mediterranean coast', scene);
    const reflections: Mesh[] = [];
    setScatter = undefined;
    if (indices.length) {
      const vd = new VertexData();
      vd.positions = positions;
      vd.indices = indices;
      vd.colors = colors;
      vd.normals = normals;
      vd.applyToMesh(mesh);
      mesh.setVerticesData('ridge', sky, false, 4);
      materials.setTile(center, data.contact);
      mesh.material = materials.land;
      setScatter = scatter(mesh, data, materials);
      setScatter(quality);
      mesh.receiveShadows = true;
      if (data.sites.length) {
        const { blocks, lamps } = outskirts(scene, data);
        for (const child of [blocks, lamps]) {
          child.unfreezeWorldMatrix();
          child.parent = mesh;
          reflections.push(child);
        }
        blocks.material = plaster;
        lamps.material = amber;
        const dusk = scene.onBeforeRenderObservable.add(() => {
          const level = lighting.lampLevel;
          lamps.setEnabled(level > 0.02);
          amber.emissiveColor.set(level, level * 0.68, level * 0.33);
        });
        mesh.onDisposeObservable.addOnce(() => dusk.remove());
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
      reflectionMeshes: indices.length
        ? [
            mesh,
            ...reflections,
            ...[...towns.values()]
              .filter((root) => distance(root.position, mesh.position) < radius)
              .flatMap((root) => root.getChildMeshes()),
          ]
        : [],
      elevationAt(x, z) {
        return nearElevation(heights, (x - minX) / step, (z - minZ) / step);
      },
    });
    tile?.mesh.dispose();
    tile?.texture.dispose();
    tile = { mesh, texture, center };
  };
  return {
    setQuality(q: QualityPreset) {
      quality = q;
      materials.setQuality(q);
      setScatter?.(q);
    },
    update(p: Vec2, rebase = false) {
      fillLight(plaster, lighting);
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
            root = createWaterfront(
              scene,
              town,
              (ok) => {
                if (!ok) console.warn('Landmark unavailable', town.id);
              },
              lighting,
              undefined,
              coastalAir,
            ).waterfront;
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
      tile?.mesh.dispose();
      materials.dispose();
      plaster.dispose(false, true);
      amber.dispose();
      tile?.texture.dispose();
    },
  };
}
