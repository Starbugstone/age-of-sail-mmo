import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import '@babylonjs/core/Culling/ray';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import {
  clamp,
  vectorToHeading,
  type ChartPlace,
  type Vec2,
  type WaveSampler,
  type WorldQuery,
  type WorldSystem,
} from '@aos/contracts';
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

const MAX_MARKS = 36;
const MARK_SHAPE = [
  [0, 0.75],
  [0.85, -0.65],
  [0.4, -0.65],
  [0, 0.05],
  [-0.4, -0.65],
  [-0.85, -0.65],
] as const;
const VERTICES_PER_MARK = MARK_SHAPE.length;
const TRAIL_START_M = 25;

export interface CourseMark {
  readonly x: number;
  readonly z: number;
  readonly size: number;
}

/** Arrowheads on the direct bearing from `pos` towards `waypoint`, packed near the bow and spread
 * towards the horizon. None on dry land. `reachM` caps the trail for a waypoint beyond the visible
 * sea; `end` is where the trail stops, which anchors the label when the mark itself is out of reach. */
export function courseMarks(
  pos: Vec2,
  waypoint: Vec2,
  markerSize: number,
  isWater: (x: number, z: number) => boolean,
  reachM = Infinity,
): { marks: CourseMark[]; forward: Vec2; distance: number; end: Vec2 } {
  const dx = waypoint.x - pos.x;
  const dz = waypoint.z - pos.z;
  const distance = Math.hypot(dx, dz);
  const forward = { x: dx / (distance || 1), z: dz / (distance || 1) };
  const length = Math.max(0, Math.min(distance - markerSize * 2, reachM) - TRAIL_START_M);
  const count = Math.min(MAX_MARKS, Math.floor(length / 18));
  const marks: CourseMark[] = [];
  for (let i = 0; i < count; i++) {
    const along = TRAIL_START_M + length * ((i + 1) / (count + 1)) ** 1.65;
    const x = pos.x + forward.x * along;
    const z = pos.z + forward.z * along;
    if (isWater(x, z)) marks.push({ x, z, size: clamp(along * 0.011, 2.5, 28) });
  }
  const tail = Math.min(distance, TRAIL_START_M + length);
  return { marks, forward, distance, end: { x: pos.x + forward.x * tail, z: pos.z + forward.z * tail } };
}

/** Read-only state of the in-world course arrows, for verification recipes. */
export interface WorldWaypointInfo {
  readonly visible: boolean;
  readonly marks: number;
  /** Compass bearing the arrows point along, radians clockwise from north (+z). */
  readonly bearingRad: number | null;
  /** The ring, when the waypoint is within reach. Scene coordinates. */
  readonly ring: Vec2 | null;
  readonly label: { readonly shown: boolean; readonly text: string };
}

/** One reusable mesh for the direct bearing, one marker, and a projected DOM label. */
export class WorldWaypoint {
  private readonly route: Mesh;
  private readonly ring: Mesh;
  private readonly material: StandardMaterial;
  private readonly label = document.createElement('div');
  private readonly title = document.createElement('strong');
  private readonly distance = document.createElement('span');
  private readonly positions = new Float32Array(MAX_MARKS * VERTICES_PER_MARK * 3);
  private readonly viewport = new Viewport(0, 0, 1, 1);
  private readonly labelPosition = new Vector3();
  private readonly screenPosition = new Vector3();
  private markCount = 0;
  private bearingRad: number | null = null;

  /** `reachM` limits the arrow trail and the ring to the visible sea around the ship. */
  constructor(
    private readonly scene: Scene,
    canvas: HTMLCanvasElement,
    private readonly world: WorldQuery,
    private readonly sampler: WaveSampler,
    private readonly reachM = Infinity,
  ) {
    this.material = new StandardMaterial('navigation-aid', scene);
    this.material.disableLighting = true;
    this.material.emissiveColor = Color3.FromHexString('#FFCC78');
    this.material.backFaceCulling = false;
    this.material.fogEnabled = false;

    this.route = new Mesh('waypoint-course-chevrons', scene);
    this.route.isPickable = false;
    this.route.alwaysSelectAsActiveMesh = true;
    this.route.material = this.material;
    this.route.setVerticesData(VertexBuffer.PositionKind, this.positions, true);
    this.route.setIndices(
      Array.from({ length: MAX_MARKS }, (_, i) => {
        const a = i * VERTICES_PER_MARK;
        return [a, a + 1, a + 2, a, a + 2, a + 3, a, a + 3, a + 4, a, a + 4, a + 5];
      }).flat(),
    );
    this.ring = CreateTorus('waypoint-ring', { diameter: 2, thickness: 0.18, tessellation: 24 }, scene);
    this.ring.isPickable = false;
    this.ring.material = this.material;
    this.route.setEnabled(false);
    this.ring.setEnabled(false);

    this.label.className = 'world-waypoint';
    this.label.dataset.testid = 'world-waypoint';
    this.label.setAttribute('aria-hidden', 'true');
    this.label.hidden = true;
    this.label.append(this.title, this.distance);
    canvas.after(this.label);
    this.resize(canvas);
  }

  resize(canvas: HTMLCanvasElement): void {
    this.viewport.width = canvas.clientWidth;
    this.viewport.height = canvas.clientHeight;
  }

  /** Refresh route geometry and label text at HUD rate. Positions are scene coordinates. */
  update(
    pos: Vec2,
    waypoint: Vec2 | null,
    timeSec: number,
    places: ReadonlyArray<Pick<ChartPlace, 'name' | 'pos'>>,
  ): void {
    this.route.setEnabled(waypoint !== null);
    this.ring.setEnabled(waypoint !== null);
    if (!waypoint) {
      this.markCount = 0;
      this.bearingRad = null;
      return;
    }

    const direct = Math.hypot(waypoint.x - pos.x, waypoint.z - pos.z);
    const markerSize = clamp(direct * 0.008, 1.8, 24);
    const { marks, forward, distance, end } = courseMarks(
      pos,
      waypoint,
      markerSize,
      (x, z) => this.world.elevationAt(x, z) < -0.5,
      this.reachM,
    );
    const inReach = distance <= this.reachM;
    this.ring.setEnabled(inReach);
    const markerY = this.sampler.sample(waypoint.x, waypoint.z, timeSec).height + 0.7;
    this.ring.position.set(waypoint.x, markerY, waypoint.z);
    this.ring.scaling.set(markerSize, 1, markerSize);
    if (inReach) this.labelPosition.set(waypoint.x, markerY + markerSize * 0.8, waypoint.z);
    else this.labelPosition.set(end.x, this.sampler.sample(end.x, end.z, timeSec).height + 12, end.z);
    const title = waypointTitle(waypoint, places);
    const range = nauticalDistance(distance);
    if (this.title.textContent !== title) this.title.textContent = title;
    if (this.distance.textContent !== range) this.distance.textContent = range;

    this.positions.fill(0);
    marks.forEach((m, i) =>
      this.writeMark(i, m.x, this.sampler.sample(m.x, m.z, timeSec).height + 0.8, m.z, forward.x, forward.z, m.size),
    );
    this.markCount = marks.length;
    this.bearingRad = vectorToHeading(forward.x, forward.z);
    this.route.updateVerticesData(VertexBuffer.PositionKind, this.positions);
  }

  inspect(): WorldWaypointInfo {
    const visible = this.route.isEnabled();
    return {
      visible,
      marks: visible ? this.markCount : 0,
      bearingRad: visible ? this.bearingRad : null,
      ring: this.ring.isEnabled() ? { x: this.ring.position.x, z: this.ring.position.z } : null,
      label: { shown: !this.label.hidden, text: `${this.title.textContent} · ${this.distance.textContent}` },
    };
  }

  private writeMark(i: number, x: number, y: number, z: number, fx: number, fz: number, size: number): void {
    let at = i * VERTICES_PER_MARK * 3;
    // Local right is (forward.z, -forward.x). Arms form a concave arrowhead.
    for (const [right, forward] of MARK_SHAPE) {
      this.positions[at++] = x + (fz * right + fx * forward) * size;
      this.positions[at++] = y;
      this.positions[at++] = z + (-fx * right + fz * forward) * size;
    }
  }

  /** Project only the badge during camera motion. No reactive state or canvas work here. */
  project(show: boolean): void {
    if (!show || !this.route.isEnabled()) {
      this.label.hidden = true;
      return;
    }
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
    if (!this.label.hidden) this.label.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) translate(-50%, -100%)`;
  }

  dispose(): void {
    this.route.dispose();
    this.ring.dispose();
    this.material.dispose();
    this.label.remove();
  }
}
