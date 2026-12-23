import { coastalAir, coastalMaterials } from './coastalMaterial';
import { paintFacades, type TownLight } from './facadeMaterial';
import { scatter } from './coastalScatter';
import { townLife } from './townLifeMaterial';
import type { CoastTile, TerrainRequest, TownModel } from './terrain.worker';
import { limewash, packedMesh } from '../port/artMesh';
import type { PackedMasonry } from '../port/masonry';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { EnvironmentSystem, OceanSystem, QualityPreset, Vec2 } from '@aos/contracts';
import { nearElevation, radius, side, step } from './coastalMesh';
import { distance, ports } from './geography';
import { townPlan } from './town';
import { createWaterfront, fillLight } from './townScene';

/** Keep the high-resolution seabed under the ship while the next patch is built off-thread. */
export function createCoastline(
  scene: Scene,
  ocean: OceanSystem,
  origin: Vec2,
  fail: (message: string) => void,
  lighting: EnvironmentSystem & { readonly lampLevel: number },
  quality: QualityPreset,
) {
  const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
  const materials = coastalMaterials(scene, origin, lighting);
  const plaster = new StandardMaterial('Outer district limewash', scene);
  plaster.specularColor = Color3.Black();
  plaster.backFaceCulling = false;
  plaster.twoSidedLighting = true;
  plaster.diffuseTexture = limewash(scene);
  // Towns fade into the distance with the hills they stand on.
  const tide = { timeSec: 0, captain: { x: 0, z: 0 } };
  const lamplight: TownLight = {
    get lampLevel() {
      return lighting.lampLevel;
    },
    get environment() {
      return lighting.environment;
    },
    get timeSec() {
      return tide.timeSec;
    },
  };
  const dress = (paint: StandardMaterial) => paintFacades(scene, paint, lamplight, quality);
  const life = townLife(scene, lighting, tide);
  dress(plaster);
  coastalAir(plaster);
  const amber = new StandardMaterial('Distant lamplight', scene);
  amber.disableLighting = true;
  let setScatter: ReturnType<typeof scatter> | undefined;
  /** Draws the share of each batch that belongs to the preset. */
  let setDensity: ((q: QualityPreset) => void) | undefined;
  const towns = new Map<string, ReturnType<typeof createWaterfront>['waterfront']>();
  /** Low, distant doubles of the waterfronts. Each steps aside for the real one. */
  let farTowns = new Map<string, Mesh>();
  /** Waterfronts asked of the worker and not yet back. */
  const drawing = new Set<string>();
  const ask = (request: TerrainRequest) => worker.postMessage(request);
  const showFar = (id: string) => farTowns.get(id)?.setEnabled(!towns.has(id));
  /** The lamps along the water: tile offsets, height and strength, four numbers each. */
  let lamps: { place: Vector3; list: Float32Array } | undefined;
  let tile: { mesh: Mesh; texture: RawTexture; center: Vec2 } | undefined;
  let requested: Vec2 | undefined, lastCheck: Vec2 | undefined;
  /** Stand the buildings of a tile on its land. Returns the ones the water mirrors. */
  function settle(land: Mesh, { town, farTowns: distant, center }: CoastTile) {
    const mirrored: Mesh[] = [];
    const lit: Mesh[] = [];
    const add = (name: string, data: PackedMasonry, windows = false) => {
      const mesh = packedMesh(scene, name, data);
      mesh.parent = land;
      mesh.material = windows ? amber : plaster;
      if (windows) lit.push(mesh);
      return mesh;
    };
    const batches = town.blocks.map(({ near, data }) => {
      const mesh = add(near ? 'Town quarter' : 'Distant quarter', data);
      if (near) mirrored.push(mesh);
      return { mesh, quads: data.quads };
    });
    if (town.windows.positions.length) mirrored.push(add('Lit windows', town.windows, true));
    const figures = town.life.positions.length ? life.figures(town.life, land) : undefined;
    const glows = town.glows.anchors.length ? life.glows(town.glows, land) : undefined;
    setDensity = (q) => {
      figures?.setQuality(q);
      glows?.setQuality(q);
      for (const { mesh, quads } of batches) {
        const count = quads[q === 'low' ? 0 : q === 'medium' ? 1 : 2]!;
        mesh.subMeshes[0]!.indexCount = count * 6;
      }
    };
    setDensity(quality);
    farTowns = new Map(
      distant.map(({ id, walls }) => {
        const port = ports.find((p) => p.town.id === id)!;
        const mesh = add('Distant waterfront', walls);
        mesh.rotation.y = port.headingRad;
        mesh.position.set(port.x - center.x, 1.65, port.z - center.z);
        return [id, mesh];
      }),
    );
    for (const id of farTowns.keys()) showFar(id);
    lamps = { place: land.position, list: town.lamps };
    const dusk = scene.onBeforeRenderObservable.add(() => {
      const level = lighting.lampLevel;
      for (const mesh of lit) mesh.visibility = level > 0.02 ? 1 : 0;
      amber.emissiveColor.set(level, level * 0.68, level * 0.33);
      if (figures) fillLight(figures.paint, lighting);
    });
    land.onDisposeObservable.addOnce(() => dusk.remove());
    return mirrored;
  }
  worker.onerror = () => fail('The coastline could not be loaded.');
  function seat(root: TransformNode, port: (typeof ports)[number]) {
    root.rotation.y = port.headingRad;
    root.position.set(port.x - origin.x, 1.65, port.z - origin.z);
  }
  function openTown({ id, art }: TownModel) {
    const port = ports.find((p) => p.town.id === id)!;
    if (!drawing.delete(id) || towns.has(id)) return;
    const loaded = (ok: boolean) => {
      if (!ok) console.warn('Landmark unavailable', id);
    };
    const root = createWaterfront(scene, port.town, loaded, lighting, undefined, coastalAir, art, dress).waterfront;
    towns.set(id, root);
    seat(root, port);
    showFar(id);
  }
  worker.onmessage = ({ data }: MessageEvent<CoastTile | TownModel | null>) => {
    if (data && 'art' in data) {
      openTown(data);
      return;
    }
    if (!data) {
      fail('Coastal elevation data unavailable. Reload to try again.');
      return;
    }
    const { center, heights, positions, indices, colors, normals, sky } = data;
    if (!requested || distance(center, requested) > 0) return;
    const mesh = new Mesh('Mediterranean coast', scene);
    const reflections: Mesh[] = [];
    setScatter = setDensity = undefined;
    farTowns = new Map();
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
      reflections.push(...settle(mesh, data));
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
      swellPhases: data.swell,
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
      setDensity?.(q);
    },
    /** What shines on the water after dark. */
    lamps: () => lamps,
    /** `timeSec` moves the people, boats and flags of the ports. It stands still under reduced motion. */
    update(p: Vec2, rebase = false, timeSec = 0) {
      tide.timeSec = timeSec % 3600;
      tide.captain.x = p.x - origin.x;
      tide.captain.z = p.z - origin.z;
      fillLight(plaster, lighting);
      if (rebase || !lastCheck || distance(lastCheck, p) > 80) {
        lastCheck = { ...p };
        for (const port of ports) {
          const { town } = port;
          const root = towns.get(town.id);
          const range = distance(port, p);
          if (range > 2600) {
            if (root) {
              root.dispose(false, true);
              towns.delete(town.id);
              showFar(town.id);
            }
            drawing.delete(town.id);
            continue;
          }
          if (root) seat(root, port);
          else if (range < 2300 && !drawing.has(town.id)) {
            drawing.add(town.id);
            ask({ townId: town.id, plan: townPlan(town) });
          }
        }
      }
      if (rebase || !requested || distance(p, requested) > 490) {
        const snap = (n: number) => Math.round(n / 512) * 512;
        requested = { x: snap(p.x), z: snap(p.z) };
        ask({ center: requested, base: new URL('assets/world/relief/', document.baseURI).href });
      }
      if (tile && rebase) tile.mesh.position.set(tile.center.x - origin.x, 0, tile.center.z - origin.z);
      return !!tile && distance(p, tile.center) < radius;
    },
    dispose() {
      worker.terminate();
      tile?.mesh.dispose();
      materials.dispose();
      plaster.dispose(false, true);
      life.dispose();
      amber.dispose();
      tile?.texture.dispose();
    },
  };
}
