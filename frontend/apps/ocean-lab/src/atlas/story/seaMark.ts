import type { Scene } from '@babylonjs/core/scene';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { Vec2 } from '@aos/contracts';
import './seaMark.css';

const REACH_M = 4000;
export interface Marked {
  readonly at?: Vec2;
  readonly title: string;
}

/** A wax seal over the water where a story waits. One DOM node, no draw call. */
export class SeaMark {
  private readonly label = document.createElement('div');
  private readonly viewport = new Viewport(0, 0, 1, 1);
  private readonly point = new Vector3();

  constructor(
    private readonly scene: Scene,
    private readonly canvas: HTMLCanvasElement,
  ) {
    this.label.className = 'sea-mark';
    this.label.hidden = true;
    this.label.setAttribute('aria-hidden', 'true');
    canvas.after(this.label);
  }

  project(mark: Marked | undefined, pos: Vec2, origin: Vec2) {
    const away = mark?.at ? Math.hypot(mark.at.x - pos.x, mark.at.z - pos.z) : Infinity;
    if (!mark?.at || away > REACH_M) return this.hide();
    this.viewport.width = this.canvas.clientWidth;
    this.viewport.height = this.canvas.clientHeight;
    this.point.set(mark.at.x - origin.x, 7, mark.at.z - origin.z);
    const { x, y, z } = Vector3.ProjectToRef(
      this.point,
      Matrix.IdentityReadOnly,
      this.scene.getTransformMatrix(),
      this.viewport,
      this.point,
    );
    if (!(z >= 0 && z <= 1 && x > 12 && x < this.viewport.width - 12 && y > 40)) return this.hide();
    if (this.label.textContent !== mark.title) this.label.textContent = mark.title;
    this.label.hidden = false;
    this.label.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
  }
  hide() {
    if (!this.label.hidden) this.label.hidden = true;
  }
  dispose() {
    this.label.remove();
  }
}
