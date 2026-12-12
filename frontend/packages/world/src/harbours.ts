import { HarbourRange } from './harbourRange';
import { fadeIn } from './distance';
import { harbourHearths } from './hearths';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext, QualityPreset } from '@aos/contracts';
import { HarbourPaint } from './harbourPaint';
import { quayCloth, QuayWind } from './quayCloth';
import type { HarbourLayout } from './harbourLayout';

export async function createHarbours(scene: Scene, layouts: readonly HarbourLayout[], base: string) {
  if (!layouts.length) return { reflections: [], materials: [], update() {}, dispose() {} };
  const container = await LoadAssetContainerAsync(base + 'harbour-kit.glb', scene);
  const kit = new Map(container.meshes.filter((m): m is Mesh => m instanceof Mesh).map((m) => [m.name, m]));
  const paint = new StandardMaterial('Harbour limewash, pantiles and timber', scene);
  paint.diffuseTexture = new Texture(base + 'harbour-paint.png', scene, false, false);
  paint.specularColor = Color3.Black();
  const finish = new HarbourPaint(paint);
  const canvas = new StandardMaterial('Striped cargo shades', scene);
  canvas.specularColor = Color3.Black();
  canvas.backFaceCulling = false;
  canvas.twoSidedLighting = true;
  const wind = new QuayWind(canvas);
  const lamp = new StandardMaterial('Harbour lantern glass', scene);
  lamp.disableLighting = true;
  lamp.emissiveColor = new Color3(1, 0.7, 0.27);
  const buildings = new HarbourRange(paint),
    fabric = new HarbourRange(canvas),
    lantern = new HarbourRange(lamp);
  const ports = layouts.map((layout) => {
    const { port, parts, light } = layout;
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
    return {
      levels,
      glass,
      port,
      hearths: harbourHearths(scene, layout, kit),
      cloth: quayCloth(scene, layout, canvas),
    };
  });
  container.dispose();
  const detail = { low: 0.57, medium: 0.8, high: 1 };
  return {
    reflections: ports.flatMap(({ levels, glass, cloth }) => [...levels, glass, cloth]),
    materials: [paint, canvas],
    update(ctx: FrameContext, quality: QualityPreset, dark: boolean) {
      finish.light = ctx.lampLevel ?? Number(dark);
      lamp.emissiveColor.set(finish.light, 0.7 * finish.light, 0.27 * finish.light);
      wind.update(ctx);
      for (const { levels, glass, port, cloth, hearths } of ports) {
        const eye = ctx.camera.position;
        const dist = Math.hypot(eye.x - port.quay.x, eye.y, eye.z - port.quay.z);
        const scale = detail[quality];
        const near = fadeIn(dist, 300 * scale),
          mid = fadeIn(dist, 760 * scale),
          far = fadeIn(dist, 2450 * scale);
        buildings.show(levels[0]!, near, 1);
        buildings.show(levels[1]!, mid, near);
        buildings.show(levels[2]!, far, mid);
        hearths.update(ctx, quality !== 'low', dark, dist);
        fabric.show(cloth, quality === 'low' ? near : mid, 1);
        lantern.show(glass, mid, finish.light > 0 ? 1 : 0);
      }
    },
    dispose() {
      for (const { levels, glass, cloth, hearths } of ports) {
        for (const m of levels) m.dispose();
        glass.dispose();
        cloth.dispose();
        hearths.dispose();
      }
      paint.dispose(false, true);
      lamp.dispose();
      canvas.dispose();
    },
  };
}
