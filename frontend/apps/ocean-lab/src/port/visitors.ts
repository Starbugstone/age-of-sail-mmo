import { Ray } from '@babylonjs/core/Culling/ray';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { Scene } from '@babylonjs/core/scene';
import { angleDelta, type QualityPreset, type Vec2 } from '@aos/contracts';
import type { RosterEntry } from '@aos/net-sync';
import { readLook } from './appearance';
import { createCaptain } from './captain';
import { validPortPosition, type StreetPlan } from './paths';
import { Walk } from './walk';

const gap = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.z - q.z);

// Players often spawn at precisely the same berth or stand at the same stall.
// Spread overlapping figures for display only. Never feed an offset into sync.
export function displayPoint(p: Vec2, occupied: Vec2[], streets?: StreetPlan): Vec2 {
  if (occupied.every((other) => gap(other, p) > 0.7)) return p;
  for (const z of [0, 1, -1, 2, -2])
    for (const x of [1, -1, 0, 2, -2]) {
      const q = { x: p.x + x, z: p.z + z };
      if (validPortPosition(q, streets) && occupied.every((other) => gap(other, q) > 0.7)) return q;
    }
  return p;
}

type Slot = {
  id?: number;
  model?: Awaited<ReturnType<typeof createCaptain>>;
  label: HTMLSpanElement;
  walk: Walk;
  goal: Vec2;
  heading: number;
  look: ReturnType<typeof readLook>;
  occluded: boolean;
  checkAt: number;
};

export function createVisitors(
  scene: Scene,
  shadows: ShadowGenerator,
  layer: HTMLElement,
  quality: QualityPreset,
  streets?: StreetPlan,
) {
  const limit = quality === 'low' ? 4 : quality === 'medium' ? 6 : 10;
  const pool: Slot[] = [];
  let last: readonly RosterEntry[] | undefined;
  let received = 0;
  const viewport = new Viewport(0, 0, 1, 1);
  const point = new Vector3(),
    screen = new Vector3();
  const ray = new Ray(new Vector3(), new Vector3());

  function allocate(p: Vec2) {
    const label = document.createElement('span');
    label.hidden = true;
    layer.append(label);
    const slot: Slot = {
      label,
      walk: new Walk(p, streets),
      goal: p,
      heading: 0,
      look: readLook(null),
      occluded: false,
      checkAt: 0,
    };
    pool.push(slot);
    void createCaptain(scene)
      .then((model) => {
        if (scene.isDisposed) return;
        slot.model = model;
        model.root.setEnabled(false);
        model.dress(slot.look);
        model.illuminate(false, 0);
        if (quality !== 'low') for (const mesh of model.root.getChildMeshes()) shadows.addShadowCaster(mesh, false);
      })
      .catch((error: unknown) => {
        if (!scene.isDisposed) console.warn('Visiting captain unavailable', error);
      });
    return slot;
  }
  function refresh(entries: readonly RosterEntry[], owner: Vec2) {
    const nearest = entries
      .filter((e) => e.town && validPortPosition(e.town, streets))
      .sort((a, b) => gap(a.town!, owner) - gap(b.town!, owner) || a.actorId - b.actorId)
      .slice(0, limit);
    const occupied = [owner];
    for (const slot of pool)
      if (!nearest.some((e) => e.actorId === slot.id)) {
        delete slot.id;
        slot.label.hidden = true;
        slot.label.removeAttribute('data-actor-id');
        slot.model?.root.setEnabled(false);
      }
    for (const entry of nearest) {
      const pose = entry.town!;
      const goal = displayPoint(pose, occupied, streets);
      occupied.push(goal);
      const slot = pool.find((s) => s.id === entry.actorId) ?? pool.find((s) => s.id === undefined) ?? allocate(goal);
      if (slot.id !== entry.actorId) {
        slot.walk = new Walk(goal, streets);
        slot.walk.heading = pose.heading;
        slot.checkAt = 0;
      } else if (gap(slot.goal, goal) > 0.001) slot.walk.walkTo(goal);
      slot.goal = goal;
      slot.heading = pose.heading;
      slot.id = entry.actorId;
      slot.look = readLook(pose.look);
      slot.model?.dress(slot.look);
      slot.label.textContent = entry.name + (entry.kind === 'guest' ? ' · Guest' : '');
      slot.label.dataset.actorId = String(entry.actorId);
    }
  }
  return {
    update(entries: readonly RosterEntry[] | undefined, owner: Vec2, dt: number, reduced: boolean, editing: boolean) {
      const now = performance.now();
      if (last !== entries) {
        last = entries;
        received = now;
        refresh(entries ?? [], owner);
      }
      for (const slot of pool) {
        if (!slot.model || !slot.id) continue;
        const show = !editing && now - received < 15000;
        slot.model.root.setEnabled(show);
        if (!show) {
          slot.label.hidden = true;
          continue;
        }
        const walk = slot.walk;
        let remaining = dt;
        do {
          const step = Math.min(remaining, 0.1);
          walk.step(step, 0);
          remaining -= step;
        } while (remaining > 1e-6 && walk.route.length);
        if (!walk.route.length) walk.heading += angleDelta(walk.heading, slot.heading) * (1 - Math.exp(-dt * 12));
        slot.model.root.position.set(walk.p.x, 0, walk.p.z);
        slot.model.root.rotation.y = walk.heading;
        slot.model.update(dt, walk.speed, reduced);
      }
    },
    project() {
      viewport.width = layer.clientWidth;
      viewport.height = layer.clientHeight;
      const now = performance.now();
      for (const slot of pool) {
        if (!slot.id || !slot.model?.root.isEnabled()) continue;
        point.set(slot.walk.p.x, 2.1, slot.walk.p.z);
        Vector3.ProjectToRef(point, Matrix.IdentityReadOnly, scene.getTransformMatrix(), viewport, screen);
        if (now >= slot.checkAt) {
          slot.checkAt = now + 200;
          ray.origin.copyFrom(scene.activeCamera!.position);
          point.subtractToRef(ray.origin, ray.direction);
          ray.length = ray.direction.length();
          ray.direction.normalize();
          slot.occluded = !!scene.pickWithRay(ray, (m) => m.name === 'Velastra • old town')?.hit;
        }
        slot.label.hidden =
          slot.occluded ||
          screen.z <= 0 ||
          screen.z >= 1 ||
          screen.x < 0 ||
          screen.x > viewport.width ||
          screen.y < 20 ||
          screen.y > viewport.height;
        slot.label.style.transform = `translate3d(${screen.x}px,${screen.y}px,0) translate(-50%,-100%)`;
      }
    },
  };
}
