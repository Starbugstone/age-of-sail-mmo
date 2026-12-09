import type { SailPlan } from '@aos/contracts';

const SAIL_ORDER: readonly SailPlan[] = ['furled', 'reefed', 'full'];
const STEERING_KEYS = new Set(['KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight']);
const SAIL_KEYS = new Map([
  ['KeyW', 1],
  ['ArrowUp', 1],
  ['KeyS', -1],
  ['ArrowDown', -1],
]);
type Action = 'row' | 'anchor' | 'chart' | 'diagnostics' | 'help' | 'reset' | 'escape';
const ACTION_KEYS = new Map<string, Action>([
  ['KeyO', 'row'],
  ['KeyX', 'anchor'],
  ['KeyM', 'chart'],
  ['F3', 'diagnostics'],
  ['Backquote', 'diagnostics'],
  ['KeyR', 'reset'],
  ['Escape', 'escape'],
]);

export function helmAction({ key, code }: Pick<KeyboardEvent, 'key' | 'code'>): Action | undefined {
  if (key === '?') return 'help';
  return ACTION_KEYS.get(code);
}

export function isFormControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('input, select, textarea, [contenteditable]') !== null;
}

function acceptsShortcut(event: KeyboardEvent): boolean {
  return !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey && !isFormControl(event.target);
}

export function isMarketShortcut(event: KeyboardEvent): boolean {
  return event.code === 'KeyB' && !event.repeat && acceptsShortcut(event);
}

export function adjacentSailPlan(sails: SailPlan, step: number): SailPlan {
  return SAIL_ORDER[Math.max(0, Math.min(SAIL_ORDER.length - 1, SAIL_ORDER.indexOf(sails) + step))] ?? sails;
}

/** Keyboard and on-screen helm. The autopilot yields to either while a direction is held. */
export class HelmKeyboard {
  sails: SailPlan = 'reefed';
  buttonRudder = 0;
  private readonly held = new Set<string>();
  private readonly listeners = new AbortController();

  constructor(
    target: Window,
    onAction: (action: Action) => void,
    private readonly acceptsHelm: () => boolean,
    setSails: (sails: SailPlan) => void,
    onManual?: () => void,
  ) {
    const { signal } = this.listeners;
    target.addEventListener(
      'keydown',
      (event) => {
        if (!acceptsShortcut(event)) return;
        const action = helmAction(event);
        if (action) {
          if ((action === 'reset' || action === 'escape' || action === 'anchor' || action === 'row') && !acceptsHelm())
            return;
          event.preventDefault();
          if (!event.repeat) onAction(action);
          return;
        }
        if (!acceptsHelm()) return;
        const step = SAIL_KEYS.get(event.code);
        if (step !== undefined) {
          event.preventDefault();
          onManual?.();
          if (!event.repeat) setSails(adjacentSailPlan(this.sails, step));
        } else if (STEERING_KEYS.has(event.code)) {
          event.preventDefault();
          onManual?.();
          this.held.add(event.code);
        }
      },
      { signal },
    );
    target.addEventListener('keyup', (event) => this.held.delete(event.code), { signal });
    target.addEventListener('blur', () => this.held.clear(), { signal });
  }

  /** -1 port … +1 starboard. */
  rudder(): number {
    if (!this.acceptsHelm()) return 0;
    const left = this.held.has('KeyA') || this.held.has('ArrowLeft');
    const right = this.held.has('KeyD') || this.held.has('ArrowRight');
    return Number(right) - Number(left) || this.buttonRudder;
  }

  dispose(): void {
    this.listeners.abort();
  }
}

/** A primary click places a waypoint. A drag remains a camera orbit even if it ends near its start. */
export function bindWaterClick(
  canvas: HTMLCanvasElement,
  pick: (x: number, y: number, append: boolean) => void,
): () => void {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let press: { x: number; y: number; id: number } | null = null;
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (event.isPrimary && event.button === 0) press = { x: event.clientX, y: event.clientY, id: event.pointerId };
    },
    options,
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 6)
        press = null;
    },
    options,
  );
  canvas.addEventListener('pointercancel', () => (press = null), options);
  canvas.addEventListener(
    'pointerup',
    (event) => {
      if (press?.id !== event.pointerId) return;
      const bounds = canvas.getBoundingClientRect();
      press = null;
      pick(event.clientX - bounds.left, event.clientY - bounds.top, event.shiftKey);
    },
    options,
  );
  return () => controller.abort();
}
