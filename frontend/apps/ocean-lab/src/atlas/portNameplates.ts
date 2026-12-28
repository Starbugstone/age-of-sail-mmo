import type { Scene } from '@babylonjs/core/scene';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { Vec2 } from '@aos/contracts';
import { rangeOpacity } from '../multiplayer/nameplates';
import { distance, ports } from './geography';
import { pointOfInterestLabels, pointsOfInterest } from './pointsOfInterest';
import { questSign, questWord, type QuestMark } from './quest/questMark';
import './quest/questMark.css';
import { landmarks } from './town';
import './portNameplates.css';

// Stay inside the waterfront's 2,300 m draw distance, including the 80 m between coast updates.
export const PORT_NAMES = { fadeStartM: 1500, fadeEndM: 2200, maxLabels: 4, marginPx: 6 };
const HUD_MARKS =
  '.sea-mark:not([hidden]), .mp-captain-label:not([hidden]), .mp-badge, .world-waypoint:not([hidden]), .sailing .plaque, .sailing .conditions, .sailing .menu-button, .sailing .eye-toggle, .sailing .quick-action, .guest-strip';

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
type Size = Pick<DOMRect, 'width' | 'height'>;
type Port = Pick<(typeof ports)[number], 'x' | 'z' | 'headingRad'> & {
  town: { id: string; name: string };
  /** What a named place that is no port is, and how high its name stands. */
  kind?: string;
  topM?: number;
};
/** Milliseconds between looks at where the HUD stands. Each look makes the browser lay out the page. */
const LOOK_MS = 150;
type Mark = {
  label: HTMLDivElement;
  size: Size;
  what?: HTMLElement;
  text?: string;
  /** The sign of somebody who waits in this town. */
  sign?: HTMLElement;
  wanted?: QuestMark;
  screen: Vector3;
  landmark?: AbstractMesh | null;
};

/** Lights, forts and ruins are named like ports, a size smaller. A town's own landmark goes by the town's name. */
const places: Port[] = [
  ...ports,
  ...pointsOfInterest
    .filter((p) => p.form !== 'landmark')
    .map((p) => ({
      ...p.pos,
      headingRad: 0,
      town: { id: p.id, name: p.name },
      kind: pointOfInterestLabels[p.kind],
      topM: p.kind === 'lighthouse' || p.kind === 'watchtower' ? p.size + 8 : 30,
    })),
];

function signFor(mark: QuestMark) {
  const sign = document.createElement('span');
  sign.className = 'quest-mark';
  sign.setAttribute('role', 'img');
  sign.setAttribute('aria-label', questWord[mark]);
  sign.textContent = questSign[mark];
  return sign;
}

/** Look 35 m inland from the rendered quay. A gazetteer centre can be kilometres from the waterfront. */
export function projectPort(port: Port, origin: Vec2, transform: Matrix, viewport: Viewport, screen: Vector3) {
  screen.set(
    port.x - origin.x + 35 * Math.sin(port.headingRad),
    port.topM ?? 34,
    port.z - origin.z + 35 * Math.cos(port.headingRad),
  );
  Vector3.ProjectToRef(screen, Matrix.IdentityReadOnly, transform, viewport, screen);
  const { x, y, z } = screen;
  return z >= 0 && z <= 1 && x >= 0 && x <= viewport.width && y >= 0 && y <= viewport.height;
}

function overlaps(a: Box, b: Box) {
  const gap = PORT_NAMES.marginPx;
  return a.left < b.right + gap && a.right > b.left - gap && a.top < b.bottom + gap && a.bottom > b.top - gap;
}

/** Use the loaded landmark's real scale, seat and orientation, including after a camera orbit. */
function skyline(mesh: AbstractMesh, transform: Matrix, viewport: Viewport, point: Vector3): Box | null {
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const corner of mesh.getBoundingInfo().boundingBox.vectorsWorld) {
    Vector3.ProjectToRef(corner, Matrix.IdentityReadOnly, transform, viewport, point);
    if (point.z < 0 || point.z > 1) return null;
    box.left = Math.min(box.left, point.x);
    box.right = Math.max(box.right, point.x);
    box.top = Math.min(box.top, point.y);
    box.bottom = Math.max(box.bottom, point.y);
  }
  return box;
}

/** Place the name above the skyline, or beside it when there is no headroom. */
export function portLabelBox(
  anchor: Vector3,
  size: Size,
  viewport: Size,
  occupied: readonly Box[],
  tower?: Box | null,
): Box | null {
  const gap = PORT_NAMES.marginPx;
  if (size.width > viewport.width - 2 * gap) return null;
  const centre = Math.max(gap, Math.min(viewport.width - size.width - gap, Math.round(anchor.x - size.width / 2)));
  const base = Math.round(anchor.y) - gap;
  const place = (left: number, start: number) => {
    if (left < gap || left + size.width > viewport.width - gap) return null;
    let bottom = start;
    while (bottom >= start - 2 * (size.height + gap)) {
      const box = { top: bottom - size.height, bottom, left, right: left + size.width };
      if (box.top < gap) return null;
      const blocker = occupied.find((b) => overlaps(box, b));
      if (!blocker) return box;
      bottom = Math.floor(blocker.top - gap);
    }
    return null;
  };
  if (tower && centre < tower.right + gap && centre + size.width > tower.left - gap) {
    const above = place(centre, Math.min(base, Math.floor(tower.top) - gap - 5));
    if (above) return above;
    const right = Math.ceil(tower.right) + gap;
    const left = Math.floor(tower.left) - size.width - gap;
    return anchor.x >= (tower.left + tower.right) / 2
      ? (place(right, base) ?? place(left, base))
      : (place(left, base) ?? place(right, base));
  }
  return place(centre, base);
}

/** A non-live list of ports and named places in view. Only nearby waterfronts have a DOM node. */
export class PortNameplates {
  private readonly layer = document.createElement('div');
  private readonly viewport = new Viewport(0, 0, 1, 1);
  private readonly labels = new Map<Port, Mark>();
  private readonly corner = new Vector3();
  private lastCheck?: Vec2;
  private occupied: Box[] = [];
  private lookedAt = -Infinity;

  constructor(
    private readonly scene: Scene,
    private readonly canvas: HTMLCanvasElement,
    /** What the captain knows of a named place that is no port: it follows its kind. */
    private readonly note?: (id: string) => string,
    /** The towns where somebody waits for the captain. */
    private readonly quests?: () => ReadonlyMap<string, QuestMark>,
  ) {
    this.layer.className = 'port-names';
    this.layer.setAttribute('role', 'list');
    this.layer.setAttribute('aria-label', 'Ports and landmarks in view');
    this.layer.hidden = true;
    canvas.after(this.layer);
    this.resize();
  }

  resize() {
    this.lookedAt = -Infinity;
    this.viewport.width = this.canvas.clientWidth;
    this.viewport.height = this.canvas.clientHeight;
  }

  private nearby(pos: Vec2) {
    if (this.lastCheck && distance(pos, this.lastCheck) < 80) return;
    this.lastCheck = { ...pos };
    for (const port of places) {
      const current = this.labels.get(port);
      if (distance(port, pos) > PORT_NAMES.fadeEndM + 80) {
        if (current) {
          current.label.remove();
          this.labels.delete(port);
        }
      } else if (!current) {
        const label = document.createElement('div');
        label.className = 'port-name';
        label.setAttribute('role', 'listitem');
        label.textContent = port.town.name;
        const what = port.kind ? document.createElement('small') : undefined;
        if (what) {
          label.classList.add('sight');
          label.append(what);
        }
        this.layer.append(label);
        this.labels.set(port, { label, size: { width: 0, height: 0 }, what, screen: new Vector3() });
        this.lookedAt = -Infinity;
      }
    }
  }

  /** Where the HUD, the ships' names and the navigation marks stand: they win conflicts. */
  private look() {
    const now = performance.now();
    if (now - this.lookedAt < LOOK_MS) return;
    this.lookedAt = now;
    this.occupied = [];
    for (const item of document.querySelectorAll(HUD_MARKS)) {
      const box = item.getBoundingClientRect();
      if (box.width && box.height) this.occupied.push(box);
    }
    for (const mark of this.labels.values()) mark.size = mark.label.getBoundingClientRect();
  }

  project(pos: Vec2, origin: Vec2, night: boolean, reducedMotion: boolean) {
    this.nearby(pos);
    if (!this.labels.size) return this.hide();
    if (this.viewport.width < 2 || this.viewport.height < 2) this.resize();
    const transform = this.scene.getTransformMatrix();
    const quests = this.quests?.();
    const candidates = Array.from(this.labels, ([port, mark]) => {
      const { label, what, screen } = mark;
      if (what) {
        const note = this.note?.(port.town.id);
        const text = note ? port.kind + ' · ' + note : port.kind!;
        if (mark.text !== text) {
          mark.text = what.textContent = text;
          this.lookedAt = -Infinity;
        }
      }
      const wanted = quests?.get(port.town.id);
      if (wanted !== mark.wanted) {
        mark.wanted = wanted;
        mark.sign?.remove();
        mark.sign = wanted && signFor(wanted);
        if (mark.sign) label.prepend(mark.sign);
        this.lookedAt = -Infinity;
      }
      const range = distance(port, pos);
      const opacity = rangeOpacity(range, PORT_NAMES, reducedMotion);
      const visible = opacity > 0 && projectPort(port, origin, transform, this.viewport, screen);
      const mesh = landmarks[port.town.id]?.mesh;
      // Sailing with the HUD hidden can unload and rebuild a waterfront between projections.
      if (visible && mesh && (!mark.landmark || mark.landmark.isDisposed())) {
        mark.landmark = this.scene.getMeshByName(mesh);
      }
      const tower = visible && mark.landmark ? skyline(mark.landmark, transform, this.viewport, this.corner) : null;
      return { id: port.town.id, sight: !!port.kind, label, mark, screen, range, opacity, visible, tower };
    });
    if (!candidates.some((c) => c.visible)) return this.hide();
    if (this.layer.hidden) this.layer.hidden = false;
    this.layer.classList.toggle('night', night);

    this.look();
    const placed: Box[] = [];
    const marks = candidates
      .sort((a, b) => Number(a.sight) - Number(b.sight) || a.range - b.range || a.id.localeCompare(b.id))
      .map((c) => {
        if (!c.visible || placed.length >= PORT_NAMES.maxLabels) return null;
        const box = portLabelBox(c.screen, c.mark.size, this.viewport, this.occupied, c.tower);
        if (!box || placed.some((b) => overlaps(box, b))) return null;
        placed.push(box);
        return box;
      });
    candidates.forEach(({ label, screen, opacity }, i) => {
      const box = marks[i];
      label.style.visibility = box ? 'visible' : 'hidden';
      if (!box) return;
      label.style.transform = `translate3d(${box.left}px, ${box.top}px, 0)`;
      label.style.setProperty('--port-tip', Math.round(screen.x - box.left) + 'px');
      label.style.opacity = opacity.toFixed(2);
    });
  }

  hide() {
    if (!this.layer.hidden) this.layer.hidden = true;
  }

  dispose() {
    this.layer.remove();
  }
}
