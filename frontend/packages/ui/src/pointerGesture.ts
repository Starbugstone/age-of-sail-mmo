export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface AnchoredZoom {
  readonly factor: number;
  readonly from: ScreenPoint;
  readonly to: ScreenPoint;
}

type PointerSample = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;
type PointerStart = PointerSample & Pick<PointerEvent, 'button' | 'isPrimary' | 'pointerType'>;
type Motion = { kind: 'drag'; dx: number; dy: number } | { kind: 'pinch'; zoom: AnchoredZoom };

function point({ clientX: x, clientY: y }: PointerSample): ScreenPoint {
  return { x, y };
}

function measure(a: ScreenPoint, b: ScreenPoint): { midpoint: ScreenPoint; distance: number } {
  return {
    midpoint: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

/** A fingertip rolls as it presses. A mouse does not. */
const SLOP_PX = { touch: 11, other: 6 };

/** Tracks a canvas gesture until all its pointers have left. */
export class PointerGesture {
  private readonly contacts = new Map<number, ScreenPoint>();
  private firstTouch = false;
  private pinched = false;
  private dragOrigin: ScreenPoint | null = null;

  private get slop() {
    return this.firstTouch ? SLOP_PX.touch : SLOP_PX.other;
  }

  start(event: PointerStart): 'press' | 'pinch' | undefined {
    if (event.button !== 0 || this.contacts.has(event.pointerId)) return;
    if (this.contacts.size === 0) {
      if (!event.isPrimary) return;
      this.firstTouch = event.pointerType === 'touch';
      this.dragOrigin = point(event);
      this.contacts.set(event.pointerId, this.dragOrigin);
      return 'press';
    }
    if (!this.firstTouch || event.pointerType !== 'touch') return;
    this.contacts.set(event.pointerId, point(event));
    this.pinched = true;
    this.dragOrigin = null;
    return 'pinch';
  }

  move(event: PointerSample): Motion | undefined {
    const previous = this.contacts.get(event.pointerId);
    if (!previous) return;
    const current = point(event);
    this.contacts.set(event.pointerId, current);
    if (this.contacts.size === 2) {
      const other = [...this.contacts].find(([id]) => id !== event.pointerId)![1];
      const from = measure(previous, other);
      const to = measure(current, other);
      return {
        kind: 'pinch',
        zoom: { factor: from.distance / to.distance, from: from.midpoint, to: to.midpoint },
      };
    }
    if (this.contacts.size > 2) return;
    const origin = this.dragOrigin ?? previous;
    const dx = current.x - origin.x;
    const dy = current.y - origin.y;
    if (this.dragOrigin && Math.hypot(dx, dy) < this.slop) return;
    this.dragOrigin = null;
    return { kind: 'drag', dx, dy };
  }

  end(event: PointerSample, cancelled: boolean): 'tap' | 'drag' | 'cancel' | undefined {
    if (!this.contacts.delete(event.pointerId) || this.contacts.size > 0) return;
    const tap =
      this.dragOrigin && Math.hypot(event.clientX - this.dragOrigin.x, event.clientY - this.dragOrigin.y) < this.slop;
    const result = cancelled || this.pinched ? 'cancel' : tap ? 'tap' : 'drag';
    this.pinched = false;
    this.dragOrigin = null;
    return result;
  }
}
