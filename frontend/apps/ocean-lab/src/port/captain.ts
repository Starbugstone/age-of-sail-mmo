import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import { wardrobe, type CaptainLook } from './appearance';

export async function createCaptain(scene: Scene) {
  const assets = await LoadAssetContainerAsync(import.meta.env.BASE_URL + 'assets/captain.glb', scene);
  if (scene.isDisposed) {
    assets.dispose();
    throw new Error('Port closed');
  }
  const root = new TransformNode('Captain', scene);
  assets.addAllToScene();
  assets.meshes[0]!.parent = root;
  // Keep the captain legible in the shade and give the fitting preview neutral light after sunset.
  const fill = new DirectionalLight('Captain fill', new Vector3(0.55, -0.5, 1).normalize(), scene);
  fill.includedOnlyMeshes = assets.meshes;
  fill.specular.setAll(0);
  const fabrics = new Map<string, StandardMaterial>();
  for (const mesh of assets.meshes) {
    mesh.isPickable = false;
    // The exported weave colours tint opaque fabric. Alpha sorting hides overlapping hair and trim.
    mesh.hasVertexAlpha = false;
    mesh.receiveShadows = true;
    const source = mesh.material;
    if (!(source instanceof PBRMaterial)) continue;
    let mat = fabrics.get(source.name);
    if (!mat) {
      mat = new StandardMaterial('Captain ' + source.name, scene);
      mat.maxSimultaneousLights = 5;
      mat.diffuseColor = source.albedoColor.toGammaSpace();
      mat.specularColor = source.name === 'Gold' ? new Color3(0.38, 0.29, 0.12) : new Color3(0.035, 0.031, 0.028);
      mat.specularPower = 24;
      mat.transparencyMode = 0;
      fabrics.set(source.name, mat);
    }
    mesh.material = mat;
  }
  const nodes = [...assets.transformNodes, ...assets.meshes];
  const parts = ['Tricorne', 'Beard', 'Queue'].map((name) => nodes.find((n) => n.name === name)!);
  const bones = new Map(assets.skeletons[0]!.bones.map((b) => [b.name, b.getTransformNode()!]));
  for (const node of bones.values()) node.rotationQuaternion = null;
  const hips = bones.get('Hips')!,
    spine = bones.get('Spine')!,
    head = bones.get('Head')!;
  const limbs = ['L', 'R'].map((side, i) => ({
    sign: i ? 1 : -1,
    thigh: bones.get('Thigh' + side)!,
    shin: bones.get('Shin' + side)!,
    foot: bones.get('Foot' + side)!,
    tail: bones.get('Tail' + side)!,
    arm: bones.get('Arm' + side)!,
    elbow: bones.get('Elbow' + side)!,
  }));
  let clock = 0,
    phase = 0,
    blend = 0;
  return {
    root,
    illuminate(editing: boolean, lampLevel: number) {
      fill.intensity = editing ? 0.21 + 0.72 * lampLevel : 0.23 * lampLevel;
      fill.direction.z = editing ? 0.82 : 0.48;
      fill.direction.y = editing ? -0.33 : -0.69;
    },
    dress(look: CaptainLook) {
      fabrics.get('Coat')!.diffuseColor = Color3.FromHexString(wardrobe.coat[look.coat]);
      fabrics.get('Sash')!.diffuseColor = Color3.FromHexString(wardrobe.sash[look.sash]);
      fabrics.get('Skin')!.diffuseColor = Color3.FromHexString(wardrobe.skin[look.skin]);
      fabrics.get('Hair')!.diffuseColor = Color3.FromHexString(wardrobe.hair[look.hair]);
      parts[0]!.setEnabled(look.hat);
      parts[1]!.setEnabled(look.beard);
      parts[2]!.setEnabled(look.queue);
    },
    update(dt: number, speed: number, reducedMotion: boolean) {
      clock += dt;
      const run = Math.min(1, Math.max(0, (speed - 1.6) / 2.6));
      blend += (Math.min(1, speed * 2) - blend) * (1 - Math.exp(-dt * 17));
      phase += (dt * speed * Math.PI) / (0.72 + 0.57 * run);
      const breath = reducedMotion ? 0 : Math.sin(clock * 2.7) * (1 - blend);
      hips.position.y = 0.91 + blend * (0.023 * Math.cos(phase * 2) - 0.026);
      hips.rotation.y = 0.095 * blend * Math.sin(phase);
      spine.rotation.set(0.13 * run + 0.012 * breath, -2 * hips.rotation.y, 0.025 * blend * Math.cos(phase));
      head.rotation.set(-0.6 * spine.rotation.x, hips.rotation.y + 0.04 * breath, 0);
      for (const limb of limbs) {
        const swing = blend * limb.sign * Math.sin(phase);
        const lift = blend * Math.max(0, limb.sign * Math.cos(phase));
        limb.thigh.rotation.x = -(0.41 + 0.36 * run) * swing - 0.36 * lift;
        limb.shin.rotation.x = (0.78 + 0.48 * run) * lift + 0.045 * blend;
        limb.foot.rotation.x = -0.82 * (limb.thigh.rotation.x + limb.shin.rotation.x) + 0.22 * lift;
        limb.tail.rotation.x = 0.45 * limb.thigh.rotation.x + 0.08 * blend;
        limb.arm.rotation.x = (0.35 + 0.3 * run) * swing + 0.085 + 0.12 * run;
        limb.elbow.rotation.x = -0.21 - 0.7 * run - 0.17 * blend;
      }
    },
  };
}
