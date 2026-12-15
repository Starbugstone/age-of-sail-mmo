import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import { expect, it } from 'vitest';
import { rangeOpacity } from '../multiplayer/nameplates';
import { ports } from './geography';
import { PORT_NAMES, portLabelBox, projectPort } from './portNameplates';

const sete = ports.find((port) => port.town.name === 'Sète')!;
const origin = { x: sete.x + 35 * Math.sin(sete.headingRad), z: sete.z + 35 * Math.cos(sete.headingRad) - 350 };
const projection = Matrix.PerspectiveFovLH(Math.PI / 2, 1, 1, 3000);
const viewport = new Viewport(0, 0, 400, 400);

it('projects the waterfront in CSS pixels through a floating-origin change and resize', () => {
  const screen = new Vector3();
  expect(projectPort(sete, origin, projection, viewport, screen)).toBe(true);
  expect(screen.x).toBeCloseTo(200);
  expect(screen.y).toBeLessThan(200);
  const original = screen.clone();
  const next = { x: origin.x + 8192, z: origin.z - 512 };
  const transform = Matrix.Translation(8192, 0, -512).multiply(projection);
  expect(projectPort(sete, next, transform, viewport, screen)).toBe(true);
  expect(screen.x).toBeCloseTo(original.x);
  expect(screen.y).toBeCloseTo(original.y);
  expect(projectPort(sete, origin, projection, new Viewport(0, 0, 800, 800), screen)).toBe(true);
  expect(screen.x).toBeCloseTo(2 * original.x);
  expect(screen.y).toBeCloseTo(2 * original.y);
});

it('culls towns behind the camera, past the far plane and off screen', () => {
  const screen = new Vector3();
  const turned = Matrix.RotationY(Math.PI).multiply(projection);
  expect(projectPort(sete, origin, turned, viewport, screen)).toBe(false);
  expect(projectPort(sete, { ...origin, z: origin.z - 5000 }, projection, viewport, screen)).toBe(false);
  expect(projectPort(sete, { ...origin, x: origin.x + 700 }, projection, viewport, screen)).toBe(false);
});

it('fits long names on phones, clears other labels and drops names with no space', () => {
  const edge = new Vector3(374, 130, 0.9);
  const size = { width: 220, height: 24 };
  const clear = portLabelBox(edge, size, viewport, [])!;
  expect(clear.right).toBe(394);
  expect(clear.bottom).toBeLessThan(edge.y);
  const lifted = portLabelBox(edge, size, viewport, [clear])!;
  expect(lifted.bottom).toBeLessThan(clear.top);
  expect(portLabelBox(edge, size, viewport, [{ ...clear, top: 0 }])).toBeNull();
  expect(portLabelBox(new Vector3(100, 25, 0.9), size, viewport, [])).toBeNull();
});

it('clears the Campanile and moves beside the tower if the top of the view is crowded', () => {
  const anchor = new Vector3(750, 202, 0.9);
  const size = { width: 88, height: 28 };
  const desktop = { width: 1280, height: 760 };
  const tower = { left: 720, top: 145, right: 740, bottom: 265 };
  const above = portLabelBox(anchor, size, desktop, [], tower)!;
  expect(above.bottom + 5).toBeLessThan(tower.top);
  const blocked = { left: 620, top: 0, right: 830, bottom: 145 };
  const beside = portLabelBox(anchor, size, desktop, [blocked], tower)!;
  expect(beside.left).toBeGreaterThan(tower.right);
  expect(beside.top).toBeGreaterThan(blocked.bottom);
});

it('fades before the waterfront unloads and switches cleanly for reduced motion', () => {
  expect(rangeOpacity(1500, PORT_NAMES, false)).toBe(1);
  expect(rangeOpacity(1850, PORT_NAMES, false)).toBe(0.5);
  expect(rangeOpacity(2200, PORT_NAMES, false)).toBe(0);
  expect(rangeOpacity(1849, PORT_NAMES, true)).toBe(1);
  expect(rangeOpacity(1850, PORT_NAMES, true)).toBe(0);
});
