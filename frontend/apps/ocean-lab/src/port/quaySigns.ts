import { Ray } from '@babylonjs/core/Culling/ray';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Meeting } from './meetings';
import type { createPeople } from './people';

type Waiting = Awaited<ReturnType<typeof createPeople>>['waiting'];
interface Label {
  meeting: Meeting;
  el: HTMLElement;
  mesh: Mesh;
  screen: Vector3;
}

/** Vue keeps the buttons keyed by the errand, Babylon keeps their models for just as long. */
export function quaySigns(scene: Scene, canvas: HTMLCanvasElement, layer: HTMLElement, waiting: Waiting) {
  const cast = new Map<string, ReturnType<Waiting>>();
  const viewport = new Viewport(0, 0, 1, 1);
  const last = Matrix.Zero();
  const point = new Vector3();
  const ray = new Ray(new Vector3(), new Vector3());
  let labels: Label[] = [];
  let fill: DirectionalLight | undefined;
  function show(meetings: readonly Meeting[]) {
    for (const [key, figure] of cast) {
      if (meetings.some((m) => m.giver.key === key)) continue;
      figure.dispose();
      cast.delete(key);
    }
    labels = meetings.map((meeting, i) => {
      const key = meeting.giver.key;
      if (!cast.has(key)) cast.set(key, waiting(meeting));
      const { mesh } = cast.get(key)!;
      const el = layer.children[i] as HTMLElement;
      el.dataset.figure = mesh.name;
      return { meeting, el, mesh, screen: new Vector3() };
    });
    // The quay lamps face the houses. A little warm fill on the seaward side keeps faces legible.
    if (!labels.length) {
      fill?.dispose();
      fill = undefined;
    } else {
      if (!fill) {
        fill = new DirectionalLight('Gangway fill', new Vector3(0.35, -0.46, 1).normalize(), scene);
        fill.renderPriority = 1;
        fill.diffuse.set(1, 0.82, 0.6);
        fill.intensity = 0.34;
        fill.specular.setAll(0);
      }
      fill.includedOnlyMeshes = labels.map((l) => l.mesh);
    }
    last.setAll(0);
  }
  function pick(x: number, y: number) {
    if (!labels.length) return;
    const hit = scene.pick(
      x,
      y,
      (mesh) => mesh.name === 'Velastra • old town' || (mesh.isVisible && labels.some((l) => l.mesh === mesh)),
    );
    return labels.find((l) => l.mesh === hit?.pickedMesh)?.meeting;
  }
  function project() {
    const view = scene.getTransformMatrix();
    if (view.equals(last) && viewport.width === canvas.clientWidth && viewport.height === canvas.clientHeight) return;
    last.copyFrom(view);
    viewport.width = canvas.clientWidth;
    viewport.height = canvas.clientHeight;
    ray.origin.copyFrom(scene.activeCamera!.position);
    for (const [i, { mesh, el, screen }] of labels.entries()) {
      point.copyFrom(mesh.position);
      point.y = 1.93 * mesh.scaling.y;
      Vector3.ProjectToRef(point, Matrix.IdentityReadOnly, view, viewport, screen);
      const { x, y, z } = screen;
      el.hidden =
        !mesh.isVisible || !(z > 0 && z < 1 && x > 12 && x < viewport.width - 12 && y > 60 && y < viewport.height - 90);
      if (el.hidden) continue;
      point.subtractToRef(ray.origin, ray.direction);
      ray.length = ray.direction.length();
      ray.direction.normalize();
      el.hidden =
        ray.length > 24 ||
        !!scene.pickWithRay(ray, (m) => m.name === 'Velastra • old town')?.hit ||
        labels.some((b, j) => j < i && !b.el.hidden && Math.abs(b.screen.x - x) < 110 && Math.abs(b.screen.y - y) < 58);
      if (!el.hidden) {
        const left = Math.min(viewport.width - 73, Math.max(73, x));
        el.style.transform = `translate3d(${left}px,${y}px,0) translate(-50%, -100%)`;
      }
    }
  }
  return { show, pick, project };
}
