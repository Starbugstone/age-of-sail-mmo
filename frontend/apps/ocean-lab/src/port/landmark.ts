import type { Scene } from '@babylonjs/core/scene';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { modelUrl } from '../modelAssets';

/** A glTF file stores vertex colours as linear light. The town's materials paint with
 * display values, as `Masonry` does, so a monument drawn as it is stored comes out far too
 * dark: brick turns maroon and pale stone turns brown. Encode the colours once at load;
 * `size` is 3, or 4 with an alpha that is left as it is. */
export function displayColours(linear: ArrayLike<number>, size: number) {
  const colours = new Float32Array(linear.length);
  for (let i = 0; i < linear.length; i++) {
    const v = Math.min(1, Math.max(0, linear[i]! || 0));
    colours[i] = size === 4 && i % 4 === 3 ? v : v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  }
  return colours;
}

export function placeLandmark(
  scene: Scene,
  waterfront: TransformNode,
  paint: StandardMaterial,
  name: string | undefined,
  seat: { x: number; y: number; z: number; scale: number; yaw?: number },
  loaded: (ok: boolean) => void,
  shadows?: ShadowGenerator,
  /** At sea: stands the monument in the same air as the town. */
  air?: (material: StandardMaterial) => void,
) {
  if (name) {
    void LoadAssetContainerAsync(modelUrl(import.meta.env.BASE_URL + 'assets/world/landmarks/' + name + '.glb'), scene)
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
        air?.(mat);
        const stored = monument.getVerticesData(VertexBuffer.ColorKind);
        if (stored) {
          const size = monument.getVertexBuffer(VertexBuffer.ColorKind)!.getSize();
          monument.setVerticesData(VertexBuffer.ColorKind, displayColours(stored, size), false, size);
        }
        kit.addAllToScene();
        monument.material = mat;
        monument.hasVertexAlpha = false;
        monument.receiveShadows = true;
        const root = kit.meshes[0]!;
        root.parent = waterfront;
        root.position.set(seat.x, seat.y, seat.z);
        if (seat.yaw) root.rotate(Vector3.Up(), seat.yaw);
        root.scaling.scaleInPlace(seat.scale);
        shadows?.addShadowCaster(monument, false);
        loaded(true);
      })
      .catch(() => {
        if (!scene.isDisposed && !waterfront.isDisposed()) loaded(false);
      });
  } else loaded(true);
}
