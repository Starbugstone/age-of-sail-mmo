import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

export function createShipLight(root: TransformNode, key: DirectionalLight, water: ShaderMaterial) {
  const scene = root.getScene();
  const meshes = root.getChildMeshes().filter((mesh) => mesh.getTotalVertices() > 0);
  const mirror = new MirrorTexture('ship and shore reflection', { width: 512, height: 288 }, scene, false);
  mirror.mirrorPlane = new Plane(0, -1, 0, 0);
  mirror.clearColor = new Color4(0, 0, 0, 0);
  mirror.renderList = meshes.slice();
  mirror.renderParticles = false;
  // Babylon draws an explicit list whole. The mirrored view is set by now, so this frame's camera decides.
  let coast: readonly AbstractMesh[] = [];
  const drawn: AbstractMesh[] = [];
  mirror.getCustomRenderList = () => {
    drawn.length = 0;
    drawn.push(...meshes);
    for (const mesh of coast) {
      if (mesh.isDisposed()) continue;
      mesh.computeWorldMatrix();
      if (mesh.isInFrustum(scene.frustumPlanes)) drawn.push(mesh);
    }
    return drawn;
  };
  scene.customRenderTargets.push(mirror);

  key.shadowFrustumSize = 68;
  key.shadowMinZ = 1;
  key.shadowMaxZ = 144;
  const shadows = new ShadowGenerator(1024, key);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.00055;
  shadows.normalBias = 0.045;
  shadows.setDarkness(0.23);
  for (const mesh of meshes) {
    mesh.receiveShadows = true;
    shadows.addShadowCaster(mesh, false);
  }
  // Babylon's PCF pass writes only the depth attachment. Bind its comparison
  // sampler on the single water draw, including after a context restoration.
  const bindDepth = water.onBindObservable.add((mesh) => {
    mesh.subMeshes[0]?.effect?.setDepthStencilTexture('shipDepth', shadows.getShadowMap());
  });
  water.setTexture('shipMirror', mirror);
  water.setDefine('SHIP_LIGHT', true);
  return {
    setCoast(next: readonly AbstractMesh[]) {
      coast = next;
      mirror.renderList = [...meshes, ...coast];
    },
    update() {
      key.direction.scaleToRef(-72, key.position);
      key.position.addInPlace(root.position);
      key.position.y += 10;
      water.setMatrix('shipLightMatrix', shadows.getTransformMatrix());
    },
    dispose() {
      water.setDefine('SHIP_LIGHT', false);
      water.removeTexture('shipMirror');
      water.onBindObservable.remove(bindDepth);
      for (const mesh of meshes) mesh.receiveShadows = false;
      shadows.dispose();
      mirror.dispose();
    },
  };
}
