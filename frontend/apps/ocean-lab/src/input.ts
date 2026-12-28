import type { SailPlan } from '@aos/contracts';

const SAIL_ORDER: readonly SailPlan[] = ['furled', 'reefed', 'full'];
const STEERING_KEYS = new Set(['KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight']);
const SAIL_KEYS = new Map([
  ['KeyW', 1],
  ['ArrowUp', 1],
  ['KeyS', -1],
  ['ArrowDown', -1],
]);
type Action =
  'row' | 'anchor' | 'chart' | 'contracts' | 'diagnostics' | 'help' | 'reset' | 'recentre' | 'captainView' | 'escape';
const ACTION_KEYS = new Map<string, Action>([
  ['KeyO', 'row'],
  ['KeyX', 'anchor'],
  ['KeyM', 'chart'],
  ['KeyJ', 'contracts'],
  ['F3', 'diagnostics'],
  ['Backquote', 'diagnostics'],
  ['KeyR', 'reset'],
  ['KeyC', 'recentre'],
  ['KeyV', 'captainView'],
  ['Escape', 'escape'],
]);

const HELM_ACTIONS = new Set<Action>(['reset', 'recentre', 'captainView', 'escape', 'anchor', 'row']);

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

/** One plain press of a letter that opens a window, outside any form field. */
export function pressed(event: KeyboardEvent, code: string): boolean {
  return event.code === code && !event.repeat && acceptsShortcut(event);
}

export const isTradeShortcut = (event: KeyboardEvent) => pressed(event, 'KeyI');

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
    onSteer?: () => void,
  ) {
    const { signal } = this.listeners;
    target.addEventListener(
      'keydown',
      (event) => {
        if (!acceptsShortcut(event)) return;
        const action = helmAction(event);
        if (action) {
          if (HELM_ACTIONS.has(action) && !acceptsHelm()) return;
          event.preventDefault();
          if (!event.repeat) onAction(action);
          return;
        }
        if (!acceptsHelm()) return;
        const step = SAIL_KEYS.get(event.code);
        if (step !== undefined) {
          event.preventDefault();
          if (!event.repeat) setSails(adjacentSailPlan(this.sails, step));
        } else if (STEERING_KEYS.has(event.code)) {
          event.preventDefault();
          onSteer?.();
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
    const left = this.held.has('KeyA') || this.held.has('ArrowLeft');
    const right = this.held.has('KeyD') || this.held.has('ArrowRight');
    const rudder = Number(right) - Number(left) || this.buttonRudder;
    // Asking whether a window is open searches the page, so ask only with a hand on the helm.
    return rudder && this.acceptsHelm() ? rudder : 0;
  }

  dispose(): void {
    this.listeners.abort();
  }
}
