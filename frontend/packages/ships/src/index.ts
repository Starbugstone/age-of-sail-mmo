import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { MorphTarget } from '@babylonjs/core/Morph/morphTarget';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_mesh_quantization';
import { STOWED_SWEEPS } from '@aos/contracts';
import type { QualityPreset, ShipDress, ShipPose, ShipVisual, ShipVisualSpec, WaveSampler } from '@aos/contracts';
import { createBattery } from './hullOrnaments';
import { createShipDetail } from './shipDetail';
import { clothWeights, MastWhip, trimCloth, upperReef, vesselPhase } from './cloth';
import { createSmoulder } from './smoulder';
import { loftScale, smokeStrength } from './hullDamage';
import { CanvasMaterial, timberLight } from './canvasMaterial';
import { dressed, type Livery } from './livery';
import { CarvedHull } from './carvedHull';
import { RigShade, type RigJoint, type RigPlan } from './rigShade';
import { CabinGlass, createLampHalo, GLASS } from './lampHalo';
import { FLAME, ShipLamps } from './shipLamps';
import { capstanAngle, crewLod, type CapstanDeck, type DeckStation } from './crew';
import { createSweeps, sweepWatch } from './sweeps';
import { createNetView } from './netView';
import { createCrew } from './crewView';
import { loadWardrobe } from './wardrobe';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';
import felucca from './specs/felucca.json';
import xebec from './specs/xebec.json';

interface ShipPlan extends ShipVisualSpec {
  readonly crewStations: readonly DeckStation[];
  readonly capstanDeck: CapstanDeck;
  readonly shade: RigPlan;
}
const catalogue = new Map<string, ShipPlan>([brig, coaster, trader].map((ship) => [ship.id, ship]));

/** Other rigs on the same hulls: a two-masted felucca on the coaster, a xebec on the trader. */
const rigs = { felucca, xebec } satisfies Record<string, ShipPlan>;
export type RigName = keyof typeof rigs;

export interface LoadShipOptions {
  readonly id: string;
  readonly quality?: QualityPreset;
  /** Stable vessel identity for cosmetic cloth motion when a hull appears more than once. */
  readonly instanceId?: string;
  readonly sweepWater?: WaveSampler;
  readonly traffic?: boolean;
  /** The walkable port loads its own hull with an unattended helm. */
  readonly captainAshore?: boolean;
  /** A different rig on the hull named by `id`. Size, buoyancy and handling stay with the hull. */
  readonly rig?: RigName | undefined;
  readonly livery?: Livery | undefined;
  /** Vite base path followed by assets/. */
  readonly assetBaseUrl?: string;
  /** Resolve the hull and each external glTF resource after applying the asset base. */
  readonly resolveAssetUrl?: (url: string) => string;
}

/** Logical heading is clockwise, pitch is bow-up and roll is starboard-down. */
export function poseToTransform(root: TransformNode, pose: ShipPose): void {
  root.position.set(pose.pos.x, pose.heaveM, pose.pos.z);
  root.rotationQuaternion ??= new Quaternion();
  Quaternion.RotationYawPitchRollToRef(
    pose.headingRad + (pose.waveYawRad ?? 0),
    -pose.pitchRad,
    -pose.rollRad,
    root.rotationQuaternion,
  );
}

const clothNames = [
  'Gather',
  'Pressure',
  'Backwind',
  'LuffSin',
  'LuffCos',
  'FlagDroop',
  'FlagWave',
  'FlagReturn',
] as const;

interface DetailLevel {
  band: ReturnType<typeof createShipDetail>['levels'][number];
  cloth: Record<string, MorphTarget>;
}

// Each sheet is rigidly attached to one yard or stay. Reuse the authored
// furled shape for upper canvas, without collapsing the lower courses.
function rigReef(mesh: AbstractMesh, gather: MorphTarget) {
  const bones = mesh.skeleton?.bones.filter((b) => b.name.endsWith('Topgallant') || b.name === 'Jib1');
  const joints = mesh.getVerticesData('matricesIndices');
  const furled = gather.getPositions();
  if (!bones?.length || !joints || !furled) return;
  const indices = new Set(bones.map((b) => b.getIndex()));
  const reef = new Float32Array(joints.length);
  for (let i = 0; i < joints.length; i += 4) {
    if (!indices.has(joints[i]!)) continue;
    const j = (i / 4) * 3;
    reef[i] = furled[j]!;
    reef[i + 1] = furled[j + 1]!;
    reef[i + 2] = furled[j + 2]!;
    reef[i + 3] = 1;
  }
  mesh.setVerticesData('reefPosition', reef, false, 4);
}

function groupDetails(meshes: AbstractMesh[], detail: ReturnType<typeof createShipDetail>): Map<number, DetailLevel> {
  const levels = new Map<number, DetailLevel>();
  for (const mesh of meshes) {
    const name = /^LOD([0-2])_(Hull|Rig|Glass)$/.exec(mesh.name);
    if (!name) continue;
    const index = Number(name[1]);
    const level: DetailLevel = levels.get(index) ?? { band: detail.levels[index]!, cloth: {} };
    detail.add(mesh, index);
    mesh.isPickable = false;
    // The alpha of the shipwright's colours says how freely a rope swings. Nothing here is see-through.
    mesh.hasVertexAlpha = false;
    const manager = mesh.morphTargetManager;
    if (manager) {
      manager.numMaxInfluencers = manager.numTargets;
      for (let i = 0; i < manager.numTargets; i++) {
        const target = manager.getTarget(i);
        level.cloth[target.name] = target;
        if (target.name === 'Gather') rigReef(mesh, target);
      }
    }
    levels.set(index, level);
  }
  for (const [index, level] of levels) {
    if (!meshes.some((mesh) => mesh.name === `LOD${index}_Hull`)) throw new Error(`Missing hull in LOD${index}`);
    for (const name of clothNames) {
      if (!level.cloth[name]) throw new Error(`Missing sail shape ${name} in LOD${index}`);
    }
  }
  return levels;
}

/** The rigid hull and the skinned rig share a material but link separate programs. */
export function waitForShipDraw(ship: ShipVisual): Promise<void> {
  const scene = ship.root.getScene();
  const parts = ship.root.getChildMeshes(false, (mesh) => /^LOD[0-2]_(Hull|Rig)$/.test(mesh.name));
  const finish = parts[0]?.material;
  if (!finish || parts.some((part) => part.material !== finish)) throw new Error('Missing shared ship material');
  return new Promise<void>((resolve, reject) => {
    const drawn = new Map<AbstractMesh, number>();
    const observer = finish.onBindObservable.add((mesh) => {
      // High also draws a reflection. Require every active level in the camera pass itself.
      if (scene.getEngine().currentRenderPassId !== scene.activeCamera?.renderPassId) return;
      const frame = scene.getFrameId();
      drawn.set(mesh, frame);
      if (parts.some((part) => part.isEnabled() && drawn.get(part) !== frame)) return;
      finish.onBindObservable.remove(observer);
      finish.onError = null;
      resolve();
    });
    finish.onError = (_effect, errors) => {
      finish.onBindObservable.remove(observer);
      finish.onError = null;
      reject(new Error(errors));
    };
  });
}

/** Babylon works out and uploads linked bones on every frame. Do so only when a joint has moved. */
export function restSkeleton(skeleton: Skeleton) {
  const nodes = skeleton.bones.flatMap((bone) => bone.getTransformNode() ?? []);
  const held = new Float64Array(10 * nodes.length).fill(NaN);
  const prepare = skeleton.prepare.bind(skeleton);
  skeleton.prepare = (force) => {
    let moved = !!force,
      at = 0;
    const hold = (value: number) => {
      if (held[at] !== value) {
        held[at] = value;
        moved = true;
      }
      at++;
    };
    const holdAll = ({ x, y, z }: Vector3 | Quaternion) => {
      hold(x);
      hold(y);
      hold(z);
    };
    for (const { position, rotationQuaternion, rotation, scaling } of nodes) {
      holdAll(position);
      holdAll(rotationQuaternion ?? rotation);
      hold(rotationQuaternion?.w ?? 0);
      holdAll(scaling);
    }
    if (moved) prepare(force);
  };
}

export async function loadShip(scene: Scene, options: LoadShipOptions): Promise<ShipVisual> {
  const spec = options.rig ? rigs[options.rig] : catalogue.get(options.id);
  if (spec?.id !== options.id) throw new RangeError(`Unknown ship "${options.id}"`);
  const base = options.assetBaseUrl ?? `${import.meta.env.BASE_URL}assets/`;
  const url = `${base}ships/${options.rig ?? spec.id}.glb`;
  const resolve = options.resolveAssetUrl;
  const wardrobeUrl = `${base}ships/crew.glb`,
    clothUrl = `${base}ships/crew-cloth.png`;
  const dressing = loadWardrobe(resolve ? resolve(wardrobeUrl) : wardrobeUrl);
  // The hull reports its own failure first. Do not leave this one unhandled meanwhile.
  dressing.catch(() => undefined);
  const assets = await LoadAssetContainerAsync(resolve ? resolve(url) : url, scene, {
    pluginOptions: resolve ? { gltf: { preprocessUrlAsync: async (path: string) => resolve(path) } } : undefined,
  });
  const root = new TransformNode(`ship-${spec.id}`, scene);
  try {
    const wardrobe = await dressing;
    const imported = assets.meshes[0];
    const glass = assets.materials.find((mat) => mat.name === 'LanternGlass');
    const skeleton = assets.skeletons[0];
    if (!imported || !(glass instanceof PBRMaterial) || !skeleton) throw new Error(`Incomplete rig for ${spec.id}`);
    // The automatic glTF → Babylon conversion mirrors X. The lab's attachment coordinates
    // use the literal glTF axes, including which stern lantern is on the starboard side.
    if (!scene.useRightHandedSystem) imported.scaling.x *= -1;
    const finish = assets.materials.find((mat) => mat.name === 'Shipwright');
    const lamps = new ShipLamps(root, spec.anchors);
    const detail = createShipDetail(root, !!options.traffic);
    const levels = groupDetails(assets.meshes, detail);
    if (!levels.has(1) || !levels.has(2)) throw new Error(`Missing ship LOD in ${spec.id}`);
    restSkeleton(skeleton);
    const joints = skeleton.bones.flatMap((bone) => {
      const node = bone.getTransformNode();
      if (!node || bone.getIndex() < 0 || bone.name === 'Belay' || bone.name === 'Bower' || bone.name === 'Capstan')
        return [];
      node.rotationQuaternion ??= Quaternion.Identity();
      const flag = bone.name === 'Flag' || bone.name === 'Ensign';
      if (flag && options.livery?.bareStaff) {
        node.scaling.setAll(0.001);
        return [];
      }
      const trim = flag
        ? 'windRad'
        : /^(Jib|Driver|Lateen)/.test(bone.name)
          ? 'sheet'
          : bone.name.startsWith('Fore')
            ? 'foreBrace'
            : 'mainBrace';
      const joint: RigJoint = { name: bone.name, node, angle: 0 };
      return [{ joint, trim, rotation: node.rotationQuaternion, rest: node.rotationQuaternion.clone() } as const];
    });
    const shade = new RigShade(
      root,
      spec.shade,
      joints.map(({ joint }) => joint),
    );
    let cloth: CanvasMaterial | undefined;
    if (finish instanceof PBRMaterial) {
      cloth = new CanvasMaterial(finish, spec, root, lamps, shade, options.livery);
      // The unused alpha of the metallic/roughness atlas carries the linen transmission mask.
      finish.subSurface.useGltfStyleTextures = true;
      finish.subSurface.isTranslucencyEnabled = true;
      finish.subSurface.translucencyIntensityTexture = finish.metallicTexture;
      finish.subSurface.translucencyIntensity = 0.7;
      finish.subSurface.translucencyColor = new Color3(1, 0.78, 0.52);
      finish.subSurface.maximumThickness = 0.08;
    }
    new CabinGlass(glass);
    const litColor = new Color3(...GLASS);
    glass.emissiveColor.set(0, 0, 0);
    const watch = sweepWatch(spec.crewStations);
    const crew = createCrew({
      root,
      spec,
      wardrobe,
      clothUrl: resolve ? resolve(clothUrl) : clothUrl,
      vesselId: options.instanceId ?? spec.id,
      watch,
      captainAshore: options.captainAshore ?? false,
      lamps,
    });
    assets.addAllToScene();
    imported.parent = root;

    const bar = skeleton.bones.find((b) => b.name === 'Capstan')?.getTransformNode();
    if (!bar?.rotationQuaternion) throw new Error('Missing capstan spindle');
    const barRest = bar.rotationQuaternion.clone();
    // A harbour full of remote ships needs no sweep meshes. Allocate them
    // only for a captain whose oars are actually in view during a duel.
    let sweeps =
      options.sweepWater && !options.traffic ? createSweeps(root, spec.beamM, watch, options.sweepWater) : undefined;
    let quality = options.quality ?? 'medium';
    detail.update(0, quality, levels.has(0));
    const phase = vesselPhase(options.instanceId ?? spec.id);
    let currentPose: ShipPose | undefined;
    let smoulder: ReturnType<typeof createSmoulder> | undefined;
    let trim: ReturnType<typeof trimCloth> | undefined;
    let brightness = 0;
    const whip = new MastWhip();
    const battery = createBattery({ root, spec });
    const halo = createLampHalo(root, lamps);
    // The far hull is a few hundred pixels at most: she keeps her carving to herself.
    const hullMeshes = assets.meshes.filter((mesh) => /^LOD[0-2]_Hull$/.test(mesh.name));
    const hulls = hullMeshes
      .filter((mesh) => !mesh.name.startsWith('LOD2'))
      .map((mesh) => new CarvedHull(mesh, loftScale(spec)));
    let carved = '';
    let carving: Iterator<void> | undefined;
    function* recarve(parts: NonNullable<ShipDress['carving']>['parts'] = []): Generator<void> {
      const cuts = [];
      for (const cut of parts) {
        cuts.push(cut());
        yield;
      }
      for (const hull of hulls) yield* hull.join(cuts);
    }
    const turn = Quaternion.Identity();
    const up = Vector3.Up();
    return {
      root,
      spec,
      helmEye: crew.helmEye,
      get damageFraction() {
        return cloth?.damage ?? 0;
      },
      setGunPairs: battery.setGunPairs,
      drawnHull: () => hullMeshes.find((mesh) => mesh.isEnabled()),
      setDress(dress: ShipDress) {
        if (cloth) cloth.livery = dressed(options.livery, dress);
        lamps.tint = dress.lantern ?? FLAME;
        halo.tint(dress.lantern);
        litColor.set(...(dress.lantern ?? GLASS));
        litColor.scaleToRef(brightness, glass.emissiveColor);
        const wanted = dress.carving?.name ?? '';
        if (wanted === carved) return;
        carved = wanted;
        carving = recarve(dress.carving?.parts);
      },
      inspectCrew: () => crew.inspect(),
      get pose() {
        return currentPose;
      },
      applyPose(pose) {
        currentPose = pose;
        poseToTransform(root, pose);
      },
      resetMotion() {
        trim = undefined;
        cloth?.timber.reset();
      },
      setQuality(preset) {
        quality = preset;
      },
      updateRig(ctx, rig) {
        if (carving?.next().done) carving = undefined;
        const damage = rig.damageFraction ?? 0;
        const prior = rig.priorDamageFraction ?? 0;
        if (cloth) cloth.damage = Math.max(damage, prior);
        const distance = Vector3.Distance(ctx.camera.globalPosition, root.position);
        const calm = !!(ctx.reducedMotion || rig.reducedMotion);
        const angle = capstanAngle(rig.weighRemainingSec, calm);
        Quaternion.RotationAxisToRef(up, angle, turn);
        turn.multiplyToRef(barRest, bar.rotationQuaternion!);
        const rowing = rig.rowing ?? STOWED_SWEEPS;
        // The portrait duel camera is up to 240 m behind the captain.
        // Limit this detail band to the two ships involved in the exchange.
        const inSight = rig.duelParticipant
          ? distance < (quality === 'low' ? 390 : 560)
          : !options.traffic && distance < 180;
        if (inSight && rig.duelParticipant && rowing.deployment > 0 && options.sweepWater)
          sweeps ??= createSweeps(root, spec.beamM, watch, options.sweepWater);
        sweeps?.update(rowing, ctx.timeSec, calm, inSight, quality, ctx.lampLevel ?? Number(rig.lightsOn));
        crew.update(
          rig.captainView || (rig.boarding && distance < 155)
            ? quality === 'low'
              ? 'simple'
              : 'full'
            : crewLod(quality, distance, !!options.traffic && !rig.duelParticipant),
          ctx.timeSec,
          rig,
          calm,
          angle,
          currentPose?.rollRad ?? 0,
          currentPose?.pitchRad ?? 0,
          rowing.deployment > 0 ? sweeps?.grips : undefined,
        );
        const far = detail.update(distance, quality, levels.has(0), rig.duelParticipant);

        trim = trimCloth(trim, rig, ctx.timeSec, phase);
        const wind = trim.windRad;
        const smoke = smokeStrength(damage, prior, calm || distance > far);
        if (smoke) smoulder ??= createSmoulder(root, spec);
        smoulder?.update(
          smoke,
          ctx.timeSec + phase,
          wind,
          trim.airSpeed,
          damage <= prior,
          ctx.lampLevel ?? Number(rig.lightsOn),
        );
        for (const { joint, trim: haul, rest, rotation } of joints) {
          joint.angle = trim[haul];
          Quaternion.RotationAxisToRef(up, joint.angle, turn);
          rest.multiplyToRef(turn, rotation);
        }
        const reef = upperReef(trim);
        shade.update(trim.gather, reef, !options.traffic && quality === 'medium' && distance < 320);
        const weights = clothWeights(trim, calm, phase);
        if (cloth) {
          cloth.gather = trim.gather;
          cloth.reef = reef;
          whip.update(trim, currentPose?.rollRad ?? 0, currentPose?.pitchRad ?? 0, calm || distance > 220, phase);
          const heading = currentPose?.headingRad ?? 0;
          const sin = Math.sin(heading),
            cos = Math.cos(heading);
          cloth.whip[0] = whip.starboard * cos + whip.ahead * sin;
          cloth.whip[1] = whip.ahead * cos - whip.starboard * sin;
          cloth.whip[2] = whip.swing;
          cloth.whip[3] = 2.1 * ctx.timeSec + phase;
          cloth.luffSin = weights.LuffSin;
          cloth.luffCos = weights.LuffCos;
          cloth.timber.update(
            currentPose,
            ctx.timeSec,
            distance,
            calm || !!options.captainAshore,
            quality === 'low' ? undefined : rig.waterHeightsM,
          );
        }
        for (const level of levels.values()) {
          if (!level.band.visible) continue;
          for (const name of clothNames) level.cloth[name]!.influence = weights[name];
        }
        const glow = ctx.lampLevel ?? Number(rig.lightsOn);
        if (brightness !== glow) {
          if (cloth) cloth.timberLight = timberLight(glow);
          litColor.scaleToRef(glow, glass.emissiveColor);
          lamps.glow = glow;
          halo.update(glow);
          brightness = glow;
        }
      },
      dispose() {
        battery.dispose();
        halo.dispose();
        shade.dispose();
        smoulder?.dispose();
        sweeps?.dispose();
        crew.dispose();
        assets.dispose();
        root.dispose();
      },
    };
  } catch (error) {
    assets.dispose();
    root.dispose();
    throw error;
  }
}

export { shipLodCoverage } from './shipDetail';
export { visibleWear } from './hullDamage';
export { haulingOrder, turnHelm } from './crew';
export { strokePeriodSec } from './sweeps';
export { createBower } from './bower';
export { createLampHalo } from './lampHalo';
export type { BowerState } from './anchorPose';

export function createFishingNet(ship: ShipVisual, waves: WaveSampler) {
  return createNetView(ship, waves, catalogue.get(ship.spec.id)!.crewStations);
}
export { netPose, type NetReading } from './nets';
export type NetInspection = ReturnType<ReturnType<typeof createFishingNet>['inspect']>;
export { createHullOrnaments, gunMuzzle } from './hullOrnaments';
export type { Livery, Pigment } from './livery';
