import type { Vec2 } from '@aos/contracts';
import { clearDeparture, hazard, type Plan } from './navigation';
import { type Coast, distance } from './geography';

// One outstanding order. Reuse a warm chart between voyages, but stop work
// on manual override, superseding orders, departure or scene disposal.
export class Navigator {
  private worker?: Worker;
  private pending?: (result: Plan | null) => void;
  cancel() {
    if (!this.pending) return;
    this.dispose();
  }
  dispose() {
    this.pending?.(null);
    this.worker?.terminate();
    this.worker = undefined;
  }
  async plot(world: Coast, from: Vec2, to: Vec2): Promise<Plan | null> {
    this.cancel();
    const error = hazard(world, to) ?? hazard(world, from, true);
    if (error) return { error };
    if (distance(from, to) < 15000 && clearDeparture(world, from, to)) return { stops: [to] };
    return new Promise((resolve) => {
      const finish = (result: Plan | null) => {
        if (this.pending !== finish) return;
        window.clearTimeout(timer);
        this.pending = undefined;
        resolve(result);
      };
      this.pending = finish;
      const failed = () => {
        if (this.pending !== finish) return;
        finish({ error: 'Sea lanes unavailable. Retry or plot a short, clear leg.' });
        this.dispose();
      };
      const timer = window.setTimeout(failed, 30000);
      try {
        const worker = (this.worker ??= new Worker(new URL('./navigation.worker.ts', import.meta.url), {
          type: 'module',
        }));
        worker.onmessage = ({ data }: MessageEvent<Plan | null>) => (data ? finish(data) : failed());
        worker.onerror = failed;
        worker.postMessage({ from, to });
      } catch {
        failed();
      }
    });
  }
}
