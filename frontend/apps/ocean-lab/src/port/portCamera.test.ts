import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import { Scene } from '@babylonjs/core/scene';
import { angleDelta } from '@aos/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { berth, merchants, stops } from './paths';
import { PortCamera } from './portCamera';
import { Walk } from './walk';

let engine: NullEngine;
afterEach(() => engine.dispose());

function setup(width: number, height: number) {
  engine = new NullEngine({
    renderWidth: width,
    renderHeight: height,
    textureSize: 512,
    deterministicLockstep: false,
    lockstepMaxSteps: 4,
  });
  const rig = new PortCamera(new Scene(engine), { clientWidth: width, clientHeight: height });
  const viewport = new Viewport(0, 0, width, height);
  function projectWorld(x: number, y: number, z: number) {
    const view = rig.camera.getViewMatrix().multiply(rig.camera.getProjectionMatrix());
    return Vector3.Project(new Vector3(x, y, z), Matrix.IdentityReadOnly, view, viewport);
  }
  const project = (x: number, y: number, z = 0) => projectWorld(x, y, berth.z + z);
  return { rig, project, projectWorld };
}

it.each([
  [390, 844],
  [1440, 810],
])('sees the Campanile from the berth at %i × %i with both feet on the quay', (width, height) => {
  const { rig, projectWorld } = setup(width, height);
  rig.adjust(4);
  rig.orbit(0, -180);
  for (let i = 0; i < 2; i++) {
    rig.follow(berth, null, 1 / 30, true);
    expect(rig.camera.position.y).toBeGreaterThan(0.6);
    const tip = projectWorld(11, 62, 59);
    expect(tip.y).toBeGreaterThan(0);
    expect(tip.y).toBeLessThan(height);
    expect(tip.x).toBeLessThan(width);
    expect(tip.x).toBeGreaterThan(0);
  }
});

it.each([
  [1600, 900, 2.7, 30],
  [1600, 900, 4.5, 10],
  [390, 844, 4.5, 60],
  [390, 844, 2.7, 30],
  [390, 844, 2.4, 10],
])('separates both faces from the pier at %i × %i, zoom %f, %i fps', (width, height, zoom, fps) => {
  const { rig, projectWorld } = setup(width, height);
  const dt = 1 / fps;
  rig.adjust(zoom - rig.zoom);
  const services = stops.filter((stop) => stop.id !== 'board' && stop.id !== 'chapel');
  for (const [i, stop] of services.entries()) {
    const merchant = merchants[i]!;
    const walk = new Walk(berth);
    walk.walkTo(stop, stop);
    rig.yaw = 0;
    for (let frame = 0; walk.route.length && frame < fps * 10; frame++) {
      walk.step(dt, rig.yaw);
      if (walk.route.length) {
        const heading = rig.trackingHeading(walk.p, walk.heading, walk.destination);
        const turn = angleDelta(rig.yaw, heading) * (1 - Math.exp(-dt * 3.6));
        if (heading !== walk.heading) expect(Math.abs(turn)).toBeLessThan(2 * dt);
        rig.yaw += turn;
      }
      rig.follow(walk.p, null, dt, false);
    }
    expect(walk.p).toEqual({ x: stop.x, z: stop.z });
    expect(rig.zoom).toBe(zoom);
    // Project the captain's brim and both edges of the attendant's face.
    const edge = (x: number, z: number, offset: number) =>
      projectWorld(x + offset * Math.cos(rig.yaw), 1.63, z - offset * Math.sin(rig.yaw)).x;
    const brim = edge(stop.x, stop.z, 0.21);
    expect(edge(merchant.x, merchant.z, -0.12), stop.id).toBeGreaterThan(brim);
    expect(edge(merchant.x, merchant.z, 0.12), stop.id).toBeLessThan(width);
  }
});

it('keeps the route heading away from a counter and for ordinary walks, the chapel and boarding', () => {
  const { rig } = setup(1600, 900);
  for (const stop of stops) {
    expect(rig.trackingHeading(berth, 1, stop)).toBe(1);
    expect(rig.trackingHeading(stop, 1)).toBe(1);
    if (stop.id === 'board' || stop.id === 'chapel') expect(rig.trackingHeading(stop, 1, stop)).toBe(1);
  }
});

it.each([
  [1600, 960, 324, 0],
  [880, 550, 324, 0],
  [390, 844, 0, 335],
  [320, 568, 0, 258],
  // Android safe area, including a rotated phone with side and top insets.
  [379, 689, 0, 358],
  [320, 512, 0, 266],
  [588, 252, 329, 0],
  [745, 323, 380, 0],
])('fits the turning captain clear of the wardrobe at %i × %i', (width, height, right, bottom) => {
  const { rig, project } = setup(width, height);
  const w = width - right;
  const h = height - bottom;
  const full = { right, bottom, portrait: false };
  rig.follow(berth, full, 0, false);
  const boots = project(0, 0);
  expect(Math.abs(project(0, 0.94).x - w / 2)).toBeLessThan(w * 0.075);
  for (const z of [-0.2, 0, 0.2]) {
    expect(project(0, 0, z).y).toBeLessThan(h);
    expect(project(0, 1.88, z).y).toBeGreaterThan(0);
  }

  rig.follow(berth, { ...full, portrait: true }, 0, true);
  const eyes = project(0, 1.668, -0.1);
  expect(eyes.x).toBeCloseTo(w / 2, 1);
  expect(eyes.y / h).toBeGreaterThan(0.35);
  expect(eyes.y / h).toBeLessThan(0.5);
  expect(project(0, 1.555, -0.1).y - eyes.y).toBeGreaterThan(h * 0.12);
  for (let angle = 0; angle < 2 * Math.PI; angle += Math.PI / 12) {
    for (const [radius, y] of [
      [0.21, 1.88],
      [0.29, 1.4],
    ] as const) {
      const point = project(radius * Math.cos(angle), y, radius * Math.sin(angle));
      expect(point.x).toBeGreaterThan(0);
      expect(point.x).toBeLessThan(w);
      expect(point.y).toBeGreaterThan(0);
      expect(point.y).toBeLessThan(h);
    }
  }
  rig.follow(berth, full, 0, true);
  expect(project(0, 0).equalsWithEpsilon(boots, 0.01)).toBe(true);
});

it('eases the view and restores the walking camera immediately even when closing mid-turn', () => {
  const { rig, project } = setup(880, 550);
  const full = { right: 324, bottom: 0, portrait: false };
  rig.orbit(35, 40);
  rig.adjust(-0.4);
  rig.follow(berth, null, 0, true);
  const walk = rig.camera.position.clone();
  rig.follow(berth, full, 0, false);
  const boots = project(0, 0);
  const portrait = { ...full, portrait: true };
  const fullDistance = rig.camera.position.z;
  rig.follow(berth, portrait, 0.08, false);
  const midway = rig.camera.position.z;
  expect(midway).toBeGreaterThan(fullDistance);
  for (let i = 0; i < 3; i++) rig.follow(berth, portrait, 0.08, false);
  expect(rig.camera.position.z).toBeGreaterThan(midway);
  rig.follow(berth, full, 0.08, false);
  rig.follow(berth, null, 0, false);
  expect(rig.camera.position.equalsWithEpsilon(walk, 1e-5)).toBe(true);
  expect(rig.camera.fov).toBe(0.9);
  rig.follow(berth, full, 0, false);
  expect(project(0, 0).equalsWithEpsilon(boots, 0.01)).toBe(true);
});

describe('the landing', () => {
  const fly = (hurry: boolean) => {
    const { rig } = setup(1440, 810);
    const path: Vector3[] = [];
    rig.follow(berth, null, 1 / 60, false);
    const rest = rig.camera.position.clone();
    rig.land(1);
    for (let i = 0; i < 240; i++) {
      if (hurry && i === 30) rig.hurry();
      rig.follow(berth, null, 1 / 60, false);
      path.push(rig.camera.position.clone());
    }
    const landed = path.findIndex((p) => Vector3.Distance(p, rest) < 0.01);
    return { path, rest, landed };
  };

  it('comes down from the yards to the captain without a jolt', () => {
    const { path, rest, landed } = fly(false);
    expect(path[0]!.y).toBeGreaterThan(8);
    expect(landed).toBeGreaterThan(120);
    expect(landed).toBeLessThan(200);
    expect(Vector3.Distance(path.at(-1)!, rest)).toBeLessThan(0.01);
    const steps = path.slice(1).map((p, i) => Vector3.Distance(p, path[i]!));
    expect(Math.max(...steps)).toBeLessThan(0.3);
    expect(steps[0]).toBeLessThan(0.02);
    // Above the bulwarks all the way, and never over the houses.
    expect(path.every((p) => p.y > 1 && p.z < 1)).toBe(true);
  });

  it('is cut short as soon as the captain moves', () => {
    expect(fly(true).landed).toBeLessThan(75);
  });
});
