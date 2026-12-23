import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec2 } from '@aos/contracts';
import type { Attack } from './battle';
import './cue.css';

const names: Record<Attack, string> = { slam: 'Slam', grab: 'Grab', dive: 'Dive' };

export interface Bearing {
  /** Screen pixels from the top left. */
  x: number;
  y: number;
  /** Clockwise from straight up. */
  angle: number;
}

/** Where on the edge of the view to point at something out of sight. Undefined
 * while it is on screen. `at` is in camera space: right, up, ahead. */
export function edgeBearing(at: Vector3, fov: number, width: number, height: number): Bearing | undefined {
  const scale = height / 2 / Math.tan(fov / 2);
  // The status sits along the top and the helm along the bottom.
  const inset = { x: Math.min(76, width * 0.17), top: Math.min(150, height * 0.2), foot: Math.min(230, height * 0.3) };
  const ahead = Math.max(at.z, 0.1);
  const x = (at.x / ahead) * scale,
    y = (-at.y / ahead) * scale;
  if (at.z > 0.1 && Math.abs(x) < width / 2 - 12 && Math.abs(y) < height / 2 - 12) return;
  // Behind the camera, only the side it lies on means anything.
  const dx = at.z > 0.1 ? x : at.x,
    dy = at.z > 0.1 ? y : Math.abs(at.x) * 0.25 + 0.01;
  const across = width / 2 - inset.x;
  const down = height / 2 - (dy < 0 ? inset.top : inset.foot);
  const k = Math.min(across / Math.max(1e-6, Math.abs(dx)), down / Math.max(1e-6, Math.abs(dy)));
  return { x: width / 2 + dx * k, y: height / 2 + dy * k, angle: Math.atan2(dx, -dy) };
}

/** A small arrow for a strike that is out of view, with its name in words. */
export function createCue(scene: Scene) {
  const canvas = scene.getEngine().getRenderingCanvas();
  if (!canvas?.after) return;
  const el = document.createElement('div');
  el.className = 'strike-cue';
  el.hidden = true;
  // The status line announces the strike. This only shows its bearing.
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<svg viewBox="0 0 20 20"><path d="M10 2 17 17 10 13 3 17Z"/></svg><span></span>';
  canvas.after(el);
  const arrow = el.querySelector('svg')!;
  const label = el.querySelector('span')!;
  const at = new Vector3();
  return {
    update(camera: ArcRotateCamera, threat: Vec2 | undefined, kind: Attack, origin: Vec2) {
      let to: Bearing | undefined;
      if (threat) {
        at.set(threat.x - origin.x, 0, threat.z - origin.z);
        Vector3.TransformCoordinatesToRef(at, camera.getViewMatrix(true), at);
        to = edgeBearing(at, camera.fov, innerWidth, innerHeight);
      }
      if (el.hidden !== !to) el.hidden = !to;
      if (!to) return;
      if (label.textContent !== names[kind]) label.textContent = names[kind];
      el.style.transform = `translate(${Math.round(to.x)}px, ${Math.round(to.y)}px) translate(-50%, -50%)`;
      arrow.style.transform = `rotate(${to.angle.toFixed(2)}rad)`;
    },
    dispose: () => el.remove(),
  };
}
