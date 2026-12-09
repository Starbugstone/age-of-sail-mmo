import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext, QualityPreset } from '@aos/contracts';
import type { HarbourLayout } from './harbourLayout';

export async function createHarbours(scene: Scene, layouts: readonly HarbourLayout[], base: string) {
  if (!layouts.length) return { materials: [], update() {}, dispose() {} };
  const container = await LoadAssetContainerAsync(base + 'harbour-kit.glb', scene);
  const kit = new Map(container.meshes.filter((m): m is Mesh => m instanceof Mesh).map((m) => [m.name, m]));
  const paint = new StandardMaterial('Harbour limewash, pantiles and timber', scene);
  paint.diffuseTexture = new Texture(base + 'harbour-paint.png', scene, false, false);
  paint.specularColor = Color3.Black();
  const lamp = new StandardMaterial('Harbour lantern glass', scene);
  lamp.disableLighting = true;
  lamp.emissiveColor = new Color3(1, 0.7, 0.27);
  const ports = layouts.map(({ port, parts, light }) => {
    const levels = [0, 1, 2].map((lod) => {
      const pieces: Mesh[] = [];
      for (const p of parts) {
        if (lod > p.maxLod) continue;
        const source = kit.get(p.kind + '-' + lod) ?? kit.get(p.kind + '-0');
        if (!source) throw new Error('Missing harbour kit mesh ' + p.kind);
        const instance = source.clone(p.kind, null, true);
        instance.parent = null;
        instance.rotationQuaternion = null;
        instance.position.set(p.x, p.y, p.z);
        instance.rotation.set(0, p.angle, 0);
        instance.scaling.set(p.width, 1, p.length);
        instance.material = paint;
        pieces.push(instance);
      }
      const merged = Mesh.MergeMeshes(pieces, true, true);
      if (!merged) throw new Error('Empty harbour ' + port.id);
      merged.name = 'harbour-' + port.id + '-lod' + lod;
      merged.isPickable = false;
      merged.freezeWorldMatrix();
      merged.setEnabled(false);
      return merged;
    });
    const glass = CreateSphere('harbour-' + port.id + '-light', { diameter: 0.97, segments: 4 }, scene);
    glass.position.set(light.x, light.y, light.z);
    glass.material = lamp;
    glass.isPickable = false;
    glass.freezeWorldMatrix();
    glass.setEnabled(false);
    return { levels, glass, port };
  });
  container.dispose();
  const detail = { low: 0.57, medium: 0.8, high: 1 };
  return {
    materials: [paint],
    update(ctx: FrameContext, quality: QualityPreset, dark: boolean) {
      for (const { levels, glass, port } of ports) {
        const eye = ctx.camera.position;
        const dist = Math.hypot(eye.x - port.quay.x, eye.y, eye.z - port.quay.z);
        const scale = detail[quality];
        const level = dist < 300 * scale ? 0 : dist < 760 * scale ? 1 : dist < 2450 * scale ? 2 : -1;
        levels.forEach((mesh, i) => mesh.setEnabled(i === level));
        glass.setEnabled(dark && level >= 0 && level < 2);
      }
    },
    dispose() {
      for (const { levels, glass } of ports) {
        for (const m of levels) m.dispose();
        glass.dispose();
      }
      paint.dispose(false, true);
      lamp.dispose();
    },
  };
}
