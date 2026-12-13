/** Small text badge with the connection state. A status region, so screen readers hear changes. */
import type { ConnectionBadge } from './connection';
import './multiplayer.css';

export class ConnectionBadgeView {
  private readonly root = document.createElement('div');
  private readonly title = document.createElement('strong');
  private readonly text = document.createElement('span');

  constructor(canvas: HTMLCanvasElement) {
    this.root.className = 'mp-badge';
    this.root.dataset.testid = 'mp-status';
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    this.title.textContent = 'Shared sea';
    this.root.append(this.title, this.text);
    canvas.after(this.root);
  }

  show(badge: ConnectionBadge): void {
    if (this.text.textContent !== badge.text) this.text.textContent = badge.text;
    this.root.dataset.tone = badge.tone;
    this.root.title = badge.detail;
    this.root.setAttribute('aria-label', `Shared sea: ${badge.text}. ${badge.detail}`);
  }

  dispose(): void {
    this.root.remove();
  }
}
