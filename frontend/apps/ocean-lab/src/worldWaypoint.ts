import type { Camera } from '@babylonjs/core/Cameras/camera';
import '@babylonjs/core/Culling/ray';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import {
  clamp,
  smooth,
  vectorToHeading,
  type ChartPlace,
  type FrameContext,
  type Vec2,
  type WorldQuery,
  type WorldSystem,
} from '@aos/contracts';
import { courseChevrons, type LabOcean } from '@aos/ocean';
import { onDemand } from './atlas/later';
import type { createCourseBuoy } from './courseBuoy';
import { nauticalDistance, waypointTitle } from './navigationPresentation';
import './worldWaypoint.css';

const WATER_PLANE = new Plane(0, 1, 0, 0);

/** Pick the visible ship, including its sails. The player's hull and foreground
 * coast block a hail. Probe a little either side of a finger on a small screen. */
export function pickVessel(
  scene: Scene,
  camera: Camera,
  x: number,
  y: number,
  world: WorldSystem,
  owner: (mesh: AbstractMesh) => string | undefined,
  touch: boolean,
): string | undefined {
  const offsets = touch ? [0, -9, 9] : [0, -3, 3];
  for (const offset of offsets) {
    const ray = scene.createPickingRay(x + offset, y, null, camera);
    const hit = scene.pickWithRay(ray, (mesh) => mesh.isEnabled() && mesh.isVisible && !!owner(mesh));
    if (!hit?.pickedMesh || !hit.pickedPoint) continue;
    if (world.terrainOccludes(ray.origin, hit.pickedPoint)) return;
    const id = owner(hit.pickedMesh);
    return id === 'player' ? undefined : id;
  }
}

export function pickMeanSeaLevel(
  scene: Scene,
  camera: Camera,
  x: number,
  y: number,
  world: WorldSystem,
  isShipMesh: (mesh: AbstractMesh) => boolean,
): Vec2 | 'obstructed' | null {
  const ray = scene.createPickingRay(x, y, null, camera);
  const distance = ray.intersectsPlane(WATER_PLANE);
  if (distance === null) return null;
  const water = { x: ray.origin.x + distance * ray.direction.x, y: 0, z: ray.origin.z + distance * ray.direction.z };
  if (world.terrainOccludes(ray.origin, water)) return 'obstructed';
  const hit = scene.pickWithRay(ray, (mesh) => mesh.isEnabled() && mesh.isVisible && isShipMesh(mesh));
  if (hit?.hit && hit.distance < distance) return 'obstructed';
  return { x: water.x, z: water.z };
}

/** A new course comes up over this long, and a finished one goes. */
const RISE_SEC = 0.7;
/** A mark asked for less than this from the last one is the same: a ship the captain follows, or the place as the server kept it. */
const SAME_MARK_M = 80;
/** It glides there this fast. A followed ship is plotted again every 1.5 s, and the fastest makes 51 m in that time. */
const GLIDE_SEC = 0.9;

/** Height of the plate where the course goes on past its reach. */
const FAR_PLATE_M = 12;

const MAP_ZERO: Vec2 = { x: 0, z: 0 };

/** Read-only state of the course on the water, for verification recipes. */
export interface WorldWaypointInfo {
  readonly visible: boolean;
  /** Chevrons drawn on open water. */
  readonly marks: number;
  /** Compass bearing they point along, radians clockwise from north (+z). */
  readonly bearingRad: number | null;
  /** The buoy, when the waypoint is within reach. Scene coordinates. */
  readonly ring: Vec2 | null;
  readonly label: { readonly shown: boolean; readonly text: string };
}

/** The course on the water (drawn by the sea itself), a buoy at the mark and a plate with its name. */
export class WorldWaypoint {
  /** It loads with the first course, or in a quiet moment before that. */
  private buoy: ReturnType<typeof createCourseBuoy> | undefined;
  private readonly loadBuoy = onDemand(async () => {
    const { createCourseBuoy } = await import('./courseBuoy');
    if (!this.disposed) this.buoy = createCourseBuoy(this.scene, this.ocean.sampler);
  });
  /** 0–1, so that a buoy which loaded late still comes up slowly. */
  private afloat = 0;
  private disposed = false;
  private readonly label = document.createElement('div');
  private readonly title = document.createElement('strong');
  private readonly distance = document.createElement('span');
  private readonly viewport = new Viewport(0, 0, 1, 1);
  private readonly labelPosition = new Vector3();
  private readonly screenPosition = new Vector3();
  private readonly mark = { x: 0, z: 0 };
  private readonly course = { from: { x: 0, z: 0 }, mark: this.mark, reachM: 0, strength: 0 };
  private set = false;
  /** The mark on the map: where it is asked for, and where it is drawn. */
  private readonly goal = { x: NaN, z: NaN };
  private readonly bound = { x: NaN, z: NaN };
  private drawnSec = -Infinity;

  /** `reachM` limits the course and the buoy to the visible sea around the ship. */
  constructor(
    private readonly scene: Scene,
    private readonly canvas: HTMLCanvasElement,
    private readonly world: WorldQuery,
    private readonly ocean: Pick<LabOcean, 'sampler' | 'setCourse'>,
    reachM = 6000,
  ) {
    this.course.reachM = reachM;
    this.label.className = 'world-waypoint';
    this.label.dataset.testid = 'world-waypoint';
    this.label.setAttribute('aria-hidden', 'true');
    this.label.hidden = true;
    this.label.append(this.title, this.distance);
    canvas.after(this.label);
    this.resize();
  }

  resize(): void {
    this.viewport.width = this.canvas.clientWidth;
    this.viewport.height = this.canvas.clientHeight;
  }

  /** Every frame, before the sea is updated. `ship`, `waypoint` and `places` are on the map, and `origin` is where the scene has its zero. */
  update(
    ctx: FrameContext,
    ship: Vec2,
    waypoint: Vec2 | null,
    places: ReadonlyArray<Pick<ChartPlace, 'name' | 'pos'>>,
    origin: Vec2 = MAP_ZERO,
  ): void {
    const { course, mark, goal, bound, ocean } = this;
    this.set = waypoint !== null;
    // A held clock, as in a still or a paused fixture, shows the finished course at once.
    const elapsed = ctx.timeSec - this.drawnSec;
    this.drawnSec = ctx.timeSec;
    const moving = elapsed > 0 && elapsed < 1 && !ctx.reducedMotion;
    if (waypoint && (waypoint.x !== goal.x || waypoint.z !== goal.z)) {
      if (course.strength <= 0 || !(Math.hypot(waypoint.x - goal.x, waypoint.z - goal.z) < SAME_MARK_M)) {
        course.strength = 0;
        bound.x = waypoint.x;
        bound.z = waypoint.z;
      }
      goal.x = waypoint.x;
      goal.z = waypoint.z;
      const title = waypointTitle(waypoint, places);
      if (this.title.textContent !== title) this.title.textContent = title;
    }
    const glide = moving ? 1 - Math.exp(-elapsed / GLIDE_SEC) : 1;
    bound.x += (goal.x - bound.x) * glide;
    bound.z += (goal.z - bound.z) * glide;
    mark.x = bound.x - origin.x;
    mark.z = bound.z - origin.z;
    const pos = course.from;
    pos.x = ship.x - origin.x;
    pos.z = ship.z - origin.z;
    const step = moving ? elapsed / RISE_SEC : 1;
    course.strength = clamp(course.strength + (this.set ? step : -step), 0, 1);
    if (course.strength <= 0) {
      ocean.setCourse(null);
      this.buoy?.hide();
      return;
    }
    ocean.setCourse(course);
    if (this.loadBuoy()) this.afloat = Math.min(1, this.afloat + step);
    const distance = Math.hypot(mark.x - pos.x, mark.z - pos.z);
    if (distance <= course.reachM) {
      // It grows out of the haze, and the plate comes down to it.
      const near = smooth((course.reachM - distance) / (0.12 * course.reachM));
      const shown = near * this.afloat;
      this.buoy?.update(ctx, mark, distance, course.strength * shown);
      this.labelPosition.set(mark.x, FAR_PLATE_M + ((this.buoy?.top ?? 0) - FAR_PLATE_M) * shown, mark.z);
    } else {
      this.buoy?.hide();
      const x = pos.x + ((mark.x - pos.x) / distance) * course.reachM,
        z = pos.z + ((mark.z - pos.z) / distance) * course.reachM;
      this.labelPosition.set(x, FAR_PLATE_M, z);
    }
    if (!waypoint) return;
    const range = nauticalDistance(distance);
    if (this.distance.textContent !== range) this.distance.textContent = range;
  }

  /** Whether the buoy is there and fully up, for a still picture. */
  get complete(): boolean {
    return this.afloat === 1;
  }

  inspect(): WorldWaypointInfo {
    const { from, mark, reachM } = this.course;
    const dx = mark.x - from.x,
      dz = mark.z - from.z;
    return {
      visible: this.set,
      marks: this.set
        ? courseChevrons(this.course).filter(({ x, z }) => this.world.elevationAt(x, z) < -0.5).length
        : 0,
      bearingRad: this.set ? vectorToHeading(dx, dz) : null,
      ring: this.set && Math.hypot(dx, dz) <= reachM ? { ...mark } : null,
      label: { shown: !this.label.hidden, text: `${this.title.textContent} · ${this.distance.textContent}` },
    };
  }

  /** Put the plate over its mark. No reactive state or canvas work here. */
  project(show: boolean): void {
    if (!show || !this.set) {
      this.label.hidden = true;
      return;
    }
    // The canvas can still be without a size when the game starts.
    if (this.viewport.width < 2 || this.viewport.height < 2) this.resize();
    const p = Vector3.ProjectToRef(
      this.labelPosition,
      Matrix.IdentityReadOnly,
      this.scene.getTransformMatrix(),
      this.viewport,
      this.screenPosition,
    );
    this.label.hidden =
      !Number.isFinite(p.z) ||
      p.z < 0 ||
      p.z > 1 ||
      p.x < 45 ||
      p.x > this.viewport.width - 45 ||
      p.y < 58 ||
      p.y > this.viewport.height - 65;
    if (!this.label.hidden)
      this.label.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
  }

  dispose(): void {
    this.disposed = true;
    this.ocean.setCourse(null);
    this.buoy?.dispose();
    this.label.remove();
  }
}
