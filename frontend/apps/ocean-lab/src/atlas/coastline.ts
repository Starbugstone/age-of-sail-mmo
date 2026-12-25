import { coastalAir, coastalMaterials } from './coastalMaterial';
import { paintFacades, setFacadeQuality, type TownLight } from './facadeMaterial';
import { scatter } from './coastalScatter';
import { townLife } from './townLifeMaterial';
import { waterImageMaterial } from './waterImageMaterial';
import type { CoastForm, CoastTile, TerrainRequest, TownModel } from './terrain.worker';
import { limewash, packedMesh } from '../port/artMesh';
import type { PackedMasonry } from '../port/masonry';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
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
import type { Trouble } from './crisis/crisisRules';
import { createWaterfront, fillLight } from './townScene';

/** Started before the engine, so the elevation downloads beside everything else. */
export function terrainWorker(fail: (message: string) => void) {
  const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
  worker.onerror = () => fail('The coastline could not be loaded.');
  return worker;
}

/** Keep the high-resolution seabed under the ship while the next patch is built off-thread. */
export function createCoastline(
  scene: Scene,
  worker: Worker,
  ocean: OceanSystem & { readonly activeQuality: QualityPreset },
  origin: Vec2,
  fail: (message: string) => void,
  lighting: EnvironmentSystem & { readonly lampLevel: number; readonly whiteLight: Vector3 },
  quality: QualityPreset,
  /** The town in trouble, whose quay is drawn anew when its stage turns. The same object while nothing changed. */
  trouble: () => Trouble | undefined = () => undefined,
) {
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
    get lightDirection() {
      return lighting.lightDirection;
    },
    get directDaylight() {
      return lighting.directDaylight;
    },
    get timeSec() {
      return tide.timeSec;
    },
  };
  const dress = (paint: StandardMaterial) => paintFacades(scene, paint, lamplight, quality);
  const life = townLife(scene, lighting, tide);
  const water = waterImageMaterial(scene, lighting, tide);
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
  let troubled: Trouble | undefined;
  /** Whether a town in trouble that this tile shows, or showed, looks different now. */
  function turned() {
    const next = trouble();
    if (next === troubled) return false;
    const seen = [troubled, next].map((t) => {
      const port = t && ports.find((p) => p.town.id === t.port);
      return port && requested && distance(port, requested) < radius * Math.SQRT2 ? t.port + t.stage : '';
    });
    troubled = next;
    return seen[0] !== seen[1];
  }
  /** Stand the buildings of a tile on its land. Returns the ones the water mirrors. */
  function* settle(land: Mesh, { town, life: finds, farTowns: distant, images, center }: CoastTile) {
    const mirrored: Mesh[] = [];
    const lit: Mesh[] = [];
    const add = (name: string, data: PackedMasonry, windows = false) => {
      const mesh = packedMesh(scene, name, data);
      mesh.parent = land;
      mesh.material = windows ? amber : plaster;
      if (windows) lit.push(mesh);
      return mesh;
    };
    const batches: { mesh: Mesh; quads: CoastTile['town']['blocks'][number]['data']['quads'] }[] = [];
    for (const { near, data } of town.blocks) {
      const mesh = add(near ? 'Town quarter' : 'Distant quarter', data);
      if (near) mirrored.push(mesh);
      batches.push({ mesh, quads: data.quads });
      yield;
    }
    if (finds.positions.length) batches.push({ mesh: add('Ruins, huts and herds', finds), quads: finds.quads });
    if (town.windows.positions.length) mirrored.push(add('Lit windows', town.windows, true));
    const figures = town.life.positions.length ? life.figures(town.life, land) : undefined;
    yield;
    const glows = town.glows.anchors.length ? life.glows(town.glows, land) : undefined;
    yield;
    const laid = images.feet.length ? water.lay(images, land, center) : undefined;
    yield;
    const density = (q: QualityPreset) => {
      figures?.setQuality(q);
      glows?.setQuality(q);
      for (const { mesh, quads } of batches) {
        const count = quads[q === 'low' ? 0 : q === 'medium' ? 1 : 2]!;
        mesh.subMeshes[0]!.indexCount = count * 6;
      }
    };
    const far = new Map(
      distant.map(({ id, walls }) => {
        const port = ports.find((p) => p.town.id === id)!;
        const mesh = add('Distant waterfront', walls);
        mesh.rotation.y = port.headingRad;
        mesh.position.set(port.x - center.x, 1.65, port.z - center.z);
        return [id, mesh];
      }),
    );
    yield;
    const dusk = scene.onBeforeRenderObservable.add(() => {
      const level = lighting.lampLevel;
      laid?.follow(ocean.activeQuality);
      for (const mesh of lit) mesh.visibility = level > 0.02 ? 1 : 0;
      amber.emissiveColor.set(level, level * 0.68, level * 0.33);
      if (figures) fillLight(figures.paint, lighting);
    });
    land.onDisposeObservable.addOnce(() => dusk.remove());
    return { mirrored, density, far, lamps: town.lamps };
  }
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
  worker.onmessage = ({ data }: MessageEvent<CoastTile | CoastForm | TownModel | null>) => {
    if (data && 'art' in data) {
      openTown(data);
      return;
    }
    if (data && 'form' in data) {
      materials.setForm(data.center, data.form);
      return;
    }
    if (!data) {
      fail('Coastal elevation data unavailable. Reload to try again.');
      return;
    }
    if (!requested || distance(data.center, requested) > 0) return;
    abandon();
    raising = raise(data);
    // Nothing is on screen before the first tile, so there is no motion to keep smooth.
    if (!tile) while (!raising.next().done);
  };
  let raising: Generator<void, void> | undefined;
  let unfinished: Mesh | undefined;
  function abandon() {
    raising = undefined;
    unfinished?.dispose();
    unfinished = undefined;
  }
  /** Builds a tile a step at a time, hidden, and swaps it for the old one at the end. */
  function* raise(data: CoastTile): Generator<void, void> {
    const { center, heights, positions, indices, colors, normals, sky } = data;
    const mesh = new Mesh('Mediterranean coast', scene);
    unfinished = mesh;
    mesh.setEnabled(false);
    const place = () => mesh.position.set(center.x - origin.x, 0, center.z - origin.z);
    place();
    let reflections: Mesh[] = [];
    let cover: ReturnType<typeof scatter> | undefined;
    let built: { density: (q: QualityPreset) => void; far: Map<string, Mesh>; lamps: Float32Array } | undefined;
    if (indices.length) {
      const vd = new VertexData();
      vd.positions = positions;
      vd.indices = indices;
      vd.colors = colors;
      vd.normals = normals;
      vd.applyToMesh(mesh);
      mesh.setVerticesData('ridge', sky, false, 4);
      mesh.material = materials.land;
      mesh.receiveShadows = true;
      yield;
      cover = scatter(mesh, data, materials);
      yield;
      const settled = yield* settle(mesh, data);
      built = settled;
      reflections = settled.mirrored;
      yield;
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
    unfinished = undefined;
    if (indices.length) materials.setTile(center, data.contact);
    setScatter = cover;
    setDensity = built?.density;
    farTowns = built?.far ?? new Map<string, Mesh>();
    lamps = built && { place: mesh.position, list: built.lamps };
    setScatter?.(quality);
    setDensity?.(quality);
    for (const id of farTowns.keys()) showFar(id);
    // The world may have been rebased since the first step.
    place();
    mesh.setEnabled(true);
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
  }
  return {
    setQuality(q: QualityPreset) {
      quality = q;
      materials.setQuality(q);
      setFacadeQuality(scene, q);
      setScatter?.(q);
      setDensity?.(q);
    },
    /** What shines on the water after dark. */
    lamps: () => lamps,
    /** `timeSec` moves the trees and the people, boats and flags of the ports. It stands still under reduced motion. */
    update(p: Vec2, rebase = false, utcMs = Date.now(), timeSec = 0) {
      materials.setTime(utcMs, timeSec);
      tide.timeSec = timeSec % 3600;
      tide.captain.x = p.x - origin.x;
      tide.captain.z = p.z - origin.z;
      fillLight(plaster, lighting);
      if (raising?.next().done) raising = undefined;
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
      if (turned() || rebase || !requested || distance(p, requested) > 490) {
        const snap = (n: number) => Math.round(n / 512) * 512;
        requested = { x: snap(p.x), z: snap(p.z) };
        ask({
          center: requested,
          base: new URL('assets/world/relief/', document.baseURI).href,
          ...(troubled && { trouble: { port: troubled.port, stage: troubled.stage } }),
        });
      }
      if (tile && rebase) tile.mesh.position.set(tile.center.x - origin.x, 0, tile.center.z - origin.z);
      return !!tile && distance(p, tile.center) < radius;
    },
    settled: materials.relieved,
    isHillside: (mesh: AbstractMesh) => mesh === tile?.mesh,
    dispose() {
      worker.terminate();
      abandon();
      tile?.mesh.dispose();
      materials.dispose();
      plaster.dispose(false, true);
      life.dispose();
      water.dispose();
      amber.dispose();
      tile?.texture.dispose();
    },
  };
}
