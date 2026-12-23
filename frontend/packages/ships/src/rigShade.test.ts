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

/** Evaluate the first pane as the fragment shader does: how far across and down the sheet a ray crosses. */
function crossing(shade: RigShade, x: number, y: number, z: number) {
  const p = Vector3.TransformCoordinates(new Vector3(x, y, z), root.computeWorldMatrix(true)).subtract(root.position);
  const row = (k: number) =>
    shade.data[k]! * p.x + shade.data[k + 1]! * p.y + shade.data[k + 2]! * p.z + shade.data[k + 3]!;
  return { lift: row(0), across: row(4), down: row(8) };
}

it('finds where the sun crosses a sail, whichever way the ship heads', () => {
  const shade = new RigShade(root, course, [yard]);
  for (const heading of [0, 1.1, -2.6]) {
    root.position.set(300, 1, -80);
    root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), heading);
    // Keep the sun forty-five degrees above the bow.
    sun.direction = Vector3.TransformNormal(new Vector3(0, -1, -1), root.computeWorldMatrix(true));
    shade.update(0, 0, 'sheets');
    const at = crossing(shade, 2.5, 3, -7);
    expect(at.lift).toBeGreaterThan(1);
    expect(at.across).toBeCloseTo(0.5, 4);
    expect(at.down).toBeCloseTo(0.5, 4);
    expect(crossing(shade, 2.5, 3, 7).lift).toBeLessThan(0);
  }
});

it('follows a braced yard and shrinks to the furled roll', () => {
  const shade = new RigShade(root, course, [yard]);
  yard.angle = Math.PI / 6;
  shade.update(0, 0, 'sheets');
  expect(crossing(shade, 5 * Math.cos(yard.angle), 14 - 9, -5 * Math.sin(yard.angle) - 9).across).toBeCloseTo(1, 4);
  expect(crossing(shade, 0, 3, -7).down).toBeCloseTo(0.5, 4);
  shade.update(1, 0, 'sheets');
  expect(crossing(shade, 0, 3, -7).down).toBeGreaterThan(5);
  sun.direction = Vector3.Up();
  shade.update(0, 0, 'shrouds');
  expect(shade.sheets + shade.fans).toBe(0);
});
