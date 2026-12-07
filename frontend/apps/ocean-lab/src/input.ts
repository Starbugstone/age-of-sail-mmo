import type { SailPlan } from '@aos/contracts';

const SAIL_ORDER: readonly SailPlan[] = ['furled', 'reefed', 'full'];
const STEERING_KEYS = new Set(['KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight']);
const SAIL_KEYS = new Map([
  ['KeyW', 1],
  ['ArrowUp', 1],
  ['KeyS', -1],
  ['ArrowDown', -1],
]);
const ACTION_KEYS = {
  KeyM: 'chart',
  F3: 'diagnostics',
  Backquote: 'diagnostics',
  Slash: 'help',
  KeyR: 'reset',
  Escape: 'escape',
} as const;
type Action = (typeof ACTION_KEYS)[keyof typeof ACTION_KEYS];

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
  ) {
    const { signal } = this.listeners;
    target.addEventListener(
      'keydown',
      (event) => {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
        const editing =
          event.target instanceof Element && event.target.closest('input, select, textarea, [contenteditable]');
        if (editing && event.code !== 'Escape') return;
        const action = ACTION_KEYS[event.code as keyof typeof ACTION_KEYS];
        if (action) {
          if (action === 'reset' && !acceptsHelm()) return;
          event.preventDefault();
          if (!event.repeat) onAction(action);
          return;
        }
        if (!acceptsHelm()) return;
        const step = SAIL_KEYS.get(event.code);
        if (step !== undefined) {
          event.preventDefault();
          if (!event.repeat) this.sails = adjacentSailPlan(this.sails, step);
        } else if (STEERING_KEYS.has(event.code)) {
          event.preventDefault();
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
export function bindWaterClick(canvas: HTMLCanvasElement, pick: (x: number, y: number) => void): () => void {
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
      pick(event.clientX - bounds.left, event.clientY - bounds.top);
    },
    options,
  );
  return () => controller.abort();
}
