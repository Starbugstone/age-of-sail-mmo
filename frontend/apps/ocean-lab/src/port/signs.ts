import { Ray } from '@babylonjs/core/Culling/ray';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { Scene } from '@babylonjs/core/scene';
import { stops, type Stop } from './paths';

/** Pointer shortcuts over the actual doors. The destination bar is always keyboard accessible. */
export function projectSigns(
  scene: Scene,
  canvas: HTMLCanvasElement,
  signs: HTMLElement,
  destinations: readonly Stop[] = stops,
) {
  const badges = destinations.map((stop, i) => ({
    point: new Vector3(
      stop.id === 'board' || stop.id === 'chapel' ? stop.x : stop.x + 0.74,
      stop.id === 'board' ? 1.4 : 2.08,
      stop.id === 'board' ? -4.8 : stop.z,
    ),
    el: signs.children[i] as HTMLElement,
    screen: new Vector3(),
  }));
  const ray = new Ray(new Vector3(), new Vector3());
  const viewport = new Viewport(0, 0, 1, 1);
  const last = Matrix.Zero();
  return () => {
    const view = scene.getTransformMatrix();
    if (view.equals(last) && viewport.width === canvas.clientWidth && viewport.height === canvas.clientHeight) return;
    last.copyFrom(view);
    viewport.width = canvas.clientWidth;
    viewport.height = canvas.clientHeight;
    ray.origin.copyFrom(scene.activeCamera!.position);
    for (const [i, { point, el, screen }] of badges.entries()) {
      Vector3.ProjectToRef(point, Matrix.IdentityReadOnly, view, viewport, screen);
      const { x, y, z } = screen;
      el.hidden =
        (Math.abs(x - viewport.width * 0.5) < 70 && y > viewport.height * 0.34) ||
        !(z > 0 && z < 1 && x > 53 && x < viewport.width - 53 && y > 106 && y < viewport.height - 126);
      if (el.hidden) continue;
      point.subtractToRef(ray.origin, ray.direction);
      ray.length = ray.direction.length();
      ray.direction.normalize();
      el.hidden =
        ray.length > 19 ||
        !!scene.pickWithRay(ray, (m) => m.name === 'Velastra • old town')?.hit ||
        badges.some((b, j) => j < i && !b.el.hidden && Math.abs(b.screen.x - x) < 112 && Math.abs(b.screen.y - y) < 40);
      if (!el.hidden) el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%, -100%)`;
    }
  };
}
