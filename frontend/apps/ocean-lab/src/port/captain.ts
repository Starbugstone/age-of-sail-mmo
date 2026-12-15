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
import { captainStride } from './captainStride';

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
  const tresses = part('Tresses');
  for (const mesh of tresses) mesh.setEnabled(false);
  // The cut changes only at a fitting. Swap the bind-pose buffers once, so a crowd
  // of visiting captains pays for skinning and blinks only while walking about.
  let female = false;
  const fittings = assets.meshes.flatMap((mesh) => {
    const manager = mesh.morphTargetManager;
    const alternate = manager?.getTargetByName('Female');
    if (!manager || !alternate) return [];
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind)!;
    const fittedPositions = alternate.getPositions()!;
    const fittedNormals = alternate.getNormals()!;
    mesh.morphTargetManager = null;
    manager.dispose();
    return [
      () => {
        mesh.setVerticesData(VertexBuffer.PositionKind, female ? fittedPositions : positions);
        mesh.setVerticesData(VertexBuffer.NormalKind, female ? fittedNormals : normals);
      },
    ];
  });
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
  const pose = captainStride(bones);
  let clock = 0;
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
      if (female !== look.female) {
        female = look.female;
        for (const fit of fittings) fit();
        for (const mesh of tresses) mesh.setEnabled(female);
      }
      fabrics.get('Coat')!.diffuseColor = Color3.FromHexString(look.coat);
      fabrics.get('Sash')!.diffuseColor = Color3.FromHexString(look.sash);
      fabrics.get('Skin')!.diffuseColor = Color3.FromHexString(look.skin);
      fabrics.get('Hair')!.diffuseColor = Color3.FromHexString(look.hair);
      for (const mesh of hats) mesh.setEnabled(look.hat);
      for (const mesh of beards) mesh.setEnabled(look.beard);
      for (const mesh of queues) mesh.setEnabled(look.queue);
    },
    update(dt: number, speed: number, reducedMotion: boolean, turning = 0) {
      clock += dt;
      const closure = reducedMotion ? 0 : blinkAt(clock);
      for (const lid of lids) lid.influence = closure;
      pose(dt, speed, clock, reducedMotion, turning);
    },
  };
}
