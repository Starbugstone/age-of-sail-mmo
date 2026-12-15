import type { Vec2 } from '@aos/contracts';
import limits from '@shared/data/sailing/navigation.json';
import movement from '@shared/data/sailing/movement.json';
import { type Coast, distance, inChart } from './geography';
import { escapeCourse } from './recovery';

export type Plan = { stops: Vec2[] } | { error: string };
export const unreachable = 'No safe passage for this ship. Try a waypoint farther offshore.';
export const timeout = 'Route search limit reached. Try a closer waypoint.';
export const shallow = 'Too close to shore. Choose deeper water.';
export const clearance = limits.clearanceM;

type Entry = { id: number; score: number; cost: number };

// Binary min-heap. Fixed neighbour order and strict comparisons break ties reproducibly.
class Frontier {
  items: Entry[] = [];
  push(value: Entry) {
    const q = this.items;
    let i = q.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (q[parent]!.score <= value.score) break;
      q[i] = q[parent]!;
      i = parent;
    }
    q[i] = value;
  }
  pop() {
    const q = this.items,
      first = q[0]!,
      last = q.pop()!;
    if (q.length) {
      let i = 0;
      while (i * 2 + 1 < q.length) {
        let child = i * 2 + 1;
        if (child + 1 < q.length && q[child + 1]!.score < q[child]!.score) child++;
        if (q[child]!.score >= last.score) break;
        q[i] = q[child]!;
        i = child;
      }
      q[i] = last;
    }
    return first;
  }
}

export function hazard(coast: Coast, p: Vec2, departing = false) {
  if (!inChart(p.x, p.z)) return 'Outside the chart. Choose a destination inside the Mediterranean.';
  const d = coast.signedDistance(p.x, p.z);
  if (d >= 0) return 'Destination on land. Choose water or plot a town approach.';
  return !departing && d >= -clearance ? shallow : null;
}

// A manual helm can leave the ship just inside the chart margin. Only the
// first ship-to-water segment may use that room, never a later leg or stop.
export function clearDeparture(coast: Coast, from: Vec2, to: Vec2) {
  const room = -coast.signedDistance(from.x, from.z);
  if (room > clearance) return coast.clearLeg(from, to, clearance);
  if (room <= 0) return false;
  const t = Math.min(1, movement.channelShoreM / distance(from, to));
  const out = { x: from.x + t * (to.x - from.x), z: from.z + t * (to.z - from.z) };
  return coast.clearLeg(from, out, Math.max(0, room - 1e-6)) && coast.clearLeg(out, to, clearance);
}

// Each triangle gate has x, z, and up to four neighbours. The precomputed
// graph suggests a corridor. Only the original shoreline can approve a leg.
const stride = 6,
  bucket = 16000;
export class Fairways {
  private readonly count: number;
  private readonly buckets = new Map<number, number[]>();
  constructor(private readonly data: Int32Array) {
    this.count = data.length / stride;
    if (!Number.isInteger(this.count) || !this.count) throw new Error('Invalid sea lanes');
    for (let i = 0; i < this.count; i++) {
      const { x, z } = this.point(i);
      const key = Math.floor(z / bucket) * 1024 + Math.floor(x / bucket);
      const ids = this.buckets.get(key);
      if (ids) ids.push(i);
      else this.buckets.set(key, [i]);
    }
  }
  private point(i: number) {
    return { x: this.data[i * stride]!, z: this.data[i * stride + 1]! };
  }

  connections(coast: Coast, p: Vec2) {
    // Search nearby buckets first. Only expand while a more distant bucket
    // could contain a closer gate. The fallback covers sparse open water.
    const candidates = new Frontier();
    const consider = (id: number) => {
      const d = (this.data[stride * id]! - p.x) ** 2 + (this.data[stride * id + 1]! - p.z) ** 2;
      if (candidates.items.length === limits.maxCandidates) {
        if (-d <= candidates.items[0]!.score) return;
        candidates.pop();
      }
      candidates.push({ id, score: -d, cost: d });
    };
    const x = Math.floor(p.x / bucket),
      z = Math.floor(p.z / bucket);
    for (let r = 0; r <= 12; r++) {
      for (let j = -r; j <= r; j++)
        for (let i = -r; i <= r; i++) {
          if (Math.max(Math.abs(j), Math.abs(i)) !== r) continue;
          const ids = this.buckets.get((z + j) * 1024 + x + i);
          if (ids) for (const id of ids) consider(id);
        }
      if (candidates.items.length === limits.maxCandidates && candidates.items[0]!.cost < (r * bucket) ** 2) break;
      if (r === 12) {
        candidates.items.length = 0;
        for (let id = 0; id < this.count; id++) consider(id);
      }
    }
    const ids: number[] = [];
    for (const { id } of candidates.items.sort((a, b) => a.cost - b.cost)) {
      if (coast.clearLeg(p, this.point(id), clearance)) ids.push(id);
      if (ids.length === 6) break;
    }
    return ids;
  }

  plan(coast: Coast, from: Vec2, to: Vec2, expired = () => false): Plan {
    const error = hazard(coast, to) ?? hazard(coast, from, true);
    if (error) return { error };
    if (clearDeparture(coast, from, to)) return { stops: [to] };
    if (-coast.signedDistance(from.x, from.z) <= clearance) {
      const exit = escapeCourse(coast, from, Math.atan2(to.x - from.x, to.z - from.z));
      if (!exit) return { error: unreachable };
      const onward = this.plan(coast, exit.stop, to, expired);
      if ('error' in onward) return onward;
      if (onward.stops.length >= limits.maxStops) return { error: timeout };
      return { stops: [exit.stop, ...onward.stops] };
    }
    const starts = this.connections(coast, from),
      ends = new Set(this.connections(coast, to));
    if (!starts.length || !ends.size) return { error: unreachable };
    const cost = new Float64Array(this.count).fill(Infinity);
    const previous = new Int32Array(this.count).fill(-1);
    const queue = new Frontier();
    const visit = (id: number, parent: number, d: number) => {
      if (d >= cost[id]!) return;
      cost[id] = d;
      previous[id] = parent;
      queue.push({ id, cost: d, score: d + distance(this.point(id), to) });
    };
    for (const id of starts) visit(id, -1, distance(from, this.point(id)));
    let expanded = 0;
    while (queue.items.length) {
      if (expanded >= limits.maxExpansions || (expanded % 256 === 0 && expired())) return { error: timeout };
      const current = queue.pop(),
        i = current.id;
      if (current.cost !== cost[i]) continue;
      // Euclidean distance is a consistent heuristic. Close each gate once,
      // ignoring stale queue entries without charging another expansion.
      cost[i] = -1;
      expanded++;
      if (ends.has(i)) {
        const path = [to];
        for (let j = i; j !== -1; j = previous[j]!) path.push(this.point(j));
        path.push(from);
        return simplify(coast, path.reverse(), expired);
      }
      for (let k = 2; k < stride; k++) {
        const j = this.data[i * stride + k]!;
        if (j >= 0) visit(j, i, current.cost + distance(this.point(i), this.point(j)));
      }
    }
    return { error: unreachable };
  }
}

// Look ahead exponentially, then bisect. Avoid a quadratic scan back from
// the destination at every bend. Prefer wider margins where room permits.
function simplify(coast: Coast, path: Vec2[], expired: () => boolean): Plan {
  const stops: Vec2[] = [];
  let i = 0;
  while (i < path.length - 1) {
    if (expired() || stops.length >= limits.maxStops) return { error: timeout };
    let best = i;
    for (const margin of [limits.cruisingMarginM, clearance]) {
      let high = i + 1;
      while (high < path.length && coast.clearLeg(path[i]!, path[high]!, margin)) {
        best = high;
        high = i + 2 * (high - i);
      }
      high = Math.min(high, path.length);
      while (high - best > 1) {
        const mid = (high + best) >> 1;
        if (coast.clearLeg(path[i]!, path[mid]!, margin)) best = mid;
        else high = mid;
      }
      if (best > i) break;
    }
    if (best === i) return { error: unreachable };
    stops.push(path[best]!);
    i = best;
  }
  return { stops };
}

export function editCourse(coast: Coast, from: Vec2, stops: readonly Vec2[], index: number, point: Vec2 | null): Plan {
  if (!Number.isInteger(index) || index < 0 || index >= stops.length - 1)
    return { error: 'This waypoint is no longer available.' };
  const before = stops[index - 1] ?? from,
    after = stops[index + 1]!;
  if (point) {
    const error = hazard(coast, point);
    if (error) return { error };
  }
  const clear =
    index === 0 ? clearDeparture(coast, from, point ?? after) : coast.clearLeg(before, point ?? after, clearance);
  if (!clear || (point && !coast.clearLeg(point, after, clearance)))
    return { error: 'That change would cross the shore. Existing course kept.' };
  const edited = stops.slice();
  if (point) edited[index] = point;
  else edited.splice(index, 1);
  return { stops: edited };
}
