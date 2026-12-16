import type { Scene } from '@babylonjs/core/scene';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
export function placeLandmark(
  scene: Scene,
  waterfront: TransformNode,
  paint: StandardMaterial,
  name: string | undefined,
  seat: { x: number; y: number; z: number; scale: number },
  loaded: (ok: boolean) => void,
  shadows?: ShadowGenerator,
) {
  if (name) {
    void LoadAssetContainerAsync(import.meta.env.BASE_URL + 'assets/world/landmarks/' + name + '.glb', scene)
      .then((kit) => {
        if (scene.isDisposed || waterfront.isDisposed()) {
          kit.dispose();
          return;
        }
        const monument = kit.meshes.find((m) => m.name === name);
        if (!monument) throw new Error('Missing landmark ' + name);
        const mat = new StandardMaterial(name, scene);
        mat.specularColor = Color3.Black();
        mat.diffuseTexture = paint.diffuseTexture;
        // One colour object: the monument takes the town's fill light as it changes.
        mat.emissiveColor = paint.emissiveColor;
        mat.backFaceCulling = false;
        mat.twoSidedLighting = true;
        kit.addAllToScene();
        monument.material = mat;
        monument.hasVertexAlpha = false;
        monument.receiveShadows = true;
        const root = kit.meshes[0]!;
        root.parent = waterfront;
        root.position.set(seat.x, seat.y, seat.z);
        root.scaling.scaleInPlace(seat.scale);
        shadows?.addShadowCaster(monument, false);
        loaded(true);
      })
      .catch(() => {
        if (!scene.isDisposed && !waterfront.isDisposed()) loaded(false);
      });
  } else loaded(true);
}
