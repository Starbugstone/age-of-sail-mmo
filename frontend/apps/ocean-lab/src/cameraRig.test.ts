import '@babylonjs/core/Culling/ray';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { fleet } from '@aos/trade-lab';
import { CameraRig, OVERVIEW_DISTANCE_M, cameraFollowsHeading, startingSailingZoom } from './cameraRig';

// The rig only registers listeners on the canvas; no DOM is needed.
const canvas = { addEventListener: () => undefined } as unknown as HTMLCanvasElement;
const engines: NullEngine[] = [];

afterEach(() => engines.splice(0).forEach((e) => e.dispose()));

/** Range of the camera target's height while the hull heaves ±1.5 m on a 9 s swell at 30 fps. */
function targetHeaveRange(reducedMotion: boolean): number {
  const engine = new NullEngine();
  engines.push(engine);
  const rig = new CameraRig(new Scene(engine), canvas);
  rig.reducedMotion = reducedMotion;
  const dt = 1 / 30;
  const ys: number[] = [];
  for (let i = 0; i < 30 * 60; i++) {
    const t = i * dt;
    rig.update(dt, 0, 0, 0, 1.5 * Math.sin((2 * Math.PI * t) / 9));
    if (t > 30) ys.push(rig.camera.target.y); // after the smoothing has settled
  }
  return Math.max(...ys) - Math.min(...ys);
}

describe('camera rig heave follow', () => {
  it('lowers the sailing view in heavy seas without chasing crests or changing the zoom range', () => {
    const engine = new NullEngine();
    engines.push(engine);
    const rig = new CameraRig(new Scene(engine), canvas);
    const eye = (zoom: number, height: number) => {
      rig.zoom = zoom;
      rig.significantHeightM = height;
      rig.update(0, 0, 0, 0, 0);
      rig.camera.getViewMatrix(true);
      return rig.camera.position.y;
    };
    const breeze = eye(0.19, 2.8);
    expect(eye(0.19, 4.78)).toBeLessThan(breeze - 6);
    const tilt = rig.camera.beta;
    rig.update(1 / 30, 0, 0, 0, 3);
    expect(rig.camera.beta).toBe(tilt);
    rig.resetHeave();
    for (const zoom of [0, 0.5, 1]) expect(eye(zoom, 7)).toBe(eye(zoom, 1));
    let last = eye(0, 7);
    for (let i = 1; i <= 50; i++) {
      const next = eye(i / 100, 7);
      expect(next).toBeGreaterThan(last);
      last = next;
    }
    rig.reducedMotion = true;
    expect(eye(0.19, 7)).toBe(breeze);
  });

  it('clears the previous swell on a paused reset while keeping the held orbit and zoom', () => {
    const engine = new NullEngine();
    engines.push(engine);
    const rig = new CameraRig(new Scene(engine), canvas);
    rig.zoom = 0.12;
    rig.orbitOffset = 0.44;
    rig.update(0, 0, -1470, 0, -0.42);
    const { alpha, radius, target } = rig.camera;
    const height = target.y;
    for (let i = 0; i < 30; i++) rig.update(1 / 30, 0, -180, 1, 1.5);
    rig.snap();
    rig.update(0, 0, -180, 1, 0);
    expect(target.y).toBeGreaterThan(height);

    rig.resetHeave();
    rig.snap();
    rig.update(0, 0, -1470, 0, -0.42);
    expect(target.y).toBe(height);
    expect(rig.camera.alpha).toBeCloseTo(alpha);
    expect(rig.camera.radius).toBe(radius);
    rig.update(1 / 30, 0, -1470, 0, -0.42);
    expect(target.y).toBeLessThan(height);
    expect(target.y).toBeGreaterThan(height - 0.01);
  });

  it('follows heave lightly, and far less under reduced motion', () => {
    const normal = targetHeaveRange(false);
    const reduced = targetHeaveRange(true);
    expect(normal).toBeGreaterThan(0.3); // follows a 3 m swell visibly
    expect(normal).toBeLessThan(1.5); // but never one to one
    expect(reduced).toBeLessThan(normal * 0.5);
  });
});

it('keeps the orbit centred as the brig sails at voyage speed across a frame gap', () => {
  const engine = new NullEngine();
  engines.push(engine);
  const rig = new CameraRig(new Scene(engine), canvas);
  rig.update(1 / 30, 0, 0, 0, 0);
  rig.update(0.2, 3, 4, Math.atan2(3, 4), 1);
  expect(rig.camera.target.x).toBe(3);
  expect(rig.camera.target.z).toBe(4);
});

it('scales camera distance with the pinch ratio and clamps to the chase and tactical limits', () => {
  const engine = new NullEngine();
  engines.push(engine);
  const rig = new CameraRig(new Scene(engine), canvas);
  const radius = () => {
    rig.update(1 / 30, 0, 0, 0, 0);
    return rig.camera.radius;
  };
  const start = radius();
  rig.pinchZoom(0.75);
  expect(radius()).toBeCloseTo(start * 0.75);
  rig.pinchZoom(1 / 0.75);
  expect(radius()).toBeCloseTo(start);
  rig.pinchZoom(20);
  expect(radius()).toBeCloseTo(650);
  rig.pinchZoom(0.01);
  expect(radius()).toBe(38);
});

it('eases repeated wheel steps through intermediate zooms and cancels motion on a direct change', () => {
  const engine = new NullEngine();
  engines.push(engine);
  const target = new EventTarget();
  const rig = new CameraRig(new Scene(engine), target as HTMLCanvasElement);
  const wheel = (deltaY: number) => target.dispatchEvent(Object.assign(new Event('wheel'), { deltaY, deltaMode: 0 }));
  rig.zoom = 0.5;
  wheel(100);
  wheel(100);
  expect(rig.zoom).toBe(0.5);
  for (let i = 0; i < 30; i++) {
    const before = rig.zoom;
    rig.advanceZoom(1 / 30);
    expect(rig.zoom - before).toBeGreaterThanOrEqual(0);
    expect(rig.zoom - before).toBeLessThan(0.041);
  }
  expect(rig.zoom).toBeCloseTo(0.66, 6);
  wheel(-100);
  rig.advanceZoom(0.1);
  expect(rig.zoom).toBeGreaterThan(0.58);
  expect(rig.zoom).toBeLessThan(0.66);
  rig.zoom = 0.35;
  rig.advanceZoom(0.1);
  expect(rig.zoom).toBe(0.35);
  rig.reducedMotion = true;
  wheel(100);
  rig.advanceZoom(1 / 60);
  expect(rig.zoom).toBeCloseTo(0.43, 6);
});

describe('compact sailing HUD', () => {
  // CSS viewport and measured height from the top of the folded controls to the bottom edge.
  it.each([
    [640, 320, 128],
    [745, 379, 128],
    [844, 390, 128],
    [320, 568, 202],
    [379, 745, 209.4],
    [390, 844, 211.8],
  ])('clears the controls without moving the horizon at %i × %i', (width, height, bottom) => {
    const engine = new NullEngine({
      renderWidth: width,
      renderHeight: height,
      textureSize: 512,
      deterministicLockstep: false,
      lockstepMaxSteps: 4,
    });
    engines.push(engine);
    const scene = new Scene(engine);
    const rig = new CameraRig(scene, canvas);
    const { camera } = rig;
    const frame = (inset: number) => {
      rig.setHelmInset(inset);
      rig.update(0, 0, 0, 0, 0);
      return camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true));
    };
    const original = frame(0);
    const { beta, radius, fov } = camera;
    const view = frame(bottom / height);
    expect([camera.beta, camera.radius, camera.fov]).toEqual([beta, radius, fov]);
    // Brig mainmast tip and a conservative stern waterline at half the hull length.
    const row = (y: number, z: number) =>
      (height * (1 - Vector3.TransformCoordinates(new Vector3(0, y, z), view).y)) / 2;
    expect(row(25.15, -5.46)).toBeGreaterThan(height * 0.05);
    expect(row(0, -fleet['hero-merchant'].lengthM / 2)).toBeLessThan(height - bottom);
    expect(row(camera.position.y, 10000)).toBeGreaterThan(height * 0.25);

    // A tap on projected water beside the ship still picks that same point.
    const water = new Vector3(10, 0, 35);
    const point = Vector3.TransformCoordinates(water, view);
    const ray = scene.createPickingRay(((1 + point.x) * width) / 2, ((1 - point.y) * height) / 2, null, camera);
    const hit = ray.origin.add(ray.direction.scale(-ray.origin.y / ray.direction.y));
    expect(Vector3.Distance(hit, water)).toBeLessThan(0.01);
    expect(frame(0).equals(original)).toBe(true);

    // At the phone's initial zoom the destination straight ahead clears the mast as well.
    expect(startingSailingZoom(0)).toEqual(rig.zoom);
    rig.zoom = startingSailingZoom(bottom / height);
    const opening = frame(bottom / height);
    const coast = Vector3.TransformCoordinates(new Vector3(0, 0, 1200), opening);
    const mast = Vector3.TransformCoordinates(new Vector3(0, 25.15, -5.46), opening);
    const stern = Vector3.TransformCoordinates(new Vector3(0, 0, -fleet['hero-merchant'].lengthM / 2), opening);
    expect(coast.y).toBeGreaterThan(mast.y);
    expect((height * (1 - stern.y)) / 2).toBeLessThan(height - bottom);
  });

  it('leaves chase, deck, tactical and tracked shots unchanged', () => {
    const engine = new NullEngine();
    engines.push(engine);
    const rig = new CameraRig(new Scene(engine), canvas);
    rig.setDeckView(fleet['hero-merchant'], 'medium');
    const frame = (inset: number, bearing?: number) => {
      rig.setHelmInset(inset);
      rig.snap();
      rig.update(0, 0, 0, 0, 0, bearing);
      const { target, beta, radius, fov } = rig.camera;
      return [...target.asArray(), beta, radius, fov];
    };
    const tracking = frame(0, 0.4);
    expect(frame(0.4, 0.4)).toEqual(tracking);
    const sailing = frame(0.4);
    for (const bearing of [0.4, undefined]) {
      for (let i = 0; i < 360; i++) {
        const height = rig.camera.target.y;
        rig.update(1 / 60, 0, 0, 0, 0, bearing);
        expect(Math.abs(rig.camera.target.y - height)).toBeLessThan(0.25);
      }
      expect(rig.camera.target.y).toBeCloseTo((bearing === undefined ? sailing : tracking)[1]!, 2);
    }
    for (const zoom of [1, 0]) {
      rig.zoom = zoom;
      expect(frame(0.39)).toEqual(frame(0));
    }
    rig.pinchZoom(0.2);
    expect(frame(0.39)).toEqual(frame(0));
  });
});

describe('deck close-up', () => {
  const brig = fleet['hero-merchant'];

  function setup(width = 1280, height = 720) {
    const engine = new NullEngine({
      renderWidth: width,
      renderHeight: height,
      textureSize: 512,
      deterministicLockstep: false,
      lockstepMaxSteps: 4,
    });
    engines.push(engine);
    const target = new EventTarget();
    const rig = new CameraRig(new Scene(engine), target as HTMLCanvasElement);
    rig.setDeckView(brig, 'medium');
    const wheel = (deltaY: number) => target.dispatchEvent(Object.assign(new Event('wheel'), { deltaY, deltaMode: 0 }));
    const frame = () => {
      rig.advanceZoom(1 / 60);
      rig.update(0, 0, 0, 0, 0);
    };
    return { rig, wheel, frame };
  }

  it('scales the view continuously across chase in both directions and keeps programmatic zoom at 0..1', () => {
    const { rig, frame } = setup();
    const { camera } = rig;
    const span = () => camera.radius * Math.tan(camera.fov / 2);
    frame();
    const initial = span();
    rig.pinchZoom(0.25);
    frame();
    expect(rig.zoom).toBe(0);
    expect(camera.radius).toBe(38);
    expect(span()).toBeCloseTo(initial / 4, 8);
    rig.pinchZoom(4);
    frame();
    expect(rig.zoom).toBeCloseTo(0.22, 8);
    expect(span()).toBeCloseTo(initial, 8);
    rig.zoom = 0;
    frame();
    const chase = [camera.fov, camera.beta, ...camera.target.asArray()];
    rig.pinchZoom(1 - 1e-7);
    frame();
    [camera.fov, camera.beta, ...camera.target.asArray()].forEach((value, i) =>
      expect(value).toBeCloseTo(chase[i]!, 6),
    );
    rig.pinchZoom(0.01);
    frame();
    expect(rig.deckMagnification).toBeCloseTo(5);
    rig.zoom = -1;
    frame();
    expect([camera.fov, camera.beta, ...camera.target.asArray()]).toEqual(chase);
    rig.zoom = 2;
    frame();
    expect(camera.radius).toBeCloseTo(650);
    expect(camera.fov).toBe(0.8);
  });

  it('eases through chase on a paused sea and reverses from the limit without excess wheel travel', () => {
    const { rig, wheel, frame } = setup();
    wheel(-2000);
    let span = Infinity;
    for (let i = 0; i < 120; i++) {
      frame();
      const next = rig.camera.radius / rig.deckMagnification;
      expect(next).toBeLessThanOrEqual(span);
      if (i) expect(next / span).toBeGreaterThan(0.94);
      span = next;
    }
    expect(rig.deckMagnification).toBeCloseTo(5);
    wheel(100);
    frame();
    expect(rig.deckMagnification).toBeLessThan(5);
    wheel(700);
    for (let i = 0; i < 120; i++) frame();
    expect(rig.zoom).toBeGreaterThan(0);
    expect(rig.deckMagnification).toBe(1);
    expect(rig.camera.target.z).toBe(0);
  });

  it('honours reduced motion and clears both pending and applied close-ups on Low', () => {
    const { rig, wheel, frame } = setup();
    rig.reducedMotion = true;
    wheel(-1500);
    frame();
    expect(rig.deckMagnification).toBeCloseTo(5);
    rig.setDeckView(brig, 'low');
    rig.pinchZoom(0.1);
    wheel(-1000);
    frame();
    expect(rig.camera.radius).toBe(38);
    expect(rig.camera.fov).toBe(0.8);
    rig.setDeckView(brig, 'high');
    frame();
    expect(rig.deckMagnification).toBe(1);
    rig.pinchZoom(0.5);
    frame();
    expect(rig.deckMagnification).toBeCloseTo(2);
  });

  // Captain and aft rail hand shoe centres from the shipyard's exported deck stations.
  const stations = [
    [brig, [0, 3.861, -9.48], [-2.52, 3.486, -7.25]],
    [fleet['three-mast-trader'], [0, 3.071, -5.67], [-2.237, 3.137, -6.525]],
    [fleet['lateen-coaster'], [0.452, 2.244, -4.64], [-1.481, 2.091, -3.867]],
  ] as const;

  it.each([
    [390, 844],
    [1280, 720],
  ])('frames the helm on every hull through a free orbit at %i × %i', (width, height) => {
    const { rig } = setup(width, height);
    const { camera } = rig;
    rig.pinchZoom(0.01);
    for (const [hull, captain, hand] of stations) {
      rig.setDeckView(hull, 'high');
      for (const heading of [0, 1.8, 4.1, 6.27])
        for (let i = 0; i < 8; i++) {
          rig.orbitOffset = (i * Math.PI) / 4;
          rig.snap();
          rig.update(0, 158, -370, heading, 0);
          expect(camera.radius).toBe(38);
          expect(camera.beta).toBeCloseTo(i <= 1 || i === 7 ? 1.23 : 1.41);
          expect(rig.focus.asArray()).toEqual([158, 5.4, -370]);
          const view = camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true));
          const c = Math.cos(heading),
            s = Math.sin(heading);
          for (const [x, y, z] of width > height ? [captain, hand] : [captain]) {
            const project = (dy: number) =>
              Vector3.TransformCoordinates(new Vector3(158 + c * x + s * z, y + dy, -370 + c * z - s * x), view);
            const feet = project(0),
              head = project(1.75);
            for (const point of [feet, head]) {
              expect(Math.abs(point.x)).toBeLessThan(0.85);
              expect(Math.abs(point.y)).toBeLessThan(0.8);
              expect(point.z).toBeGreaterThan(0);
              expect(point.z).toBeLessThan(1);
            }
            expect(((head.y - feet.y) * height) / 2).toBeGreaterThan(150);
          }
        }
    }
  });

  it('lowers the eye under the sails with the smoothed orbit, keeping the helm fixed', () => {
    const { rig, frame } = setup();
    rig.pinchZoom(0.01);
    frame();
    const pivot = rig.camera.target.clone();
    rig.orbitOffset = (122 * Math.PI) / 180;
    for (let i = 0; i < 120; i++) {
      const before = rig.camera.beta;
      rig.update(1 / 60, 0, 0, 0, 0);
      expect(rig.camera.target.asArray()).toEqual(pivot.asArray());
      expect(rig.camera.beta - before).toBeGreaterThanOrEqual(0);
      expect(rig.camera.beta - before).toBeLessThan(0.015);
    }
    expect(rig.camera.beta).toBeCloseTo(1.41);
  });

  it('eases the lens out for tracking and returns to the previous close-up on release', () => {
    const { rig, frame } = setup();
    rig.pinchZoom(0.01);
    frame();
    for (const bearing of [0.4, undefined]) {
      for (let i = 0; i < 120; i++) {
        const before = rig.camera.fov;
        rig.advanceZoom(1 / 60);
        rig.update(1 / 60, 0, 0, 0, 0, bearing);
        expect(Math.abs(rig.camera.fov - before)).toBeLessThan(0.05);
      }
      expect(rig.deckMagnification).toBeCloseTo(bearing === undefined ? 5 : 1);
    }
  });

  it('yields to rescue, pirate and boarding shots, restores the lens and accepts zoom out while tracking', () => {
    const { rig, frame, wheel } = setup(390, 844);
    const { camera } = rig;
    const boat = { x: 6, z: 2 };
    const rush = { pos: { x: 17, z: 12 }, heading: 4, lengthM: 30, beamM: 8 };
    for (const [watch, side, tender, lines] of [
      [0.4],
      [undefined, -1],
      [0.4, undefined, boat],
      [0.4, undefined, null, rush],
    ] as const) {
      const shot = () => {
        rig.snap();
        rig.update(0, 0, 0, 0, 0, watch, side, tender, lines);
        return [camera.fov, camera.beta, camera.radius, ...camera.target.asArray()];
      };
      rig.zoom = 0;
      rig.snap();
      frame();
      const bearing = rig.trackingBearing(10, 30);
      const chase = shot();
      rig.snap();
      frame();
      rig.pinchZoom(0.2);
      frame();
      expect(rig.trackingBearing(10, 30)).toBe(bearing);
      expect(shot()).toEqual(chase);
      rig.snap();
      frame();
      expect(rig.deckMagnification).toBeCloseTo(5);
      shot();
      wheel(100);
      rig.advanceZoom(1 / 60);
      expect(rig.zoom).toBeGreaterThan(0);
    }
  });
});

it('resolves two centimetres at the harbour middle LOD limit with a 24-bit depth buffer', () => {
  const engine = new NullEngine();
  engines.push(engine);
  const { camera } = new CameraRig(new Scene(engine), canvas);
  const depth = 760;
  const depthStepM = (depth ** 2 * (1 / camera.minZ - 1 / camera.maxZ)) / (2 ** 24 - 1);
  expect(depthStepM).toBeLessThan(0.02);
  expect(camera.maxZ).toBeGreaterThanOrEqual(24000); // outer ocean grid
});

it.each([
  [390, 844],
  [1280, 720],
])('frames either receiving rail from outboard at %i × %i and releases the view', (width, height) => {
  const engine = new NullEngine({
    renderWidth: width,
    renderHeight: height,
    textureSize: 512,
    deterministicLockstep: false,
    lockstepMaxSteps: 4,
  });
  engines.push(engine);
  const rig = new CameraRig(new Scene(engine), canvas);
  rig.orbitOffset = 0.44;
  rig.zoom = 0.12;
  const { camera } = rig;
  for (const heading of [0, 0.9, 2.1, 3.8, 5.75])
    for (const side of [-1, 1]) {
      rig.snap();
      rig.update(0, 0, 0, heading, 0);
      const radius = camera.radius,
        alpha = camera.alpha;
      const c = Math.cos(heading),
        s = Math.sin(heading);
      const boat = { x: side * 6 * c - 3 * s, z: -side * 6 * s - 3 * c };
      rig.snap();
      rig.update(0, 0, 0, heading, 0, rig.trackingBearing(boat.x, boat.z), undefined, boat);
      const view = camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true));
      expect(side * (camera.position.x * c - camera.position.z * s)).toBeGreaterThan(8);
      for (const end of [-3.6, 3.6]) {
        const point = Vector3.TransformCoordinates(new Vector3(boat.x + s * end, 1, boat.z + c * end), view);
        expect(Math.abs(point.x)).toBeLessThan(0.92);
        expect(Math.abs(point.y)).toBeLessThan(0.52);
      }
      for (let i = 0; i < 420; i++) rig.update(1 / 60, 0, 0, heading, 0);
      expect(camera.radius).toBeCloseTo(radius, 3);
      expect(Math.cos(camera.alpha - alpha)).toBeCloseTo(1, 5);
      expect(rig.zoom).toBe(0.12);
    }
});

it('frames a tracked raider on a phone and releases to the previous orbit and zoom', () => {
  const engine = new NullEngine({
    renderWidth: 390,
    renderHeight: 844,
    textureSize: 512,
    deterministicLockstep: false,
    lockstepMaxSteps: 4,
  });
  engines.push(engine);
  const rig = new CameraRig(new Scene(engine), canvas);
  const { camera } = rig;
  rig.orbitOffset = 0.35;
  rig.update(0, 0, 0, 0, 0);
  const initial = [camera.alpha, camera.radius, camera.target.y];
  for (const range of [24, 56, 110]) {
    rig.snap();
    rig.update(0, 0, 0, 0, 0, rig.trackingBearing(0, range));
    const transform = camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true));
    const foe = Vector3.TransformCoordinates(new Vector3(0, 14, range), transform);
    expect(foe.x).toBeGreaterThan(0);
    expect(foe.x).toBeLessThan(0.9);
    expect(Math.abs(foe.y)).toBeLessThan(0.8);
  }
  rig.snap();
  rig.update(0, 0, 0, 0, 0);
  expect(camera.alpha).toBeCloseTo(initial[0]!);
  expect(camera.radius).toBe(initial[1]);
  expect(camera.target.y).toBe(initial[2]);
});

describe('Track pirate during a boarding rush', () => {
  // Stationary brig at the patrol centre, fixture draw, 16.53 s. Coordinates relative to the brig.
  const rush = { pos: { x: 17.31, z: 11.87 }, heading: 4.111, lengthM: 30, beamM: 8 };

  function setup(width = 1280, height = 720) {
    const engine = new NullEngine({
      renderWidth: width,
      renderHeight: height,
      textureSize: 512,
      deterministicLockstep: false,
      lockstepMaxSteps: 4,
    });
    engines.push(engine);
    const rig = new CameraRig(new Scene(engine), canvas);
    rig.zoom = 0.095;
    rig.orbitOffset = 0.44;
    return rig;
  }

  it.each([
    [1280, 720],
    [390, 844],
  ])('frames the three lines and both crews at %i × %i', (width, height) => {
    const rig = setup(width, height);
    const { camera } = rig;
    const bearing = rig.trackingBearing(rush.pos.x, rush.pos.z);
    rig.update(0, 0, 0, 0, 0, bearing, undefined, null, rush);
    const view = camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true));
    expect(camera.beta).toBeLessThan(0.75);
    // Flat-deck tie points from rushRails and the outer muster lanes on both decks.
    for (const [x, z] of [
      [6.18, 4.23],
      [3.69, 3.75],
      [7.44, 7.41],
      [3.39, 7.2],
      [9.45, 9.85],
      [2.51, 10.8],
      [2.35, -3.65],
      [2.35, 3.65],
      [21.45, 12.28],
      [15.43, 8.16],
    ] as const) {
      const point = Vector3.TransformCoordinates(new Vector3(x, 3.6, z), view);
      expect(Math.abs(point.x)).toBeLessThan(0.9);
      expect(point.y).toBeLessThan(0.5);
      expect(point.y).toBeGreaterThan(-0.65);
    }
  });

  it('eases through the approach, permits tactical zoom and returns to the saved orbit', () => {
    const rig = setup();
    const { camera } = rig;
    const bearing = rig.trackingBearing(rush.pos.x, rush.pos.z);
    rig.update(0, 0, 0, 0, 0);
    const { alpha, beta, radius } = camera;
    rig.snap();
    rig.update(0, 0, 0, 0, 0, bearing);
    for (let frame = 0; frame < 75; frame++) {
      const before = camera.beta;
      rig.update(1 / 30, 0, 0, 0, 0, bearing, undefined, null, rush);
      expect(Math.abs(camera.beta - before)).toBeLessThan(0.04);
    }
    expect(camera.beta).toBeLessThan(0.75);
    expect(camera.target.x).toBeGreaterThan(4);
    expect(camera.target.x).toBeLessThan(rush.pos.x / 2);
    const close = camera.radius;
    rig.pinchZoom(1.3);
    rig.update(0, 0, 0, 0, 0, bearing, undefined, null, rush);
    expect(camera.radius).toBeGreaterThan(close);
    rig.zoom = 1;
    rig.update(0, 0, 0, 0, 0, bearing, undefined, null, rush);
    expect(camera.radius).toBeCloseTo(650);
    rig.zoom = 0.095;
    rig.update(1 / 30, 0, 0, 0, 0);
    expect(camera.radius).toBeCloseTo(close, 1);
    for (let i = 0; i < 210; i++) rig.update(1 / 30, 0, 0, 0, 0);
    expect(camera.alpha).toBeCloseTo(alpha, 3);
    expect(camera.beta).toBe(beta);
    expect(camera.radius).toBe(radius);
    expect(camera.target.x).toBe(0);
    expect(rig.orbitOffset).toBe(0.44);
  });

  it('hands the shot to counter-boarding without stacking the two zooms', () => {
    const rig = setup();
    const { camera } = rig;
    const bearing = rig.trackingBearing(rush.pos.x, rush.pos.z);
    rig.update(0, 0, 0, 0, 0, bearing, undefined, null, rush);
    for (let frame = 0; frame < 180; frame++) {
      rig.update(1 / 30, 0, 0, 0, 0, bearing, 1);
      expect(camera.radius).toBeGreaterThanOrEqual(20);
      expect(camera.beta).toBeGreaterThanOrEqual(0.56);
    }
    expect(camera.radius).toBeCloseTo(20);
    expect(camera.beta).toBeCloseTo(0.65);
  });

  it('leaves untracked, reduced motion, rescue and friendly boarding shots alone', () => {
    const rig = setup();
    const shot = (tracked: boolean, reduced: boolean, side?: number, boat?: { x: number; z: number }) => {
      rig.reducedMotion = reduced;
      const frame = (active: boolean) => {
        rig.snap();
        rig.update(0, 0, 0, 0, 0, tracked ? 0.4 : undefined, side, boat, active ? rush : null);
        const { alpha, beta, radius, target } = rig.camera;
        return [alpha, beta, radius, ...target.asArray()];
      };
      expect(frame(true)).toEqual(frame(false));
    };
    shot(false, false);
    shot(true, true);
    shot(true, false, 1);
    shot(true, false, undefined, { x: 6, z: 2 });
  });
});

describe('heading follow', () => {
  const manual = { manualHelm: true, autopilotActive: false, waypointActive: false, distanceM: 60 };
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const behind = (heading: number) => Math.atan2(-Math.cos(heading), -Math.sin(heading));
  function rigAt(zoom: number) {
    const engine = new NullEngine();
    engines.push(engine);
    const rig = new CameraRig(new Scene(engine), canvas);
    rig.zoom = zoom;
    rig.orbitOffset = 0.14;
    rig.update(0, 0, 0, 0, 0);
    return rig;
  }

  it('follows only the manual helm at sailing distance', () => {
    expect(cameraFollowsHeading(manual)).toBe(true);
    expect(cameraFollowsHeading({ ...manual, manualHelm: false })).toBe(false);
    expect(cameraFollowsHeading({ ...manual, autopilotActive: true })).toBe(false);
    expect(cameraFollowsHeading({ ...manual, waypointActive: true })).toBe(false);
    expect(cameraFollowsHeading({ ...manual, distanceM: OVERVIEW_DISTANCE_M })).toBe(false);
    expect(cameraFollowsHeading({ ...manual, distanceM: OVERVIEW_DISTANCE_M - 0.01 })).toBe(true);
    expect(cameraFollowsHeading({ ...manual, distanceM: Number.NaN })).toBe(false);
  });

  it('places the overview threshold where the chase camera rejoins the navigation camera', () => {
    // The game's opening view and the desktop sailing view stay below it; the medium concept view is above.
    for (const zoom of [0, 0.19, startingSailingZoom(0), 0.31])
      expect(rigAt(zoom).distanceM).toBeLessThan(OVERVIEW_DISTANCE_M);
    for (const zoom of [0.32, 0.42, 0.72, 1])
      expect(rigAt(zoom).distanceM).toBeGreaterThanOrEqual(OVERVIEW_DISTANCE_M - 1e-9);
    expect(OVERVIEW_DISTANCE_M).toBeCloseTo(94.3, 1);
  });

  it('holds the yaw through a turn and still follows position and the captain’s orbit', () => {
    const rig = rigAt(0.19);
    rig.followHeading = false;
    const alpha = rig.camera.alpha;
    for (let i = 1; i <= 90; i++) rig.update(1 / 30, i, i * 2, (i / 90) * 1.5, 0);
    expect(rig.camera.alpha).toBeCloseTo(alpha, 10);
    expect(rig.camera.target.x).toBe(90);
    expect(rig.camera.target.z).toBe(180);
    rig.orbitOffset += 0.5;
    for (let i = 0; i < 300; i++) rig.update(1 / 30, 90, 180, 1.5, 0);
    expect(wrap(rig.camera.alpha - alpha - 0.5)).toBeCloseTo(0, 3);
  });

  it('freezes mid-turn without a snap and resumes with the existing smoothing', () => {
    for (const reduced of [false, true]) {
      const rig = rigAt(0.19);
      rig.reducedMotion = reduced;
      // Part way through easing after a manual turn.
      for (let i = 0; i < 10; i++) rig.update(1 / 30, 0, 0, 1, 0);
      const easing = rig.camera.alpha;
      expect(Math.abs(wrap(easing - behind(1) - 0.14))).toBeGreaterThan(0.1);
      rig.followHeading = false;
      rig.update(1 / 30, 0, 0, 1.2, 0);
      expect(rig.camera.alpha).toBeCloseTo(easing, 10);

      // Back under the manual helm: one frame moves by the same share as before the change.
      rig.followHeading = true;
      const gap = wrap(behind(1.2) + 0.14 - easing);
      rig.update(1 / 30, 0, 0, 1.2, 0);
      const share = 1 - Math.exp(-1 / 30 / (reduced ? 2.5 : 0.75));
      expect(wrap(rig.camera.alpha - easing)).toBeCloseTo(gap * share, 10);
      for (let i = 0; i < 30 * 20; i++) rig.update(1 / 30, 0, 0, 1.2, 0);
      expect(wrap(rig.camera.alpha - behind(1.2) - 0.14)).toBeCloseTo(0, 3);
    }
  });

  it('keeps a held yaw across a snap and starts behind the ship', () => {
    const rig = rigAt(0.5);
    expect(wrap(rig.camera.alpha - behind(0) - 0.14)).toBeCloseTo(0, 10);
    rig.followHeading = false;
    rig.update(1 / 30, 0, 0, 0, 0);
    const alpha = rig.camera.alpha;
    rig.snap();
    rig.update(0, 5000, 0, 2, 0);
    expect(rig.camera.alpha).toBeCloseTo(alpha, 10);

    const fresh = new CameraRig(new Scene(engines[engines.length - 1]!), canvas);
    fresh.followHeading = false;
    fresh.orbitOffset = 0.14;
    fresh.update(0, 0, 0, 2, 0);
    expect(wrap(fresh.camera.alpha - behind(2) - 0.14)).toBeCloseTo(0, 10);
  });
});

it('frames the tow astern and returns to the chosen orbit when the gear clears', () => {
  const engine = new NullEngine();
  engines.push(engine);
  const rig = new CameraRig(new Scene(engine), canvas);
  rig.orbitOffset = 0.3;
  const frame = () => rig.update(0.1, 150, 100, Math.PI / 2, 0);
  frame();
  const { alpha, radius, beta } = rig.camera;
  rig.towSpread = 0.25;
  frame();
  expect(rig.camera.target.x).toBeLessThan(150);
  expect(rig.camera.target.x).toBeGreaterThan(140);
  rig.towSpread = 1;
  frame();
  expect(rig.camera.target.x).toBeCloseTo(130);
  expect(rig.camera.target.z).toBeCloseTo(100);
  expect(rig.camera.radius).toBeGreaterThan(radius);
  expect(rig.camera.beta).toBeLessThan(beta);
  expect(rig.camera.alpha).toBeCloseTo(alpha);
  rig.towSpread = 0;
  for (let i = 0; i < 80; i++) frame();
  expect(rig.camera.target.x).toBeCloseTo(150);
  expect(rig.camera.radius).toBeCloseTo(radius);
  rig.reducedMotion = true;
  rig.towSpread = 1;
  for (let i = 0; i < 80; i++) frame();
  expect(rig.camera.radius).toBeCloseTo(radius);
  expect(rig.camera.target.x).toBeCloseTo(150);
});
