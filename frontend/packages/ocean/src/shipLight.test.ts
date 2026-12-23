import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import { createShipLight } from './shipLight';

it('mirrors the hull and casts her shadow, but not the shade painted on her planks', () => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    const root = new TransformNode('ship', scene);
    for (const name of ['hull', 'shade']) {
      const mesh = CreateBox(name, {}, scene);
      mesh.parent = root;
      mesh.material = new StandardMaterial(name, scene);
    }
    scene.getMaterialByName('shade')!.zOffset = -3;
    const key = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
    const light = createShipLight(root, key, new ShaderMaterial('water', scene, 'water', {}));
    const names = (target: RenderTargetTexture) => target.renderList!.map((mesh) => mesh.name);
    expect(names(scene.customRenderTargets[0]!)).toEqual(['hull']);
    expect(names(key.getShadowGenerator()!.getShadowMap()!)).toEqual(['hull']);
    light.dispose();
  } finally {
    engine.dispose();
  }
});
