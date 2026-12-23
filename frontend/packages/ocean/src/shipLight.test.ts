import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import { createShipLight } from './shipLight';

it('draws in the mirror only the coast this frame looks at, as soon as the camera turns', () => {
  const scene = new Scene(new NullEngine());
  const camera = new FreeCamera('helm', new Vector3(0, 12, 0), scene);
  camera.maxZ = 5000;
  const ship = new TransformNode('ship', scene);
  CreateBox('hull', { size: 4 }, scene).parent = ship;
  const water = new ShaderMaterial('water', scene, 'none', {});
  const light = createShipLight(ship, new DirectionalLight('sun', new Vector3(0, -1, 0.2), scene), water);
  const quarter = (name: string, x: number, z: number) => {
    const mesh = CreateBox(name, { size: 60 }, scene);
    mesh.position.set(x, 30, z);
    mesh.computeWorldMatrix(true);
    return mesh;
  };
  const coast = [quarter('north', 0, 900), quarter('south', 0, -900), quarter('east', 900, 0)];
  light.setCoast(coast);
  const mirror = scene.customRenderTargets.find((t) => t.name === 'ship and shore reflection') as MirrorTexture;
  const shown = (x: number, z: number) => {
    camera.setTarget(new Vector3(x, 12, z));
    scene.updateTransformMatrix(true);
    mirror.onBeforeRenderObservable.notifyObservers(0);
    const list = mirror.renderList!;
    const names = (mirror.getCustomRenderList?.(0, list, list.length) ?? list).map((mesh) => mesh.name);
    mirror.onAfterRenderObservable.notifyObservers(0);
    return names;
  };
  expect(shown(0, 900)).toEqual(['hull', 'north']);
  expect(shown(0, -900)).toEqual(['hull', 'south']);
  expect(shown(900, 0)).toEqual(['hull', 'east']);
  coast[2]!.dispose();
  expect(shown(900, 0)).toEqual(['hull']);
  light.dispose();
});
