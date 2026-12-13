import type { Vec2 } from '@aos/contracts';
import limits from '@shared/data/sailing/navigation.json';
import { loadCoast } from './geography';
import { Fairways } from './navigation';

async function loadLanes() {
  const res = await fetch(new URL('../../../../../shared/data/world/mediterranean/lanes.bin', import.meta.url));
  if (!res.ok || !res.body) throw new Error('Missing sea lanes');
  const bytes = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return new Fairways(new Int32Array(bytes));
}
const ready = Promise.all([loadCoast(), loadLanes()]).catch(() => null);
self.onmessage = async ({ data }: MessageEvent<{ from: Vec2; to: Vec2 }>) => {
  const charts = await ready;
  if (!charts) {
    self.postMessage(null);
    return;
  }
  const [sea, lanes] = charts;
  const deadline = performance.now() + limits.maxSearchMs;
  self.postMessage(lanes.plan(sea, data.from, data.to, () => performance.now() >= deadline));
};
