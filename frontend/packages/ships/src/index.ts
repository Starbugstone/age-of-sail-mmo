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
import { clamp, type QualityPreset, type ShipPose, type ShipVisual, type ShipVisualSpec } from '@aos/contracts';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';

const catalogue = new Map<string, ShipVisualSpec>([brig, coaster, trader].map((ship) => [ship.id, ship]));

export interface LoadShipOptions {
  readonly id: string;
  readonly quality?: QualityPreset;
  /** Vite base path followed by assets/. */
  readonly assetBaseUrl?: string;
}

/** Logical heading is clockwise, pitch is bow-up and roll is starboard-down. */
export function poseToTransform(root: TransformNode, pose: ShipPose): void {
  root.position.set(pose.pos.x, pose.heaveM, pose.pos.z);
  root.rotationQuaternion ??= new Quaternion();
  Quaternion.RotationYawPitchRollToRef(pose.headingRad, -pose.pitchRad, -pose.rollRad, root.rotationQuaternion);
}

interface DetailLevel {
  meshes: AbstractMesh[];
  cloth: Record<string, MorphTarget>;
}

function groupDetails(meshes: AbstractMesh[]): Map<number, DetailLevel> {
  const levels = new Map<number, DetailLevel>();
  for (const mesh of meshes) {
    const name = /^LOD([0-2])_(Hull|Rig|Glass)$/.exec(mesh.name);
    if (!name) continue;
    const index = Number(name[1]);
    const level: DetailLevel = levels.get(index) ?? { meshes: [], cloth: {} };
    level.meshes.push(mesh);
    mesh.isPickable = false;
    mesh.setEnabled(false);
    const manager = mesh.morphTargetManager;
    if (manager) {
      manager.numMaxInfluencers = manager.numTargets;
      for (let i = 0; i < manager.numTargets; i++) {
        const target = manager.getTarget(i);
        level.cloth[target.name] = target;
      }
    }
    levels.set(index, level);
  }
  for (const [index, level] of levels) {
    for (const name of ['Gather', 'Pressure', 'Backwind', 'LuffSin', 'LuffCos', 'FlagWave', 'FlagReturn']) {
      if (!level.cloth[name]) throw new Error(`Missing sail shape ${name} in LOD${index}`);
    }
  }
  return levels;
}

export async function loadShip(scene: Scene, options: LoadShipOptions): Promise<ShipVisual> {
  const spec = catalogue.get(options.id);
  if (!spec) throw new RangeError(`Unknown ship "${options.id}"`);
  const base = options.assetBaseUrl ?? `${import.meta.env.BASE_URL}assets/`;
  const assets = await LoadAssetContainerAsync(`${base}ships/${spec.id}.glb`, scene);
  const root = new TransformNode(`ship-${spec.id}`, scene);
  try {
    const imported = assets.meshes[0];
    const glass = assets.materials.find((mat) => mat.name === 'LanternGlass');
    const skeleton = assets.skeletons[0];
    if (!imported || !(glass instanceof PBRMaterial) || !skeleton) throw new Error(`Incomplete rig for ${spec.id}`);
    imported.parent = root;
    // The automatic glTF → Babylon conversion mirrors X. The lab's attachment coordinates
    // use the literal glTF axes, including which stern lantern is on the starboard side.
    if (!scene.useRightHandedSystem) imported.scaling.x *= -1;
    const finish = assets.materials.find((mat) => mat.name === 'Shipwright');
    if (finish instanceof PBRMaterial) {
      // The unused alpha of the metallic/roughness atlas carries the linen transmission mask.
      finish.subSurface.useGltfStyleTextures = true;
      finish.subSurface.isTranslucencyEnabled = true;
      finish.subSurface.translucencyIntensityTexture = finish.metallicTexture;
      finish.subSurface.translucencyIntensity = 0.53;
      finish.subSurface.translucencyColor = new Color3(1, 0.78, 0.52);
      finish.subSurface.maximumThickness = 0.08;
    }
    const levels = groupDetails(assets.meshes);
    const joints = skeleton.bones.flatMap((bone) => {
      const node = bone.getTransformNode();
      if (!node || bone.getIndex() < 0 || bone.name === 'Belay') return [];
      node.rotationQuaternion ??= Quaternion.Identity();
      const flag = bone.name === 'Flag' || bone.name === 'Ensign';
      const foreAndAft = bone.name.startsWith('Jib') || bone.name === 'Driver' || bone.name === 'LateenYard';
      return [{ flag, foreAndAft, rotation: node.rotationQuaternion, rest: node.rotationQuaternion.clone() }];
    });
    const litColor = new Color3(1, 0.41, 0.09);
    glass.emissiveColor.set(0, 0, 0);
    const lanterns = Object.entries(spec.anchors)
      .filter(([name]) => name.startsWith('lantern'))
      .map(([name, p]) => {
        const light = new PointLight(name, new Vector3(p.x, p.y, p.z), scene);
        light.parent = root;
        light.diffuse.set(1, 0.53, 0.19);
        light.range = 9;
        light.intensity = 9;
        light.includedOnlyMeshes = assets.meshes;
        light.setEnabled(false);
        return light;
      });
    assets.addAllToScene();

    let quality = options.quality ?? 'medium';
    let active = levels.get(quality !== 'low' && levels.has(0) ? 0 : 1);
    active?.meshes.forEach((mesh) => mesh.setEnabled(true));
    let lit = false;
    const turn = Quaternion.Identity();
    const up = Vector3.Up();
    return {
      root,
      spec,
      applyPose: (pose) => poseToTransform(root, pose),
      setQuality(preset) {
        quality = preset;
      },
      updateRig(ctx, rig) {
        const distance = Vector3.Distance(ctx.camera.globalPosition, root.position);
        const near = quality === 'high' ? 95 : quality === 'medium' ? 68 : 0;
        const far = quality === 'high' ? 240 : quality === 'medium' ? 175 : 100;
        const detail = levels.get(distance < near && levels.has(0) ? 0 : distance < far ? 1 : 2);
        if (!detail) throw new Error(`Missing ship LOD in ${spec.id}`);
        if (detail !== active) {
          active?.meshes.forEach((mesh) => mesh.setEnabled(false));
          detail.meshes.forEach((mesh) => mesh.setEnabled(true));
          active = detail;
        }

        const wind = rig.apparentWindRelRad;
        const brace = Math.atan2(-0.76 * Math.sin(wind), 0.87 - 0.5 * Math.cos(wind));
        const sheet = 0.73 * Math.sin(wind);
        for (const joint of joints) {
          const angle = joint.flag ? wind : joint.foreAndAft ? sheet : brace;
          Quaternion.RotationAxisToRef(up, angle, turn);
          joint.rest.multiplyToRef(turn, joint.rotation);
        }
        const gather = rig.sails === 'furled' ? 1 : rig.sails === 'reefed' ? 0.5 : 0;
        const fill = clamp(rig.sailFill, 0, 1);
        const breeze = clamp(rig.apparentWindSpeedMs / 7, 0, 1);
        const flutter = rig.reducedMotion ? 0 : breeze;
        const phase = ctx.timeSec * (2.9 + 1.4 * breeze);
        const flap = flutter * (1 - fill) * (1 - gather);
        const cloth = detail.cloth;
        cloth.Gather!.influence = gather;
        cloth.Pressure!.influence = fill * (1 - gather);
        cloth.Backwind!.influence = fill * (1 - gather) * clamp(4 * Math.sin(wind), 0, 1);
        cloth.LuffSin!.influence = flap * Math.sin(phase);
        cloth.LuffCos!.influence = flap * Math.cos(phase);
        cloth.FlagWave!.influence = flutter * Math.sin(phase * 1.37);
        cloth.FlagReturn!.influence = flutter * Math.cos(phase * 1.37);
        if (lit !== rig.lightsOn) {
          lit = rig.lightsOn;
          glass.emissiveColor.copyFrom(lit ? litColor : Color3.BlackReadOnly);
          lanterns.forEach((light) => light.setEnabled(lit));
        }
      },
      dispose() {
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
