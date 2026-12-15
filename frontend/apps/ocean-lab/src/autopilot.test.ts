import { describe, expect, it } from 'vitest';
import { headingToVector, type ShipMotionState } from '@aos/contracts';
import { FIXED_STEP_SEC, HULLS, polarFactor, stepShip } from '@aos/sailing-model';
import {
  arrivalRadiusM,
  bestUpwindAngle,
  closeHauledCourse,
  polarNoGoHalfAngle,
  steerToWaypoint,
  TackPlanner,
} from './autopilot';

const rad = (deg: number): number => (deg * Math.PI) / 180;
const origin = { x: 0, z: 0 };
const hull = HULLS['hero-merchant']!;
const angle = bestUpwindAngle(hull);
const wind = { fromRad: 0, speedMs: 8 };

describe('waypoint autopilot', () => {
  it('compares rowing with progress upwind, keeps fast tacks and gives the captain control', () => {
    const goal = { x: 0, z: 3000 };
    const start: ShipMotionState = {
      pos: origin,
      headingRad: 0,
      speedMs: 0,
      yawRateRadS: 0,
      sails: 'full',
      sailFill: 0,
      grounded: false,
    };
    const light = { hull, loadFraction: 1, wind: { fromRad: 0, speedMs: 2 } };
    const pilot = new TackPlanner(angle);
    let ship = start;
    for (let tick = 0; tick < 30 * 20; tick++) {
      const cmd = pilot.sailLeg(ship, goal, light, tick * FIXED_STEP_SEC, false);
      ship = stepShip(ship, cmd, light, FIXED_STEP_SEC);
    }
    expect(ship.rowing?.phase).toBe('rowing');
    expect(ship.sails).toBe('furled');
    expect(ship.pos.z).toBeGreaterThan(30);
    const fresh = new TackPlanner(angle).sailLeg(start, goal, { ...light, wind }, 0, false);
    expect(fresh.mustTack).toBe(true);
    expect(fresh.rowing).not.toBe(true);
    pilot.propulsion = 'manual';
    const manual = pilot.sailLeg(start, goal, light, 20, false);
    expect(manual.sails).toBe('full');
    expect(manual.rowing).toBeUndefined();
  });

  it('reconsiders direct sail, tacking and rowing on the same automatic leg', () => {
    const pilot = new TackPlanner(angle);
    const ship: ShipMotionState = {
      pos: origin,
      headingRad: rad(50),
      speedMs: 0,
      yawRateRadS: 0,
      sails: 'full',
      sailFill: 1,
      grounded: false,
    };
    const goal = { x: 5000 * Math.sin(ship.headingRad), z: 5000 * Math.cos(ship.headingRad) };
    const order = (from: number, speedMs: number, now: number) =>
      pilot.sailLeg(ship, goal, { hull, wind: { fromRad: rad(from), speedMs }, loadFraction: 0 }, now, false);
    expect(order(27, 2, 0).rowing).toBe(true);
    expect(order(27, 6.38, 1).courseRad).toBeCloseTo(rad(83.3));
    expect(order(5, 6.38, 2).mustTack).toBe(true);
    expect(order(357, 6.38, 3).courseRad).toBeCloseTo(rad(50));
    expect(order(73, 6.38, 4).courseRad).toBeCloseTo(rad(16.7));
  });

  it('steers to port from south to east for a reachable waypoint', () => {
    const cmd = steerToWaypoint(origin, Math.PI, 0, { x: 1000, z: 0 }, wind, angle, arrivalRadiusM(hull, 0));
    expect(cmd.mustTack).toBe(false);
    expect(cmd.rudder).toBeLessThan(0);
  });

  it('tacks for a sailable bearing that has poorer upwind progress', () => {
    const noGo = polarNoGoHalfAngle(hull.polar);
    const bearing = rad(45);
    expect(noGo).toBeCloseTo(rad(36));
    expect(polarFactor(hull, bearing)).toBeGreaterThan(0);
    const cmd = steerToWaypoint(origin, rad(70), 0, headingToVector(bearing), wind, angle, arrivalRadiusM(hull, 0));
    expect(cmd.mustTack).toBe(true);
    expect(cmd.courseRad).toBeGreaterThan(bearing);
    expect(polarFactor(hull, cmd.courseRad) * Math.cos(cmd.courseRad)).toBeGreaterThan(
      polarFactor(hull, bearing) * Math.cos(bearing),
    );
  });

  it('wraps both close-hauled courses through north', () => {
    expect(closeHauledCourse(rad(355), rad(55), 1)).toBeCloseTo(rad(50));
    expect(closeHauledCourse(rad(5), rad(55), -1)).toBeCloseTo(rad(310));
  });

  it('reports arrival', () => {
    expect(steerToWaypoint(origin, 0, 0, { x: 10, z: 10 }, wind, angle, arrivalRadiusM(hull, 0)).arrived).toBe(true);
  });

  describe.each([0, 355])('full sail in wind from %i°', (from) => {
    it.each([0, 10, 20, 36, 45, 50])('reaches a 3 km waypoint %i° off the wind on both tacks', (offset) => {
      for (const side of [-1, 1] as const) {
        const wind = { fromRad: rad(from), speedMs: 8 };
        const target = headingToVector(wind.fromRad + rad(offset) * side);
        const waypoint = { x: target.x * 3000, z: target.z * 3000 };
        let ship: ShipMotionState = {
          pos: origin,
          headingRad: closeHauledCourse(wind.fromRad, angle, side),
          speedMs: 0,
          yawRateRadS: 0,
          sails: 'full',
          sailFill: 0,
          grounded: false,
        };
        const planner = new TackPlanner(angle);
        const conditions = { hull, wind, loadFraction: 0.5, seaState: 'breeze' as const };
        let arrived = false;
        for (let t = 0; t < 4000; t += FIXED_STEP_SEC) {
          const command = planner.steer(ship, waypoint, conditions, t);
          if (command.arrived) {
            arrived = true;
            break;
          }
          ship = stepShip(ship, { rudder: command.rudder, sails: 'full' }, conditions, FIXED_STEP_SEC);
        }
        expect(
          arrived,
          `tack ${side}: stopped ${Math.hypot(ship.pos.x - waypoint.x, ship.pos.z - waypoint.z)} m away`,
        ).toBe(true);
      }
    });
  });
});
