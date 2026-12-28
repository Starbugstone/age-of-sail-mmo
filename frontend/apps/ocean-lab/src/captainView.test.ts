import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { CameraRig } from './cameraRig';
import { captainLens, FACE_M } from './captainView';

const engines: NullEngine[] = [];
afterEach(() => engines.splice(0).forEach((e) => e.dispose()));

const helmEye = { x: 0, y: 5.4, z: -9.3 };

function aboard(heading = 0.6) {
  let aspect = 16 / 9;
  const engine = new NullEngine();
  engines.push(engine);
  const scene = new Scene(engine);
  let wheel: (e: unknown) => void = () => undefined;
  const canvas = { addEventListener: (_: string, listen: typeof wheel) => (wheel = listen) };
  const rig = new CameraRig(scene, canvas as unknown as HTMLCanvasElement);
  const hull = new TransformNode('hull', scene);
  hull.rotationQuaternion = new Quaternion();
  const pose = { x: 40, z: -25, heave: 0.7, pitch: 0.05, roll: 0.2, heading };
  function frame(dt = 1 / 60) {
    hull.position.set(pose.x, pose.heave, pose.z);
    Quaternion.RotationYawPitchRollToRef(pose.heading, -pose.pitch, -pose.roll, hull.rotationQuaternion!);
    rig.advanceZoom(dt);
    rig.update(dt, pose.x, pose.z, pose.heading, pose.heave);
    if (rig.captain.wanted) rig.captain.take(hull, helmEye, pose.heading, aspect);
    rig.camera.getViewMatrix(true);
  }
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) frame();
  };
  const ahead = () => rig.camera.target.subtract(rig.camera.position).normalize();
  /** A point of the hull in ship metres, seen from the camera: how far before it, level. */
  const before = (x: number, y: number, z: number) => {
    const to = Vector3.TransformCoordinates(new Vector3(x, y, z), hull.getWorldMatrix()).subtract(rig.camera.position);
    const { alpha } = rig.camera;
    return -to.x * Math.cos(alpha) - to.z * Math.sin(alpha);
  };
  /** The same point as the lens sees it. */
  const seen = (x: number, y: number, z: number) => {
    const world = Vector3.TransformCoordinates(new Vector3(x, y, z), hull.getWorldMatrix());
    const at = Vector3.TransformCoordinates(world, rig.camera.getViewMatrix());
    const high = Math.tan(rig.camera.fov / 2) * at.z;
    return { depth: at.z, shown: at.z > 0 && Math.abs(at.y) < high && Math.abs(at.x) < high * aspect };
  };
  const fromHead = () =>
    Vector3.Distance(
      rig.camera.position,
      Vector3.TransformCoordinates(new Vector3(helmEye.x, helmEye.y, helmEye.z), hull.getWorldMatrix()),
    );
  frame();
  return {
    rig,
    pose,
    reshape: (to: number) => (aspect = to),
    frame,
    run,
    ahead,
    before,
    seen,
    fromHead,
    scroll: (deltaY: number) => wheel({ preventDefault() {}, deltaY, deltaMode: 0 }),
  };
}

describe('the view from the captain’s eyes', () => {
  it('stands at his eye on the rolling hull and looks level over the bow', () => {
    const { rig, frame, ahead, before, fromHead, pose } = aboard();
    rig.captain.toggle();
    for (const roll of [-0.3, 0, 0.25]) {
      pose.roll = roll;
      frame();
      expect(fromHead()).toBeCloseTo(FACE_M, 1);
      expect(before(helmEye.x, helmEye.y, helmEye.z)).toBeLessThan(-0.13);
      expect(ahead().y).toBeCloseTo(0, 5);
      expect(ahead().x).toBeCloseTo(Math.sin(pose.heading), 5);
      expect(ahead().z).toBeCloseTo(Math.cos(pose.heading), 5);
      // Up in the picture is up in the world, however she rolls.
      expect(rig.camera.upVector.y).toBe(1);
    }
  });

  it('turns his head with the ship', () => {
    const { rig, frame, run, ahead, pose } = aboard();
    rig.captain.toggle();
    frame();
    rig.orbit(0.5, 0);
    run(0.5);
    pose.heading += 1.1;
    frame();
    expect(Math.atan2(ahead().x, ahead().z)).toBeCloseTo(pose.heading + 0.5, 4);
  });

  it('keeps his own neck behind his eyes, whichever way he looks and she heels', () => {
    const { rig, frame, before, fromHead, pose } = aboard();
    rig.captain.toggle();
    for (const roll of [-0.35, 0, 0.35])
      for (const pitch of [-0.35, -0.08, 0.08, 0.35])
        for (let i = 0; i < 16; i++) {
          Object.assign(pose, { roll, pitch });
          rig.captain.yaw = (i * Math.PI) / 8;
          frame();
          expect(before(helmEye.x, helmEye.y - 0.19, helmEye.z)).toBeLessThan(-0.12);
          expect(fromHead()).toBeLessThan(0.3);
        }
  });

  it('looks from the deck at his feet up to the sky, and no further', () => {
    const { rig, frame, run, ahead } = aboard();
    rig.captain.toggle();
    frame();
    rig.orbit(0, 9);
    run(0.5);
    expect(ahead().y).toBeGreaterThan(0.99);
    expect(rig.camera.beta).toBeLessThan(Math.PI);
    rig.orbit(0, -9);
    run(0.5);
    expect(ahead().y).toBeLessThan(-0.85);
    expect(rig.captain.pitch - rig.camera.fov / 2).toBeCloseTo(-Math.PI / 2);
    expect(rig.camera.beta).toBeGreaterThan(0);
  });

  it('gives the sailing camera back exactly as it would have been', () => {
    const plain = aboard();
    const visited = aboard();
    visited.rig.captain.toggle();
    visited.run(1);
    plain.run(1);
    visited.rig.orbit(2, 0.8);
    visited.rig.pinchZoom(0.4);
    visited.scroll(-300);
    visited.run(1);
    plain.run(1);
    visited.rig.captain.toggle();
    visited.frame();
    plain.frame();
    for (const key of ['alpha', 'beta', 'radius', 'fov', 'minZ'] as const)
      expect(visited.rig.camera[key]).toBeCloseTo(plain.rig.camera[key], 9);
    expect(Vector3.Distance(visited.rig.camera.position, plain.rig.camera.position)).toBeLessThan(1e-6);
    expect(visited.rig.zoom).toBe(plain.rig.zoom);
    expect(visited.rig.orbitOffset).toBe(plain.rig.orbitOffset);
  });

  it('brings the far shore closer by wheel or pinch, and never wider than his own eye', () => {
    const { rig, frame, run, scroll } = aboard();
    rig.captain.toggle();
    frame();
    const naked = rig.camera.fov;
    scroll(400);
    run(1);
    expect(rig.camera.fov).toBeCloseTo(naked, 6);
    scroll(-300);
    run(1);
    const wheeled = rig.camera.fov;
    expect(wheeled).toBeLessThan(naked * 0.7);
    rig.pinchZoom(0.1);
    run(1);
    expect(rig.camera.fov).toBeLessThan(wheeled);
    expect(rig.camera.fov).toBeGreaterThan(naked / 5);
  });

  it('looks ahead again on request, the short way round', () => {
    const { rig, frame, run, ahead, pose } = aboard();
    rig.captain.toggle();
    frame();
    rig.orbit(2 * Math.PI + 0.4, 0.5);
    run(0.5);
    rig.recentre(pose.heading);
    expect(rig.captain.yaw).toBeCloseTo(0.4);
    run(2);
    expect(Math.abs(Math.atan2(ahead().x, ahead().z) - pose.heading)).toBeLessThan(1e-3);
    expect(ahead().y).toBeCloseTo(0, 3);
  });

  it('turns back to the bow at a walk, at once under reduced motion, and never against the hand', () => {
    const { rig, frame, run, ahead, pose } = aboard();
    rig.captain.toggle();
    frame();
    const astern = () => {
      rig.orbit(3 - rig.captain.yaw, 0);
      run(0.5);
      rig.recentre(pose.heading);
    };
    astern();
    run(0.1);
    expect(rig.captain.yaw).toBeGreaterThan(1.2);
    // A tap that stops the turn does only that.
    expect(rig.grab()).toBe(true);
    expect(rig.grab()).toBe(false);
    const held = rig.captain.yaw;
    run(0.5);
    expect(rig.captain.yaw).toBe(held);
    // C under a drag that goes on: the hand wins.
    rig.recentre(pose.heading);
    rig.orbit(0.4, 0);
    run(0.5);
    expect(rig.captain.yaw).toBeCloseTo(held + 0.4, 9);
    // Once the picture stands, a tap is a tap again.
    rig.recentre(pose.heading);
    run(0.8);
    expect(rig.grab()).toBe(false);
    rig.reducedMotion = true;
    // Also in the middle of a drag, the next picture is the view ahead.
    rig.orbit(1, 0.5);
    rig.recentre(pose.heading);
    frame();
    expect(Math.abs(Math.atan2(ahead().x, ahead().z) - pose.heading)).toBeLessThan(1e-4);
    expect(ahead().y).toBeCloseTo(0, 4);
  });

  it('opens past the mast, on the side the wind keeps clear of the boom', () => {
    const { rig, frame, ahead, pose } = aboard();
    for (const windRad of [-1, 1.4]) {
      rig.captain.windRad = windRad;
      rig.captain.toggle();
      frame();
      const off = Math.atan2(ahead().x, ahead().z) - pose.heading;
      expect(Math.sign(off)).toBe(Math.sign(windRad));
      expect(Math.abs(off)).toBeCloseTo(0.28, 4);
      rig.captain.toggle();
    }
  });

  it('runs on after a flick, but not under reduced motion', () => {
    for (const still of [false, true]) {
      const { rig, frame, run } = aboard();
      rig.reducedMotion = still;
      rig.captain.toggle();
      frame();
      rig.fling(2, 0);
      run(1);
      expect(rig.captain.yaw > 0.3).toBe(!still);
    }
  });

  it('looks no further than straight down when a phone is turned upright', () => {
    const { rig, frame, run, reshape } = aboard();
    rig.captain.toggle();
    frame();
    rig.orbit(0, -9);
    run(0.5);
    reshape(390 / 844);
    frame();
    expect(Math.PI / 2 - rig.camera.beta - rig.camera.fov / 2).toBeGreaterThan(-Math.PI / 2 - 1e-6);
  });

  it('tells the hand when C or V sends the view elsewhere', () => {
    const { rig, pose } = aboard();
    const { sent } = rig;
    rig.toggleCaptain();
    rig.recentre(pose.heading);
    expect(rig.sent).toBe(sent + 2);
  });

  it('never cuts into the wheel, however she rolls and pitches in a storm', () => {
    const { rig, frame, seen, pose, reshape } = aboard();
    rig.captain.toggle();
    // From the middle of his head to its hub, in ship metres: `helm.hub` and `pivots.head` in
    // packages/ships/src/wardrobe.json.
    const [ahead, below] = [0.414 - 0.018, 1.62 - 1.04];
    // How far out from the hub, and how much nearer to him: a grip on the rim, then the handles of `wheel()`
    // in assets/blender/crew/gear.py. She turns, so a handle can stand anywhere round the rim.
    const parts = [
      [0.49, 0.048],
      [0.542, 0.025],
      [0.555, 0.014],
    ] as const;
    let nearest = Infinity;
    for (const aspect of [16 / 9, 844 / 390, 21 / 9, 32 / 9, 390 / 844])
      for (const roll of [-0.3, -0.2, 0, 0.2, 0.3])
        for (const pitch of [-0.3, 0, 0.3])
          for (let yaw = -1.5; yaw <= 1.5; yaw += 0.2)
            for (const look of [-0.9, -0.45, 0]) {
              reshape(aspect);
              Object.assign(pose, { roll, pitch });
              Object.assign(rig.captain, { yaw, pitch: look });
              frame();
              for (const [out, nearer] of parts)
                for (let a = 0; a < 2 * Math.PI; a += 0.1) {
                  const point = seen(
                    helmEye.x + out * Math.sin(a),
                    helmEye.y - below + out * Math.cos(a),
                    helmEye.z + ahead - nearer,
                  );
                  if (point.shown) nearest = Math.min(nearest, point.depth);
                }
            }
    expect(nearest).toBeGreaterThan(rig.camera.minZ);
  });

  it('fits more of the deck on an upright phone and less on a very wide screen', () => {
    expect(captainLens(16 / 9)).toBe(1.05);
    expect(captainLens(390 / 844)).toBeGreaterThan(1.3);
    expect(captainLens(21 / 9)).toBe(1.05);
    expect(captainLens(32 / 9)).toBeLessThan(0.8);
    expect(captainLens(0)).toBeLessThan(1.5);
  });

  it('leaves the bearing of the sailing camera to the scenes composed for it', () => {
    const { rig, frame, run } = aboard();
    const outside = rig.alpha;
    rig.captain.toggle();
    frame();
    rig.orbit(2, 0);
    run(0.5);
    expect(rig.alpha).toBeCloseTo(outside, 6);
    expect(Math.abs(rig.camera.alpha - outside)).toBeGreaterThan(1);
  });
});
