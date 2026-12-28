import type { Scene } from '@babylonjs/core/scene';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { Vec2 } from '@aos/contracts';
import { portRange } from '../portSearch';
import { questSign, type QuestMark } from '../quest/questMark';
import '../quest/questMark.css';
import './seaMark.css';

const REACH_M = 4000;
export interface Marked {
  readonly at?: Vec2;
  readonly title: string;
  /** The encounter, to hang the sign clear of its scene. */
  readonly id?: string;
  readonly mark: QuestMark;
}

/** Room for the sign and its words when a mast close by reaches out of the picture. */
const TOP_PX = 76;
/** The sign over whoever waits on the water or on the quay. One DOM label, no draw call. The card beside the helm says the same. */
export class SeaMark {
  private readonly label = document.createElement('div');
  private readonly sign = document.createElement('span');
  private readonly name = document.createElement('strong');
  private readonly range = document.createElement('small');
  private readonly viewport = new Viewport(0, 0, 1, 1);
  private readonly point = new Vector3();
  /** Half the width of the words, to keep them inside the picture. */
  private halfPx = 0;

  constructor(
    private readonly scene: Scene,
    private readonly canvas: HTMLCanvasElement,
  ) {
    this.label.className = 'sea-mark';
    this.label.hidden = true;
    this.label.setAttribute('aria-hidden', 'true');
    this.sign.className = 'quest-mark';
    this.label.append(this.sign, this.name, this.range);
    canvas.after(this.label);
    this.resize();
  }

  resize() {
    this.viewport.width = this.canvas.clientWidth;
    this.viewport.height = this.canvas.clientHeight;
    this.halfPx = 0;
  }

  /** Whether the sign can be seen. */
  project(mark: Marked | undefined, pos: Vec2, origin: Vec2, heightM = 7): boolean {
    const away = mark?.at ? Math.hypot(mark.at.x - pos.x, mark.at.z - pos.z) : Infinity;
    if (!mark?.at || away > REACH_M) return this.hide();
    if (this.viewport.width < 2 || this.viewport.height < 2) this.resize();
    this.point.set(mark.at.x - origin.x, heightM, mark.at.z - origin.z);
    const { x, y, z } = Vector3.ProjectToRef(
      this.point,
      Matrix.IdentityReadOnly,
      this.scene.getTransformMatrix(),
      this.viewport,
      this.point,
    );
    if (!(z >= 0 && z <= 1 && x > 12 && x < this.viewport.width - 12 && y < this.viewport.height)) return this.hide();
    const range = away > 60 ? portRange(away) : '';
    if (this.sign.textContent !== questSign[mark.mark]) this.sign.textContent = questSign[mark.mark];
    if (this.name.textContent !== mark.title) {
      this.name.textContent = mark.title;
      this.halfPx = 0;
    }
    if (this.range.textContent !== range) this.range.textContent = range;
    this.label.hidden = false;
    // Measured only when the words or the picture change: it makes the browser lay out the page.
    this.halfPx ||= this.label.offsetWidth / 2 + 6;
    const inside = Math.max(this.halfPx, Math.min(this.viewport.width - this.halfPx, x));
    this.label.style.transform = `translate3d(${inside.toFixed(1)}px, ${Math.max(TOP_PX, y).toFixed(1)}px, 0) translate(-50%, -100%)`;
    return true;
  }
  hide(): false {
    if (!this.label.hidden) this.label.hidden = true;
    return false;
  }
  dispose() {
    this.label.remove();
  }
}
