import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

/** The mirror leaves out deck gear and birds, and anything beyond this range. */
const smallestM = 2.5,
  rangeM = 420,
  musterFrames = 30;

export function createShipLight(root: TransformNode, key: DirectionalLight, water: ShaderMaterial) {
  const scene = root.getScene();
  const meshes = root.getChildMeshes().filter((mesh) => mesh.getTotalVertices() > 0);
  const mirror = new MirrorTexture('ship reflection', { width: 768, height: 432 }, scene, true);
  mirror.mirrorPlane = new Plane(0, -1, 0, 0);
  mirror.clearColor = new Color4(0, 0, 0, 0);
  // This ship and the other sails near her. The water finds the land in the frame already drawn (worldCopy.ts).
  // Shade painted on the planks faces the sky, so no mirror below shows it.
  const upright = meshes.filter((mesh) => !mesh.material?.zOffset);
  const own = new Set<AbstractMesh>(upright);
  let land = new Set<AbstractMesh>();
  const reflects = (mesh: AbstractMesh) => {
    if (own.has(mesh)) return true;
    if (land.has(mesh) || land.has(mesh.parent as AbstractMesh) || (mesh as Mesh).hasThinInstances) return false;
    const { material } = mesh;
    if (!material || material instanceof ShaderMaterial || !mesh.isVisible || material.needAlphaBlending())
      return false;
    const { centerWorld, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
    return (
      radiusWorld > smallestM &&
      centerWorld.y + radiusWorld > 1 &&
      Vector3.Distance(centerWorld, scene.activeCamera!.globalPosition) < radiusWorld + rangeM
    );
  };
  // A predicate on the mirror itself would refill its list, and dirty the lights of every mesh, on each frame.
  let list = upright;
  mirror.renderList = list;
  let untilMuster = 0;
  function muster() {
    const next = scene.meshes.filter(reflects);
    if (next.length === list.length && next.every((mesh, i) => mesh === list[i])) return;
    list = next;
    mirror.renderList = list;
  }
  mirror.renderParticles = false;
  scene.customRenderTargets.push(mirror);

  key.shadowFrustumSize = 68;
  key.shadowMinZ = 1;
  key.shadowMaxZ = 144;
  const shadows = new ShadowGenerator(1024, key);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.00055;
  shadows.normalBias = 0.045;
  shadows.setDarkness(0.23);
  for (const mesh of meshes) mesh.receiveShadows = true;
  for (const mesh of upright) shadows.addShadowCaster(mesh, false);
  // Babylon's PCF pass writes only the depth attachment. Bind its comparison
  // sampler on the single water draw, including after a context restoration.
  const bindDepth = water.onBindObservable.add((mesh) => {
    mesh.subMeshes[0]?.effect?.setDepthStencilTexture('shipDepth', shadows.getShadowMap());
  });
  water.setTexture('shipMirror', mirror);
  water.setDefine('SHIP_LIGHT', true);
  return {
    setCoast(coast: readonly AbstractMesh[]) {
      land = new Set(coast);
      untilMuster = 0;
    },
    update() {
      if (--untilMuster < 0) {
        untilMuster = musterFrames;
        muster();
      }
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
