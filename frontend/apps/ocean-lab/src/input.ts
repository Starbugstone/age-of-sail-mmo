import type { SailPlan } from '@aos/contracts';

const SAIL_ORDER: readonly SailPlan[] = ['furled', 'reefed', 'full'];

/** Keyboard helm: A/D or ←/→ steer, W/S or ↑/↓ raise and lower sail. */
export class HelmKeyboard {
  sails: SailPlan = 'reefed';
  private readonly held = new Set<string>();
  /** Set when the player steers manually, so the autopilot yields. */
  manualSteering = false;

  constructor(
    target: Window,
    private readonly onAction: (action: 'chart' | 'diagnostics' | 'reset' | 'clearWaypoint') => void,
  ) {
    target.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (!e.repeat) this.press(e.code);
      this.held.add(e.code);
    });
    target.addEventListener('keyup', (e) => this.held.delete(e.code));
    target.addEventListener('blur', () => this.held.clear());
  }

  private press(code: string): void {
    const i = SAIL_ORDER.indexOf(this.sails);
    if (code === 'KeyW' || code === 'ArrowUp') this.sails = SAIL_ORDER[Math.min(2, i + 1)]!;
    if (code === 'KeyS' || code === 'ArrowDown') this.sails = SAIL_ORDER[Math.max(0, i - 1)]!;
    if (code === 'KeyM') this.onAction('chart');
    if (code === 'F3' || code === 'Backquote') this.onAction('diagnostics');
    if (code === 'KeyR') this.onAction('reset');
    if (code === 'Escape') this.onAction('clearWaypoint');
  }

  /** -1 port … +1 starboard. */
  rudder(): number {
    const left = this.held.has('KeyA') || this.held.has('ArrowLeft');
    const right = this.held.has('KeyD') || this.held.has('ArrowRight');
    this.manualSteering = left !== right;
    return (right ? 1 : 0) - (left ? 1 : 0);
  }
}
