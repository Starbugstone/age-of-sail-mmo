import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { FrameContext, Vec2, WorldQuery } from '@aos/contracts';
import type { CourseLight } from '@aos/ocean';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorldWaypoint } from './worldWaypoint';

vi.mock('./worldWaypoint.css', () => ({}));

const element = () => ({
  className: '',
  textContent: '',
  dataset: {},
  style: {},
  hidden: false,
  setAttribute() {},
  append() {},
  remove() {},
});
const ORIGIN = { x: 400_000, z: -90_000 };
const VENICE = { name: 'Venice', pos: { x: 401_000, z: -89_500 } };
const SHIP = { x: 400_200, z: -90_100 };

describe('the course to a mark', () => {
  let engine: NullEngine, scene: Scene, waypoint: WorldWaypoint, shown: CourseLight | null, timeSec: number;

  beforeEach(() => {
    vi.stubGlobal('document', { createElement: element });
    engine = new NullEngine();
    shown = null;
    timeSec = 100;
    scene = new Scene(engine);
    waypoint = new WorldWaypoint(
      scene,
      { clientWidth: 800, clientHeight: 600, after() {} } as unknown as HTMLCanvasElement,
      { elevationAt: () => -40 } as unknown as WorldQuery,
      {
        sampler: { sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) },
        setCourse: (course) => (shown = course),
      },
      1500,
    );
  });
  afterEach(() => {
    waypoint.dispose();
    vi.unstubAllGlobals();
    engine.dispose();
  });

  const sail = (mark: Vec2 | null, seconds: number, reducedMotion = false) => {
    for (let t = 0; t < seconds; t += 0.05) {
      timeSec += 0.05;
      waypoint.update({ timeSec, dtSec: 0.05, reducedMotion } as FrameContext, SHIP, mark, [VENICE], ORIGIN);
    }
  };

  it('names the port on the map and stands in the scene', () => {
    sail(VENICE.pos, 1);
    const { label, ring } = waypoint.inspect();
    expect(label.text).toMatch(/^Venice · /);
    expect(ring!.x).toBeCloseTo(1000, 6);
    expect(ring!.z).toBeCloseTo(500, 6);
    sail({ x: 400_900, z: -90_900 }, 1);
    expect(waypoint.inspect().label.text).toMatch(/^Waypoint · /);
  });

  it('comes up over a moment, and again for another mark', () => {
    sail(null, 0.1);
    sail(VENICE.pos, 0.2);
    expect(shown!.strength).toBeLessThan(0.6);
    sail(VENICE.pos, 1);
    expect(shown!.strength).toBe(1);
    sail({ x: 400_900, z: -90_900 }, 0.05);
    expect(shown!.strength).toBeLessThan(0.1);
    sail(null, 1);
    expect(shown).toBeNull();
  });

  it('glides with a ship that the captain follows and never fades', () => {
    let mark = { x: 400_700, z: -90_100 };
    sail(mark, 2);
    let x = shown!.mark.x;
    for (let leg = 0; leg < 6; leg++) {
      mark = { x: mark.x + 51, z: mark.z };
      for (let i = 0; i < 30; i++) {
        sail(mark, 0.05);
        expect(shown!.strength).toBe(1);
        expect(shown!.mark.x - x).toBeGreaterThanOrEqual(0);
        expect(shown!.mark.x - x).toBeLessThan(4);
        x = shown!.mark.x;
      }
    }
    expect(mark.x - ORIGIN.x - x).toBeLessThan(20);
  });

  it('begins at its own place after another course nearby was taken up', () => {
    sail({ x: 400_700, z: -90_100 }, 1);
    sail(null, 1);
    sail({ x: 400_740, z: -90_100 }, 0.05);
    expect(shown!.mark.x).toBeCloseTo(740, 6);
  });

  it('raises the buoy slowly when it loads after the course is up', async () => {
    const buoy = () => scene.getTransformNodeByName('waypoint buoy');
    sail(VENICE.pos, 1);
    expect(buoy()).toBeNull();
    await vi.waitFor(() => expect(buoy()).not.toBeNull());
    sail(VENICE.pos, 0.1);
    expect(waypoint.complete).toBe(false);
    const first = buoy()!.scaling.y;
    sail(VENICE.pos, 1);
    expect(waypoint.complete).toBe(true);
    expect(buoy()!.scaling.y).toBeGreaterThan(2 * first);
  });

  it('is there at once with reduced motion', () => {
    sail(null, 0.1);
    sail(VENICE.pos, 0.05, true);
    expect(shown!.strength).toBe(1);
  });
});
