import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { RigShade, type RigJoint } from './rigShade';

let engine: NullEngine, scene: Scene, root: TransformNode, yard: RigJoint, sun: DirectionalLight;
beforeEach(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
  new FreeCamera('eye', Vector3.Zero(), scene);
  sun = new DirectionalLight('sun or moon', new Vector3(0, -1, -1), scene);
  root = new TransformNode('ship', scene);
  const node = new TransformNode('MainCourse', scene);
  node.parent = root;
  node.position.set(0, 14, 0);
  yard = { name: 'MainCourse', node, angle: 0 };
});
afterEach(() => engine.dispose());

const course = {
  canvas: [
    {
      joint: 'MainCourse',
      corners: [
        { x: -5, y: 14, z: 0 },
        { x: 5, y: 14, z: 0 },
        { x: -6, y: 6, z: 0 },
        { x: 6, y: 6, z: 0 },
      ],
    },
  ],
  masts: [],
  shrouds: [],
};

/** Look a point of the ship up as her shaders do: where it falls on the veil, and how far behind the main canvas. */
function lookup(shade: RigShade, x: number, y: number, z: number) {
  const p = Vector3.TransformCoordinates(new Vector3(x, y, z), root.computeWorldMatrix(true)).subtract(root.position);
  const row = (k: number) =>
    shade.data[k]! * p.x + shade.data[k + 1]! * p.y + shade.data[k + 2]! * p.z + shade.data[k + 3]!;
  return { at: [row(0), row(4)] as const, behind: row(12) };
}

/** Where a point of the first sheet, half widths across and lengths down, is drawn on the veil. */
function drawn(across: number, down: number) {
  const corners = scene.customRenderTargets[0]!.renderList![0]!.getVerticesData('position')!;
  const u = (across / 1.2 + 1.3) / 2.6,
    v = (down + 0.4) / 1.8;
  return [0, 1].map((axis) => {
    const at = (k: number) => corners[3 * k + axis]!;
    return 0.5 + 0.5 * ((1 - v) * ((1 - u) * at(0) + u * at(1)) + v * (u * at(2) + (1 - u) * at(3)));
  });
}

it('drops the shade of a sail along the sun, whichever way the ship heads', () => {
  const shade = new RigShade(root, course, [yard]);
  for (const heading of [0, 1.1, -2.6]) {
    root.position.set(300, 1, -80);
    root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), heading);
    // Keep the sun forty-five degrees above the bow.
    sun.direction = Vector3.TransformNormal(new Vector3(0, -1, -1), root.computeWorldMatrix(true));
    shade.update(0, 0, true);
    const deck = lookup(shade, 2.5, 3, -7);
    const sheet = drawn(0.5, 0.5);
    for (const axis of [0, 1]) expect(deck.at[axis]).toBeCloseTo(sheet[axis]!, 4);
    expect(deck.behind).toBeGreaterThan(1);
    expect(lookup(shade, 2.5, 3, 7).behind).toBeLessThan(0);
  }
});

it('follows a braced yard and shrinks to the furled roll', () => {
  const shade = new RigShade(root, course, [yard]);
  yard.angle = Math.PI / 6;
  shade.update(0, 0, true);
  const arm = lookup(shade, 5 * Math.cos(yard.angle), 14, -5 * Math.sin(yard.angle));
  const sheet = drawn(1, 0);
  for (const axis of [0, 1]) expect(arm.at[axis]).toBeCloseTo(sheet[axis]!, 4);
  const length = () => Math.hypot(...[0, 1].map((axis) => drawn(0, 1)[axis]! - drawn(0, 0)[axis]!));
  const set = length();
  shade.update(1, 0, true);
  expect(length() / set).toBeCloseTo(0.07, 3);
});

it('draws no veil at night, on Low or for a ship without one', () => {
  const shade = new RigShade(root, course, [yard]);
  shade.update(0, 0, false);
  expect(scene.customRenderTargets).toHaveLength(0);
  shade.update(0, 0, true);
  const [veil] = scene.customRenderTargets;
  expect(veil!.refreshRate).toBe(1);
  sun.direction = Vector3.Up();
  shade.update(0, 0, true);
  expect(veil!.refreshRate).toBe(0);
  shade.dispose();
  expect(scene.customRenderTargets).toHaveLength(0);
});
