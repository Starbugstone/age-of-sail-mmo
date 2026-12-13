import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import { modelUrl } from '../modelAssets';
import { resolveLook, type CaptainLook } from './appearance';
import { blinkAt } from './blink';
import { figureUVs, swatch } from './finish';

// Pivot offsets in metres, matching the captain rig in assets/blender/captain/build.py.
const thigh = Math.hypot(0.415, 0.017);
const shin = Math.hypot(0.398, 0.017);
const thighRest = Math.atan2(0.017, 0.415);
const shinRest = Math.atan2(0.017, 0.398);

export async function createCaptain(scene: Scene) {
  const assets = await LoadAssetContainerAsync(modelUrl(import.meta.env.BASE_URL + 'assets/captain.glb'), scene);
  if (scene.isDisposed) {
    assets.dispose();
    throw new Error('Port closed');
  }
  const root = new TransformNode('Captain', scene);
  assets.addAllToScene();
  assets.meshes[0]!.parent = root;
  const sun = scene.getLightByName('sun or moon');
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
    const finish = ['Breeches', 'Coat', 'Linen', 'Sash'].includes(source.name) ? 'twill' : 'grain';
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    const textured = source.name !== 'Gold' && source.name !== 'Eye';
    if (positions && textured) mesh.setVerticesData(VertexBuffer.UVKind, figureUVs(positions, finish));
    let mat = fabrics.get(source.name);
    if (!mat) {
      mat = new StandardMaterial('Captain ' + source.name, scene);
      mat.maxSimultaneousLights = 5;
      mat.diffuseColor = source.albedoColor.toGammaSpace();
      if (textured) mat.diffuseTexture = swatch(scene, finish);
      mat.specularColor = source.name === 'Gold' ? new Color3(0.38, 0.29, 0.12) : new Color3(0.017, 0.016, 0.014);
      mat.specularPower = 24;
      // The skirt vents and folded facings expose both sides of the cloth.
      if (source.name === 'Coat' || source.name === 'Hide' || source.name === 'Sash') {
        mat.backFaceCulling = false;
        mat.twoSidedLighting = true;
      }
      mat.transparencyMode = 0;
      fabrics.set(source.name, mat);
    }
    mesh.material = mat;
  }
  // A skinned node can have a namesake transform beside it. Address the actual
  // meshes, including children created when a part uses more than one material.
  const part = (name: string) => assets.meshes.filter((mesh) => mesh.name === name || mesh.parent?.name === name);
  const hats = part('Tricorne');
  const beards = part('Beard');
  const queues = part('Queue');
  // The skin and lash line share one pose. Keep the shader layout stable at rest.
  const lids = assets.meshes.flatMap((mesh) => {
    const manager = mesh.morphTargetManager;
    const blink = manager?.getTargetByName('Blink');
    if (!manager || !blink) return [];
    manager.optimizeInfluencers = false;
    manager.numMaxInfluencers = 1;
    return [blink];
  });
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
      // The fitting has a steady portrait light over the harbour skylight. Keep the
      // changing sun on the town behind it and restore it on the captain on exit.
      for (const mesh of assets.meshes) {
        mesh.receiveShadows = !editing;
        if (!sun) continue;
        const index = sun.excludedMeshes.indexOf(mesh);
        if (editing && index < 0) sun.excludedMeshes.push(mesh);
        if (!editing && index >= 0) sun.excludedMeshes.splice(index, 1);
      }
      fill.intensity = editing ? 0.81 + 0.19 * lampLevel : 0.23 * lampLevel;
      fill.direction.set(0.55, editing ? -0.3 : -0.69, editing ? 0.93 : 0.48).normalize();
      // On the quay the pale paving bounces a little warm light under the hat.
      for (const mat of fabrics.values()) {
        if (editing) mat.ambientColor.setAll(0.77);
        else mat.ambientColor.set(0.62, 0.54, 0.43);
      }
    },
    dress(selection: CaptainLook) {
      const look = resolveLook(selection);
      fabrics.get('Coat')!.diffuseColor = Color3.FromHexString(look.coat);
      fabrics.get('Sash')!.diffuseColor = Color3.FromHexString(look.sash);
      fabrics.get('Skin')!.diffuseColor = Color3.FromHexString(look.skin);
      fabrics.get('Hair')!.diffuseColor = Color3.FromHexString(look.hair);
      for (const mesh of hats) mesh.setEnabled(look.hat);
      for (const mesh of beards) mesh.setEnabled(look.beard);
      for (const mesh of queues) mesh.setEnabled(look.queue);
    },
    update(dt: number, speed: number, reducedMotion: boolean) {
      clock += dt;
      const closure = reducedMotion ? 0 : blinkAt(clock);
      for (const lid of lids) lid.influence = closure;
      const run = Math.min(1, Math.max(0, (speed - 2.35) / 2.45));
      blend += (Math.min(1, speed * 2) - blend) * (1 - Math.exp(-dt * 17));
      const step = 0.76 + 0.47 * run;
      phase += (dt * speed * Math.PI) / step;
      const idle = 1 - blend;
      const breath = reducedMotion ? 0 : Math.sin(clock * 2.2) * idle;
      const turn = reducedMotion ? 0 : Math.sin(clock * 0.89) * idle;
      const stride = Math.sin(phase);
      const passing = Math.cos(phase);
      // Match the root's travel during stance. Round the ends of the stroke into
      // a parabola in flight so the running leg can reverse within its reach.
      const stroke = (2 * Math.asin(stride)) / Math.PI;
      const flight = 0.5 * run * (2 - run);
      const excess = Math.max(0, Math.abs(stroke) - (1 - flight));
      const sweep = flight ? stroke - (Math.sign(stroke) * excess ** 2) / (2 * flight) : stroke;
      const release = Math.sin((flight * Math.PI) / 2);
      // Counter the pelvis twist at the thighs and account for the 92 mm hip offset.
      const twist = 0.085 * blend * stride;
      const advance = 0.5 * step * blend * sweep - 0.092 * Math.sin(twist);
      const drop = blend * (0.009 + 0.027 * run + (0.07 - 0.006 * run) * stride ** 2);
      hips.position.y = 0.91 - drop;
      hips.rotation.y = -twist + 0.045 * idle;
      spine.rotation.set(0.14 * run + 0.01 * breath, -1.85 * hips.rotation.y, 0.022 * blend * passing - 0.014 * idle);
      head.rotation.set(-0.74 * spine.rotation.x, 0.85 * hips.rotation.y + 0.062 * turn, -0.52 * spine.rotation.z);
      for (const limb of limbs) {
        const { sign } = limb;
        const swing = blend * sign * stride;
        const lift = (blend * Math.max(0, sign * passing + release)) / (1 + release);
        const travel = sign * blend * stroke;
        const roll = (1 - run) * travel ** 4 + run * travel ** 2;
        const pitch = (travel < 0 ? 0.29 : -0.11) * roll + blend * Math.max(0, sign * passing) * (0.22 + 0.34 * run);
        // Approximate the boot's support at the heel edges, ball and upturned toe.
        // Move the 94 mm high ankle with the roll so the sole stays planted.
        const tilt = Math.sin(pitch);
        const support = Math.max(-0.075 * tilt, 0.02 * tilt, 0.13 * tilt - 0.003, 0.18 * tilt - 0.009);
        const forward = sign * (0.047 * idle + advance) + 0.094 * tilt;
        const down = 0.813 - drop - support - lift * (0.062 + 0.13 * run);
        // Two-link leg in the sagittal plane, including the slight knee bend in bind pose.
        const reach = Math.hypot(down, forward);
        const knee = Math.acos(Math.min(1, (reach ** 2 - thigh ** 2 - shin ** 2) / (2 * thigh * shin)));
        const bend = Math.atan2(shin * Math.sin(knee), thigh + shin * Math.cos(knee));
        limb.thigh.rotation.set(thighRest - Math.atan2(forward, down) - bend, twist, 0);
        limb.shin.rotation.x = knee - thighRest - shinRest;
        limb.foot.rotation.x = pitch - limb.thigh.rotation.x - limb.shin.rotation.x;
        limb.tail.rotation.x = Math.max(0, limb.thigh.rotation.x) * 0.94 + blend * (0.055 + 0.08 * run);
        limb.arm.rotation.x = (0.35 + 0.29 * run) * swing + 0.05 + 0.15 * run + sign * 0.06 * idle;
        limb.elbow.rotation.x = -0.12 - 0.69 * run - 0.16 * blend - 0.07 * sign * idle + 0.08 * swing;
      }
    },
  };
}
