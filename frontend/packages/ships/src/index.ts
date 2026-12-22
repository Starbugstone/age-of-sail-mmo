import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { MorphTarget } from '@babylonjs/core/Morph/morphTarget';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import { STOWED_SWEEPS } from '@aos/contracts';
import type { QualityPreset, ShipPose, ShipVisual, ShipVisualSpec, WaveSampler } from '@aos/contracts';
import { createBattery } from './hullOrnaments';
import { createShipDetail } from './shipDetail';
import { clothWeights, trimCloth, vesselPhase } from './cloth';
import { createSmoulder } from './smoulder';
import { smokeStrength } from './hullDamage';
import { CanvasMaterial, timberLight } from './canvasMaterial';
import { STERN_LANTERN_INTENSITY, STERN_LANTERN_RANGE_M, SternLanterns } from './sternLanterns';
import { capstanAngle, crewLod, type CapstanDeck, type DeckStation } from './crew';
import { createSweeps, sweepWatch } from './sweeps';
import { createNetView } from './netView';
import { createCrew } from './crewView';
import { loadWardrobe } from './wardrobe';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';

const catalogue = new Map<string, ShipVisualSpec & { crewStations: readonly DeckStation[]; capstanDeck: CapstanDeck }>(
  [brig, coaster, trader].map((ship) => [ship.id, ship]),
);

export interface LoadShipOptions {
  readonly id: string;
  readonly quality?: QualityPreset;
  /** Stable vessel identity for cosmetic cloth motion when a hull appears more than once. */
  readonly instanceId?: string;
  readonly sweepWater?: WaveSampler;
  readonly traffic?: boolean;
  /** The walkable port loads its own hull with an unattended helm. */
  readonly captainAshore?: boolean;
  /**
   * Compute stern lantern glow inside the ship shaders instead of adding Babylon PointLights to
   * `scene.lights`. Defaults to true for traffic and moored hulls so `scene.lights.length` never
   * exceeds Babylon's default `maxSimultaneousLights = 4`.
   */
  readonly shaderLanterns?: boolean;
  readonly redOchreSails?: boolean;
  /** Linear pigment multipliers for the cloth only. */
  readonly sailDye?: readonly [number, number, number];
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

export async function loadShip(scene: Scene, options: LoadShipOptions): Promise<ShipVisual> {
  const spec = catalogue.get(options.id);
  if (!spec) throw new RangeError(`Unknown ship "${options.id}"`);
  const base = options.assetBaseUrl ?? `${import.meta.env.BASE_URL}assets/`;
  const url = `${base}ships/${spec.id}.glb`;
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
    const shaderLanterns = options.shaderLanterns ?? Boolean(options.traffic || options.captainAshore);
    const stern = shaderLanterns
      ? new SternLanterns(root, spec.anchors.lanternPort, spec.anchors.lanternStarboard)
      : undefined;
    let cloth: CanvasMaterial | undefined;
    if (finish instanceof PBRMaterial) {
      cloth = new CanvasMaterial(finish, spec, options.redOchreSails, options.sailDye, stern);
      // The unused alpha of the metallic/roughness atlas carries the linen transmission mask.
      finish.subSurface.useGltfStyleTextures = true;
      finish.subSurface.isTranslucencyEnabled = true;
      finish.subSurface.translucencyIntensityTexture = finish.metallicTexture;
      finish.subSurface.translucencyIntensity = 0.7;
      finish.subSurface.translucencyColor = new Color3(1, 0.78, 0.52);
      finish.subSurface.maximumThickness = 0.08;
    }
    const detail = createShipDetail(root, !!options.traffic);
    const levels = groupDetails(assets.meshes, detail);
    if (!levels.has(1) || !levels.has(2)) throw new Error(`Missing ship LOD in ${spec.id}`);
    const joints = skeleton.bones.flatMap((bone) => {
      const node = bone.getTransformNode();
      if (!node || bone.getIndex() < 0 || bone.name === 'Belay' || bone.name === 'Bower' || bone.name === 'Capstan')
        return [];
      node.rotationQuaternion ??= Quaternion.Identity();
      const flag = bone.name === 'Flag' || bone.name === 'Ensign';
      if (flag && options.redOchreSails) {
        node.scaling.setAll(0.001); // The raider flies her own full-size colours.
        return [];
      }
      const foreAndAft = bone.name.startsWith('Jib') || bone.name === 'Driver' || bone.name === 'LateenYard';
      return [{ flag, foreAndAft, rotation: node.rotationQuaternion, rest: node.rotationQuaternion.clone() }];
    });
    const litColor = new Color3(1, 0.41, 0.09);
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
      stern,
    });
    const lit = [...assets.meshes, ...crew.meshes];
    const lanterns = shaderLanterns
      ? []
      : Object.entries(spec.anchors)
          .filter(([name]) => name.startsWith('lantern'))
          .map(([name, p]) => {
            const light = new PointLight(name, new Vector3(p.x, p.y, p.z), scene);
            light.parent = root;
            light.diffuse.set(1, 0.53, 0.19);
            light.range = STERN_LANTERN_RANGE_M;
            // The hull owns these two light slots throughout the voyage. Fading to
            // zero avoids compiling a second set of PBR programs at first dusk.
            light.intensity = 0;
            light.includedOnlyMeshes = lit;
            return light;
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
    const battery = createBattery({ root, spec });
    const turn = Quaternion.Identity();
    const up = Vector3.Up();
    return {
      root,
      spec,
      get damageFraction() {
        return cloth?.damage ?? 0;
      },
      setGunPairs: battery.setGunPairs,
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
          rig.boarding && distance < 155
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
        const brace = Math.atan2(-0.76 * Math.sin(wind), 0.87 - 0.5 * Math.cos(wind));
        const sheet = 0.73 * Math.sin(wind);
        for (const joint of joints) {
          const angle = joint.flag ? trim.windRad : joint.foreAndAft ? sheet : brace;
          Quaternion.RotationAxisToRef(up, angle, turn);
          joint.rest.multiplyToRef(turn, joint.rotation);
        }
        const weights = clothWeights(trim, calm, phase);
        if (cloth) {
          cloth.reef = trim.reef;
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
          for (const light of lanterns) light.intensity = STERN_LANTERN_INTENSITY * glow;
          if (stern) stern.glow = glow;
          brightness = glow;
        }
      },
      dispose() {
        battery.dispose();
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
export type { BowerState } from './anchorPose';

export function createFishingNet(ship: ShipVisual, waves: WaveSampler) {
  return createNetView(ship, waves, catalogue.get(ship.spec.id)!.crewStations);
}
export { netPose, type NetReading } from './nets';
export type NetInspection = ReturnType<ReturnType<typeof createFishingNet>['inspect']>;
export { createHullOrnaments, gunMuzzle } from './hullOrnaments';
