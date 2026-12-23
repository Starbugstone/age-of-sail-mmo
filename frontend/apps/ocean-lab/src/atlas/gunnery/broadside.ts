import type { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { clamp, type FrameContext, type ShipVisual, type WaveSampler } from '@aos/contracts';
import { createAnchorSpray } from '@aos/ocean';
import { gunMuzzle } from '@aos/ships';
import { createGunSmoke, GUN_SMOKE_SEC } from '../../gunSmoke';
import { targets, type Round, type Ball } from './drill';

type Shot =
  | Round
  | (Ball & {
      point: { x: number; y: number; z: number };
      wood?: boolean;
      impactOnly?: boolean;
      contact?: { ship: ShipVisual; x: number; z: number };
    });

const noon = Vector3.One();

/** Each gun has a bounded pool of one shot. The reload is much longer than the effects. */
export function createShot(scene: Scene, ship: ShipVisual, water: WaveSampler) {
  const smoke = createGunSmoke(scene, 'Cannon smoke', true);
  const debris = createGunSmoke(scene, 'Splinter cloud', true);
  const spray = createAnchorSpray(scene);
  const ball = CreateSphere('Round shot', { diameter: 0.39, segments: 4 }, scene);
  const iron = new StandardMaterial('Iron in flight', scene);
  iron.diffuseColor.set(0.038, 0.031, 0.024);
  iron.specularColor.set(0.4, 0.33, 0.21);
  ball.material = iron;
  ball.isPickable = false;
  ball.setEnabled(false);
  const muzzle = new Vector3(),
    end = new Vector3(),
    waterline = new Vector3();
  let active: Shot | undefined;
  let left = false;
  let struck = false;
  function setRound(shot?: Shot) {
    if (left) {
      smoke.update(null, muzzle, { x: 0, z: 0 }, noon, false);
      debris.update(null, muzzle, { x: 0, z: 0 }, noon, false);
      spray.update(null, muzzle, 0, noon, false);
    }
    active = shot;
    left = false;
    struck = false;
    ball.setEnabled(false);
  }
  function launch(shot: Shot) {
    const mount = gunMuzzle(ship.spec, shot.station, shot.side === 'starboard' ? 1 : -1);
    Vector3.TransformCoordinatesFromFloatsToRef(mount.x, mount.y, mount.z, ship.root.computeWorldMatrix(true), muzzle);
    if ('point' in shot) {
      end.set(shot.point.x, shot.point.y, shot.point.z);
    } else {
      const mark = targets[shot.target]!;
      if (shot.hit) {
        const depth = shot.aim === 'sail' ? 1.15 : 2.64;
        end.set(
          mark.x + shot.offset * Math.cos(mark.bearing) - depth * Math.sin(mark.bearing),
          shot.aim === 'sail' ? 6.9 : 1.55,
          mark.z - shot.offset * Math.sin(mark.bearing) - depth * Math.cos(mark.bearing),
        );
      } else {
        end.set(Math.sin(shot.course) * mark.distanceM, 0, Math.cos(shot.course) * mark.distanceM);
      }
    }
    end.y += water.sample(end.x, end.z, shot.arrives).height;
    left = true;
  }
  function update(ctx: FrameContext, low: boolean) {
    const s = active;
    if (!s || ctx.timeSec < s.fired) return;
    if (ctx.timeSec > s.arrives + GUN_SMOKE_SEC) return setRound();
    const eye = ctx.camera.globalPosition,
      light = ctx.whiteLight ?? noon;
    if (!left) launch(s);
    const t = ctx.timeSec - s.fired,
      age = ctx.timeSec - s.arrives;
    // A defender may first see the shot after its server arrival. Transform
    // the actual contact through the moving, pitching ship as it is drawn.
    // Only the timber follows the hull. The splash stays in the water.
    if ('contact' in s && s.contact && !s.contact.ship.root.isDisposed()) {
      const { ship: target, x, z } = s.contact;
      Vector3.TransformCoordinatesFromFloatsToRef(x, s.point.y, z, target.root.computeWorldMatrix(true), end);
    }
    if (!struck && age >= 0) {
      struck = true;
      waterline.copyFrom(end);
      if ('contact' in s && s.contact) waterline.y = water.sample(end.x, end.z, ctx.timeSec).height;
      else if (s.hit) waterline.y -= 1.45;
    }
    const wind = ctx.wind;
    const drift = wind
      ? { x: -0.32 * wind.speedMs * Math.sin(wind.fromRad), z: -0.32 * wind.speedMs * Math.cos(wind.fromRad) }
      : { x: 0, z: 0 };
    const out = { x: Math.sin(s.course), z: Math.cos(s.course) },
      along = { x: out.z, z: -out.x };
    smoke.update(
      'impactOnly' in s && s.impactOnly
        ? null
        : {
            at: muzzle,
            out,
            along,
            age: t,
            spreadM: 0.6,
            reachM: ctx.reducedMotion ? 3.2 : 8.6,
            powder: ctx.reducedMotion ? 0.75 : 1,
          },
      eye,
      drift,
      light,
      low,
    );
    ball.setEnabled(age < 0);
    if (age < 0) {
      const progress = clamp(t / (s.arrives - s.fired), 0, 1);
      const arc = Math.min(19, (s.arrives - s.fired) ** 2 * 1.22);
      Vector3.LerpToRef(muzzle, end, progress, ball.position);
      ball.position.y += 4 * arc * progress * (1 - progress);
    }
    const wet = 'point' in s && !s.wood;
    debris.update(
      s.hit && age >= 0 && age < (wet ? 1.25 : 1.6) && (!wet || !ctx.reducedMotion)
        ? { at: end, out: { x: -out.x, z: -out.z }, along, age, spreadM: 1.1, reachM: 3.1, powder: 0, wet }
        : null,
      eye,
      drift,
      light,
      low,
    );
    const splash = !s.hit || (!wet && s.aim === 'hull');
    spray.update(
      splash && age >= 0 && age < 0.83 ? { kind: 'impact', age, at: waterline } : null,
      eye,
      s.hit ? 3.15 : 4.7,
      light,
      low,
    );
  }
  return {
    setRound,
    update,
    dispose() {
      smoke.dispose();
      spray.dispose();
      debris.dispose();
      ball.dispose(false, true);
    },
  };
}
